import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';
import DemoCheckoutForm from '../demo-checkout-form';
import { developmentDeliveryAreas, developmentShowcaseProducts } from '../development-showcase';

type SP = { error?: string; updated?: string; demo?: string; item?: string; qty?: string; area?: string };

export default async function Checkout({ searchParams }: { searchParams: Promise<SP> }) {
  const params = await searchParams;
  if (process.env.NODE_ENV === 'development' && params.demo === '1') {
    const product = developmentShowcaseProducts.find((item) => item.slug === params.item);
    const requestedQty = Number(params.qty);
    const quantity = Number.isSafeInteger(requestedQty) && requestedQty >= 1 && requestedQty <= 100 ? requestedQty : 1;
    const area = developmentDeliveryAreas.find((item) => item.id === params.area);
    if (!product || !area) {
      return (
        <div className="cart-page">
          <h1>Practice checkout unavailable</h1>
          <p className="storefront-alert storefront-alert--error" role="alert">Choose a sample product and delivery area from the practice cart.</p>
          <Link className="market-hero-cta" href="/">Return to sample products</Link>
        </div>
      );
    }
    if (area.feeMwk === null) {
      return (
        <div className="cart-page">
          <h1>Delivery not available in this practice area</h1>
          <p className="storefront-alert">This sample area has no delivery zone. Choose Lilongwe or Blantyre in your practice cart.</p>
          <Link className="market-hero-cta" href={`/cart?preview=${product.slug}&previewQty=${quantity}&deliveryArea=lilongwe`}>Back to practice cart</Link>
        </div>
      );
    }
    const productsTotalMwk = product.samplePriceMwk * quantity;
    const totalMwk = productsTotalMwk + area.feeMwk;
    return (
      <DemoCheckoutForm
        productSlug={product.slug}
        productName={product.name}
        quantity={quantity}
        unitPriceMwk={product.samplePriceMwk}
        areaId={area.id}
        areaName={area.name}
        deliveryFeeMwk={area.feeMwk}
        productsTotalMwk={productsTotalMwk}
        totalMwk={totalMwk}
      />
    );
  }
  const { error, updated } = params;
  const { sb, user } = await requireUser();
  if (!user) redirect('/login?next=%2Fcheckout');
  const airtelEnabled = process.env.AIRTEL_MONEY_CHECKOUT_ENABLED === 'true';
  const mpambaEnabled = process.env.TNM_MPAMBA_CHECKOUT_ENABLED === 'true';

  const { data: address, error: addressError } = await sb.from('addresses')
    .select('id,label,line,phone,instructions,locations(name)')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .eq('is_default', true)
    .maybeSingle();
  const { data: preview, error: previewError } = address && !addressError
    ? await sb.rpc('checkout_preview', { p_address: address.id })
    : { data: null, error: null };

  async function place(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect('/login?next=%2Fcheckout');
    const method = String(form.get('method'));
    if (!['cod', 'airtel_money', 'tnm_mpamba'].includes(method)) redirect('/checkout?error=Choose%20a%20payment%20method');
    if ((method === 'airtel_money' && process.env.AIRTEL_MONEY_CHECKOUT_ENABLED !== 'true')
      || (method === 'tnm_mpamba' && process.env.TNM_MPAMBA_CHECKOUT_ENABLED !== 'true')) {
      redirect('/checkout?error=Mobile%20money%20checkout%20is%20not%20configured.%20Please%20choose%20Cash%20on%20delivery.');
    }
    const { data: activeDefault, error: addressError } = await sb.from('addresses')
      .select('id')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .eq('is_default', true)
      .maybeSingle();
    if (addressError || !activeDefault) {
      redirect(`/checkout?error=${encodeURIComponent(addressError?.message ?? 'Add a default delivery address in Account before checkout.')}`);
    }
    // All pricing, stock checks and splitting happen inside the database function.
    const { data, error } = await sb.rpc('place_order', { p_address: activeDefault.id, p_method: method });
    if (error) redirect(`/checkout?error=${encodeURIComponent(error.message)}`);
    redirect(`/orders?placed=${data}`);
  }

  return (
    <>
      <h1>Checkout</h1>
      {error && <p className="error">{error}</p>}
      {updated && <p className="notice" role="status">Your default delivery location was updated.</p>}

      <h2>Delivery address</h2>
      {addressError ? (
        <p className="error" role="alert">Your default delivery address could not be loaded. Please try again.</p>
      ) : address ? (
        <div className="checkout-address-card">
          <strong>{address.label || 'Default address'}</strong>
          <span>{address.line}</span>
          <span>{(() => {
            const location = address.locations as { name: string } | { name: string }[] | null;
            return Array.isArray(location) ? location[0]?.name : location?.name;
          })()}</span>
          <small>{address.phone}</small>
          {address.instructions && <small>{address.instructions}</small>}
          <Link href="/account/locations?returnTo=%2Fcheckout">Change in My Locations</Link>
        </div>
      ) : (
        <div className="market-empty">
          <strong>No default delivery location is set.</strong>
          <span>Add or choose your default address in Account to continue.</span>
          <Link className="market-hero-cta" href="/account/locations?returnTo=%2Fcheckout">Manage My Locations</Link>
        </div>
      )}

      {preview && !preview.deliverable && (
        <div className="error">
          <strong>Delivery is not available at your saved address.</strong> {preview.message} You can update your default location in My Locations.
        </div>
      )}
      {previewError && <p className="error" role="alert">Delivery and checkout totals could not be verified. Please refresh or try again.</p>}

      {preview?.deliverable && !previewError && (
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
