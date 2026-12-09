import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';

type SP = { address?: string; error?: string };

export default async function Checkout({ searchParams }: { searchParams: Promise<SP> }) {
  const { address, error } = await searchParams;
  const { sb, user } = await requireUser();
  const airtelEnabled = process.env.AIRTEL_MONEY_CHECKOUT_ENABLED === 'true';
  const mpambaEnabled = process.env.TNM_MPAMBA_CHECKOUT_ENABLED === 'true';

  const [{ data: addresses }, { data: locations }] = await Promise.all([
    sb.from('addresses').select('id,label,line,locations(name)').eq('user_id', user!.id).order('id'),
    sb.from('locations').select('id,name,kind')
      .in('kind', ['district', 'city', 'trading_centre', 'campus', 'neighbourhood']).order('name'),
  ]);
  const selected = Number(address ?? addresses?.[0]?.id ?? 0);
  const preview = selected ? (await sb.rpc('checkout_preview', { p_address: selected })).data : null;

  async function addAddress(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    const { data } = await sb.from('addresses').insert({
      user_id: user!.id,
      location_id: Number(form.get('location')),
      line: String(form.get('line')).trim(),
      phone: String(form.get('phone')).trim(),
    }).select('id').single();
    redirect(`/checkout?address=${data?.id ?? ''}`);
  }

  async function place(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const method = String(form.get('method'));
    if (!['cod', 'airtel_money', 'tnm_mpamba'].includes(method)) redirect('/checkout?error=Choose%20a%20payment%20method');
    if ((method === 'airtel_money' && process.env.AIRTEL_MONEY_CHECKOUT_ENABLED !== 'true')
      || (method === 'tnm_mpamba' && process.env.TNM_MPAMBA_CHECKOUT_ENABLED !== 'true')) {
      redirect('/checkout?error=Mobile%20money%20checkout%20is%20not%20configured.%20Please%20choose%20Cash%20on%20delivery.');
    }
    // All pricing, stock checks and splitting happen inside the database function.
    const { data, error } = await sb.rpc('place_order', { p_address: Number(form.get('address')), p_method: method });
    if (error) redirect(`/checkout?address=${form.get('address')}&error=${encodeURIComponent(error.message)}`);
    redirect(`/orders?placed=${data}`);
  }

  return (
    <>
      <h1>Checkout</h1>
      {error && <p className="error">{error}</p>}

      <h2>Delivery address</h2>
      {addresses?.length ? (
        <form method="get" className="inline">
          <select name="address" defaultValue={selected}>
            {addresses.map((a) => {
              const loc = Array.isArray(a.locations) ? a.locations[0] : a.locations;
              return <option key={a.id} value={a.id}>{a.line}, {loc?.name}</option>;
            })}
          </select>
          <button className="secondary">Use this address</button>
        </form>
      ) : <p className="muted">Add an address to see delivery availability and fees.</p>}

      <details style={{ margin: '12px 0' }}>
        <summary>Add a new address</summary>
        <form action={addAddress} className="card" style={{ display: 'grid', gap: 8 }}>
          <select name="location" required>
            <option value="">District / town / campus / neighbourhood</option>
            {locations?.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.kind.replaceAll('_', ' ')}</option>)}
          </select>
          <input name="line" placeholder="House, street or landmark" required />
          <input name="phone" placeholder="Phone for the rider" inputMode="tel" required />
          <button>Save address</button>
        </form>
      </details>

      {preview && !preview.deliverable && (
        <div className="error">
          <strong>We don't deliver to this address yet.</strong> {preview.message} Try another address, or check back soon.
        </div>
      )}

      {preview?.deliverable && (
        <>
          <h2>Order summary</h2>
          <table>
            <tbody>
              <tr><td>Products ({preview.vendors} {preview.vendors === 1 ? 'seller' : 'sellers'})</td><td>{formatMwk(preview.products_total_mwk)}</td></tr>
              <tr><td>Delivery ({preview.zone})</td><td>{formatMwk(preview.delivery_fee_mwk)}</td></tr>
              <tr><th>Total</th><th>{formatMwk(preview.grand_total_mwk)}</th></tr>
            </tbody>
          </table>
          <form action={place} style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            <input type="hidden" name="address" value={selected} />
            <label><input type="radio" name="method" value="cod" defaultChecked style={{ width: 'auto', minHeight: 0 }} /> Cash on delivery</label>
            <label>
              <input type="radio" name="method" value="airtel_money" disabled={!airtelEnabled}
                style={{ width: 'auto', minHeight: 0 }} />
              Airtel Money {!airtelEnabled && '(not configured)'}
            </label>
            <label>
              <input type="radio" name="method" value="tnm_mpamba" disabled={!mpambaEnabled}
                style={{ width: 'auto', minHeight: 0 }} />
              TNM Mpamba {!mpambaEnabled && '(not configured)'}
            </label>
            <p className="notice">
              Airtel Money and TNM Mpamba orders stay pending until DOORSTEP verifies a signed provider callback.
              Provider payment initiation is not configured in this deployment; use Cash on delivery for a currently
              completable checkout. Never rely on a customer confirmation button as payment proof.
            </p>
            <button>Place order · {formatMwk(preview.grand_total_mwk)}</button>
          </form>
        </>
      )}
    </>
  );
}
