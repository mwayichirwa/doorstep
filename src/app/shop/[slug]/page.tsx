import { notFound } from 'next/navigation';
import { requireUser, supabaseServer } from '@/lib/supabase/server';
import { addProductToCart, toggleWishlist } from '@/app/storefront-actions';
import { ProductCard } from '@/app/storefront-components';

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ cart?: string; cart_error?: string; wishlist_error?: string }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const { sb, user } = await requireUser();
  const { data: shop } = await sb.from('vendors')
    .select('id,shop_name,description,slug,is_local_test,contact_phone,locations(name)')
    .eq('slug', slug)
    .eq('status', 'approved')
    .maybeSingle();
  if (!shop) notFound();

  const [{ data: products, error }, { data: savedItems }] = await Promise.all([
    sb.from('products')
      .select('id,name,price_mwk,image_urls,is_featured,category_id,categories(name),vendors!inner(id,shop_name,slug,location_id,is_local_test,locations(name)),product_variants(id,stock,price_mwk)')
      .eq('vendor_id', shop.id)
      .eq('status', 'active')
      .eq('vendors.status', 'approved')
      .order('created_at', { ascending: false }),
    user
      ? sb.from('wishlist_items').select('product_id').eq('user_id', user.id)
      : Promise.resolve({ data: [] }),
  ]);
  const shopLocation = Array.isArray(shop.locations) ? shop.locations[0] : shop.locations;
  const contactPhone = typeof shop.contact_phone === 'string' ? shop.contact_phone : null;
  const whatsappNumber = contactPhone?.replace(/\D/g, '');
  const savedIds = new Set((savedItems ?? []).map((item) => item.product_id));

  async function addFromShop(formData: FormData) {
    'use server';
    await addProductToCart(formData, `/shop/${slug}`);
  }
  async function toggleSaved(formData: FormData) {
    'use server';
    await toggleWishlist(formData, `/shop/${slug}`);
  }

  return (
    <div className="shop-page">
      {query.cart === 'added' && <p className="storefront-alert" role="status">Added to your cart.</p>}
      {query.cart_error && <p className="storefront-alert storefront-alert--error" role="alert">Could not add that item. Check availability and try again.</p>}
      {query.wishlist_error && <p className="storefront-alert storefront-alert--error" role="alert">Your wishlist could not be updated. Please try again.</p>}
      <header className="shop-page-heading">
        <span className="shop-logo shop-page-logo" aria-hidden="true">
          {shop.shop_name.trim().split(/\s+/).slice(0, 2).map((part: string) => part[0]).join('').toUpperCase()}
        </span>
        <div>
          <p className="eyebrow">{shop.is_local_test ? 'Local test shop · not verified' : 'Approved local seller'}</p>
          <h1>{shop.shop_name}</h1>
          <p className="market-product-location"><span aria-hidden="true">⌖</span> {shopLocation?.name ?? 'Malawi'}</p>
          {shop.description && <p className="shop-description">{shop.description}</p>}
        </div>
        {shop.is_local_test
          ? <span className="shop-verified shop-verified--test">Local test · not verified</span>
          : <span className="shop-verified"><span aria-hidden="true">✓</span> Approved</span>}
      </header>
      {!shop.is_local_test && contactPhone && whatsappNumber && (
        <section className="shop-contact-panel" aria-label="Contact this shop">
          <div>
            <strong>Contact {shop.shop_name}</strong>
            <span>{contactPhone}</span>
          </div>
          <a href={`tel:${contactPhone}`}>Call shop</a>
          <a
            href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hello, I found ${shop.shop_name} on DOORSTEP.`)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            WhatsApp
          </a>
        </section>
      )}
      <section className="market-section" aria-labelledby="shop-products-heading">
        <div className="section-heading">
          <div><p className="eyebrow">From this shop</p><h2 id="shop-products-heading">Products</h2></div>
        </div>
        {error ? (
          <div className="market-empty" role="alert"><strong>Products could not be loaded.</strong><span>Please refresh the page to try again.</span></div>
        ) : products?.length ? (
          <div className="market-product-grid">{products.map((product) => {
            const category = Array.isArray(product.categories) ? product.categories[0] : product.categories;
            const stock = (product.product_variants ?? []).reduce((total, variant) => total + variant.stock, 0);
            const availableVariant = product.product_variants?.find((variant) => variant.stock > 0);
            return (
              <ProductCard
                key={product.id}
                product={{
                  id: product.id,
                  name: product.name,
                  price: availableVariant?.price_mwk ?? product.price_mwk,
                  imageUrl: product.image_urls?.[0] ?? null,
                  category: category?.name ?? 'Marketplace',
                  shop: shop.shop_name,
                  shopHref: `/shop/${shop.slug}`,
                  localTestShop: shop.is_local_test,
                  location: shopLocation?.name ?? 'Malawi',
                  stock,
                  variantId: availableVariant?.id,
                  featured: product.is_featured,
                  saved: savedIds.has(product.id),
                }}
                addAction={addFromShop}
                wishlistAction={toggleSaved}
              />
            );
          })}</div>
        ) : (
          <div className="market-empty"><strong>This shop has no active listings yet.</strong><span>Check back later for new products.</span></div>
        )}
      </section>
    </div>
  );
}
