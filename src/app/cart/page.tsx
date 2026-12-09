import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';
import { developmentDeliveryAreas, developmentShowcaseProducts } from '../development-showcase';

type CartSearchParams = { error?: string; updated?: string; preview?: string; previewQty?: string; deliveryArea?: string };

export default async function Cart({ searchParams }: { searchParams: Promise<CartSearchParams> }) {
  const params = await searchParams;
  const isDemoPreview = process.env.NODE_ENV === 'development' && typeof params.preview === 'string';
  const demoCartProduct = isDemoPreview
    ? developmentShowcaseProducts.find((product) => product.slug === params.preview)
    : undefined;
  const requestedPreviewQty = Number(params.previewQty);
  const demoCartQty = Number.isSafeInteger(requestedPreviewQty) && requestedPreviewQty >= 1 && requestedPreviewQty <= 100
    ? requestedPreviewQty
    : 1;
  const { sb, user } = await requireUser();
  if (!user && !isDemoPreview) redirect('/login?next=%2Fcart');
  const [{ data: items, error: cartError }, { data: addresses, error: addressError }] = await Promise.all([
    isDemoPreview
      ? Promise.resolve({ data: [], error: null })
      : sb.from('cart_items')
        .select('variant_id,quantity,product_variants(name,price_mwk,stock,products(id,name,status,vendor_id,price_mwk,vendors(id,shop_name,status)))')
        .eq('user_id', user!.id),
    isDemoPreview
      ? Promise.resolve({ data: null, error: null })
      : sb.from('addresses').select('id')
        .eq('user_id', user!.id)
        .eq('is_active', true)
        .eq('is_default', true)
        .maybeSingle(),
  ]);

  async function setQty(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    const variantId = Number(form.get('variant'));
    const qty = Number(form.get('qty'));
    if (!Number.isSafeInteger(variantId) || variantId < 1 || !Number.isSafeInteger(qty) || qty < 0 || qty > 100) {
      redirect('/cart?error=Enter%20a%20valid%20quantity');
    }

    if (qty === 0) {
      const { error } = await sb.from('cart_items').delete().eq('user_id', user!.id).eq('variant_id', variantId);
      if (error) redirect(`/cart?error=${encodeURIComponent(error.message)}`);
    } else {
      const { data: variant, error: variantError } = await sb.from('product_variants')
        .select('stock,products(status,vendors(status))')
        .eq('id', variantId)
        .maybeSingle();
      const product = Array.isArray(variant?.products) ? variant.products[0] : variant?.products;
      const vendor = Array.isArray(product?.vendors) ? product.vendors[0] : product?.vendors;
      if (variantError) redirect(`/cart?error=${encodeURIComponent(variantError.message)}`);
      if (!variant || product?.status !== 'active' || vendor?.status !== 'approved') {
        redirect('/cart?error=This%20listing%20is%20no%20longer%20available.%20Remove%20it%20from%20your%20cart.');
      }
      if (qty > variant.stock) redirect(`/cart?error=Only%20${variant.stock}%20unit(s)%20are%20currently%20available`);
      const { error } = await sb.from('cart_items').update({ quantity: qty }).eq('user_id', user!.id).eq('variant_id', variantId);
      if (error) redirect(`/cart?error=${encodeURIComponent(error.message)}`);
    }

    revalidatePath('/cart');
    revalidatePath('/');
    revalidatePath('/checkout');
    redirect('/cart?updated=1');
  }

  const unwrap = <T,>(value: T | T[] | null | undefined): T | undefined =>
    Array.isArray(value) ? value[0] : value ?? undefined;
  const rows = (items ?? []).map((item: any) => {
    const variant = unwrap(item.product_variants);
    const product = unwrap(variant?.products);
    const vendor = unwrap(product?.vendors);
    const price = variant?.price_mwk ?? product?.price_mwk ?? null;
    const validListing = Boolean(
      variant && product?.status === 'active' && vendor?.status === 'approved' && variant.stock > 0 && price !== null,
    );
    return {
      id: item.variant_id as number,
      qty: item.quantity as number,
      name: product?.name ?? 'Unavailable product',
      variant: variant?.name ?? '',
      shop: vendor?.shop_name ?? 'Unavailable seller',
      group: vendor?.id ? String(vendor.id) : 'unavailable',
      price: price as number | null,
      stock: variant?.stock ?? 0,
      validListing,
    };
  });
  const groupedRows = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = groupedRows.get(row.group) ?? [];
    group.push(row);
    groupedRows.set(row.group, group);
  }
  const allRowsValid = rows.length > 0 && rows.every((row) => row.validListing && row.qty <= row.stock);
  const selectedAddress = addresses?.id;
  const previewResult = allRowsValid && selectedAddress
    ? await sb.rpc('checkout_preview', { p_address: selectedAddress })
    : null;
  const preview = previewResult?.data as {
    deliverable?: boolean;
    message?: string;
    products_total_mwk?: number;
    delivery_fee_mwk?: number;
    grand_total_mwk?: number;
    zone?: string;
  } | null;
  const subtotal = rows.reduce((total, row) => total + (row.price ?? 0) * row.qty, 0);
  const selectedDemoArea = developmentDeliveryAreas.find((area) => area.id === params.deliveryArea)
    ?? developmentDeliveryAreas[0];
  const demoDeliveryFee = selectedDemoArea.feeMwk;
  const demoTotal = demoCartProduct
    ? demoCartProduct.samplePriceMwk * demoCartQty + (demoDeliveryFee ?? 0)
    : 0;

  return (
    <div className="cart-page">
      <header className="cart-page-heading">
        <div><p className="eyebrow">Review before checkout</p><h1>Your Cart</h1></div>
        <Link className="section-link" href="/">Continue shopping <span aria-hidden="true">→</span></Link>
      </header>
      {params.error && <p className="storefront-alert storefront-alert--error" role="alert">{params.error}</p>}
      {params.updated && <p className="storefront-alert" role="status">Your cart was updated.</p>}
      {!isDemoPreview && cartError && <p className="storefront-alert storefront-alert--error" role="alert">Your cart could not be loaded. Please refresh the page.</p>}
      {!isDemoPreview && addressError && <p className="storefront-alert storefront-alert--error" role="alert">Saved delivery addresses could not be loaded; delivery charges will be shown at checkout.</p>}

      {demoCartProduct ? (
        <>
          <p className="storefront-alert" role="status">Practice mode · sample prices and delivery estimates only. Nothing here enters your real cart or creates an order.</p>
          <div className="cart-vendor-groups">
            <section className="cart-vendor-group">
              <h2>Sample seller · preview only</h2>
              <div className="cart-items-list">
                <article className="cart-item">
                  <div className="cart-item-copy">
                    <strong>{demoCartProduct.name}</strong>
                    <span>{demoCartProduct.category}</span>
                    <small>{formatMwk(demoCartProduct.samplePriceMwk)} each</small>
                  </div>
                  <strong className="cart-item-subtotal">{formatMwk(demoCartProduct.samplePriceMwk * demoCartQty)}</strong>
                  <form action="/cart" method="get" className="cart-quantity-form">
                    <input type="hidden" name="preview" value={demoCartProduct.slug} />
                    <input type="hidden" name="deliveryArea" value={selectedDemoArea.id} />
                    <label>
                      <span className="visually-hidden">Quantity for {demoCartProduct.name}</span>
                      <input name="previewQty" type="number" min="1" max="100" defaultValue={demoCartQty} inputMode="numeric" />
                    </label>
                    <button className="secondary">Update</button>
                  </form>
                  <form action="/cart" method="get">
                    <input type="hidden" name="preview" value="clear" />
                    <button type="submit" className="cart-remove-button">Remove</button>
                  </form>
                </article>
              </div>
              <p className="cart-vendor-subtotal">Seller subtotal: {formatMwk(demoCartProduct.samplePriceMwk * demoCartQty)}</p>
              <form action="/cart" method="get" className="demo-delivery-form">
                <input type="hidden" name="preview" value={demoCartProduct.slug} />
                <input type="hidden" name="previewQty" value={demoCartQty} />
                <label htmlFor="demo-delivery-area">Practice delivery area</label>
                <select id="demo-delivery-area" name="deliveryArea" defaultValue={selectedDemoArea.id}>
                  {developmentDeliveryAreas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}
                </select>
                <button className="secondary">Check delivery price</button>
              </form>
            </section>
          </div>
          <section className="cart-total-card" aria-label="Order total preview">
            <h2>Order Summary</h2>
            <p><span>Sample products</span><strong>{formatMwk(demoCartProduct.samplePriceMwk * demoCartQty)}</strong></p>
            {demoDeliveryFee !== null ? (
              <>
                <p><span>Doorstep delivery · {selectedDemoArea.zone}</span><strong>{formatMwk(demoDeliveryFee)}</strong></p>
                <p className="cart-grand-total"><span>Estimated total</span><strong>{formatMwk(demoTotal)}</strong></p>
                <p className="cart-delivery-note">Practice estimate from seeded demo rates, not a live delivery quote.</p>
                <Link
                  className="market-hero-cta cart-checkout-button"
                  href={`/checkout?demo=1&item=${demoCartProduct.slug}&qty=${demoCartQty}&area=${selectedDemoArea.id}`}
                >
                  Practice Checkout <span aria-hidden="true">→</span>
                </Link>
              </>
            ) : (
              <>
                <p className="cart-delivery-note">No delivery zone is configured for {selectedDemoArea.name} in this practice data.</p>
                <button className="cart-checkout-button" disabled>Choose an available practice area</button>
              </>
            )}
          </section>
        </>
      ) : isDemoPreview ? (
        <div className="market-empty">
          <strong>Preview cart is empty.</strong>
          <span>This preview never changes your real cart.</span>
          <Link className="market-hero-cta" href="/#popular-products">Browse sample products</Link>
        </div>
      ) : !cartError && rows.length === 0 ? (
        <div className="market-empty">
          <strong>Your cart is empty.</strong>
          <span>Browse products from approved local sellers and add them here.</span>
          <Link className="market-hero-cta" href="/">Browse products</Link>
        </div>
      ) : !cartError ? (
        <>
          <div className="cart-vendor-groups">
            {[...groupedRows.entries()].map(([groupId, vendorRows]) => (
              <section className="cart-vendor-group" key={groupId}>
                <h2>{vendorRows[0].shop}</h2>
                <div className="cart-items-list">
                  {vendorRows.map((row) => (
                    <article className="cart-item" key={row.id}>
                      <div className="cart-item-copy">
                        <strong>{row.name}</strong>
                        {row.variant && <span>{row.variant}</span>}
                        <small>{row.price !== null ? `${formatMwk(row.price)} each` : 'Current price unavailable'}</small>
                        {!row.validListing && <span className="cart-item-error">This listing is no longer available. Remove it to continue.</span>}
                        {row.validListing && row.qty > row.stock && <span className="cart-item-error">Only {row.stock} in stock. Update the quantity to continue.</span>}
                      </div>
                      <strong className="cart-item-subtotal">{row.price !== null ? formatMwk(row.price * row.qty) : '—'}</strong>
                      {row.validListing && (
                        <form action={setQty} className="cart-quantity-form">
                          <input type="hidden" name="variant" value={row.id} />
                          <label>
                            <span className="visually-hidden">Quantity for {row.name}</span>
                            <input name="qty" type="number" min="1" max={Math.min(row.stock, 100)} defaultValue={row.qty} inputMode="numeric" />
                          </label>
                          <button className="secondary">Update</button>
                        </form>
                      )}
                      <form action={setQty}>
                        <input type="hidden" name="variant" value={row.id} />
                        <input type="hidden" name="qty" value="0" />
                        <button className="cart-remove-button" aria-label={`Remove ${row.name} from cart`}>Remove</button>
                      </form>
                    </article>
                  ))}
                </div>
                <p className="cart-vendor-subtotal">
                  Seller subtotal: {formatMwk(vendorRows.reduce((total, row) => total + (row.price ?? 0) * row.qty, 0))}
                </p>
              </section>
            ))}
          </div>

          <section className="cart-total-card" aria-label="Order total">
            <h2>Order Summary</h2>
            <p><span>Products</span><strong>{formatMwk(preview?.products_total_mwk ?? subtotal)}</strong></p>
            {preview?.deliverable ? (
              <>
                <p><span>Delivery ({preview.zone})</span><strong>{formatMwk(preview.delivery_fee_mwk ?? 0)}</strong></p>
                <p className="cart-grand-total"><span>Total payable</span><strong>{formatMwk(preview.grand_total_mwk ?? subtotal)}</strong></p>
              </>
            ) : (
              <p className="cart-delivery-note">
                {previewResult?.error
                  ? 'Delivery could not be estimated. The checkout will recheck your address and delivery zone.'
                  : preview?.message ?? (selectedAddress
                    ? 'Delivery is not available at your saved address. Choose another address at checkout.'
                    : 'Set a default saved address in Account to calculate delivery and the total payable.')}
              </p>
            )}
            <Link className="cart-location-link" href="/account/locations">Manage My Locations</Link>
            <p className="cart-payment-note">Available payment methods are shown during checkout. Mobile money appears only when enabled for the marketplace.</p>
            {allRowsValid ? (
              <Link className="market-hero-cta cart-checkout-button" href="/checkout">Secure Checkout <span aria-hidden="true">→</span></Link>
            ) : (
              <button className="cart-checkout-button" disabled>Update or remove unavailable items to continue</button>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
