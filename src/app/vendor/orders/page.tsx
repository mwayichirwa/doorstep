import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';

const NEXT: Record<string, { to: string; label: string }[]> = {
  awaiting_vendor: [{ to: 'accepted', label: 'Accept' }, { to: 'rejected', label: 'Reject' }],
  accepted: [{ to: 'preparing', label: 'Start preparing' }],
  preparing: [{ to: 'ready_for_pickup', label: 'Mark ready for pickup' }],
};

// RLS returns only this vendor's fulfilment orders. The buyer's phone/address are deliberately not selected here.
export default async function VendorOrders({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { sb } = await requireUser();
  const { data: orders } = await sb
    .from('vendor_orders')
    .select('id,status,subtotal_mwk,commission_rate_bps,commission_mwk,net_vendor_mwk,updated_at,order_items(product_name,variant_name,quantity,unit_price_mwk)')
    .order('id', { ascending: false });

  async function update(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('vendor_update_order', {
      p_vendor_order: Number(form.get('id')), p_status: String(form.get('to')), p_reason: String(form.get('reason') ?? '') || null,
    });
    revalidatePath('/vendor/orders');
    if (error) throw new Error(error.message);
  }

  return (
    <>
      <h1>Orders to fulfil</h1>
      {error && <p className="error">{error}</p>}
      {orders?.length === 0 && <p className="muted">No orders yet.</p>}
      {orders?.map((o) => (
        <div key={o.id} className="card" style={{ marginBottom: 12 }}>
          <strong>Order #{o.id}</strong> · {o.status.replaceAll('_', ' ')}
          <ul>{o.order_items?.map((it: any, i: number) => <li key={i}>{it.quantity} × {it.product_name} ({it.variant_name}) @ {formatMwk(it.unit_price_mwk)}</li>)}</ul>
          <p>
            Subtotal {formatMwk(o.subtotal_mwk)} · Commission ({(o.commission_rate_bps / 100).toFixed(2)}%) −{formatMwk(o.commission_mwk)} ·{' '}
            <strong>You earn {formatMwk(o.net_vendor_mwk)}</strong>
          </p>
          {NEXT[o.status]?.map((a) => (
            <form key={a.to} action={update} className="inline" style={{ marginTop: 6 }}>
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="to" value={a.to} />
              {a.to === 'rejected' && <input name="reason" placeholder="Reason (required)" required />}
              <button className={a.to === 'rejected' ? 'danger' : ''}>{a.label}</button>
            </form>
          ))}
        </div>
      ))}
    </>
  );
}
