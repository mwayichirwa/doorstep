import Link from 'next/link';
import { requireUser } from '@/lib/supabase/server';
import { addProductToCart, toggleWishlist } from '@/app/storefront-actions';
import { ProductCard } from '@/app/storefront-components';

export default async function WishlistPage({ searchParams }: { searchParams: Promise<{ cart?: string; cart_error?: string; wishlist_error?: string }> }) {
  const params = await searchParams;
  const { sb, user } = await requireUser();
  if (!user) {
    return (
      <section className="market-empty wishlist-empty">
        <h1>Your wishlist</h1>
        <p>Sign in to save products and find them here again.</p>
        <Link className="market-hero-cta" href="/login?next=%2Fwishlist">Sign in</Link>
      </section>
    );
  }

  const { data: savedItems, error: wishlistError } = await sb.from('wishlist_items')
    .select('product_id')
    .eq('user_id', user.id);
  const savedIds = (savedItems ?? []).map((item) => item.product_id);
  const { data: products, error: productError } = savedIds.length
    ? await sb.from('products')
      .select('id,name,price_mwk,image_urls,is_featured,category_id,categories(name),vendors!inner(id,shop_name,slug,location_id,is_local_test,locations(name)),product_variants(id,stock,price_mwk)')
      .in('id', savedIds)
      .eq('status', 'active')
      .eq('vendors.status', 'approved')
      .order('created_at', { ascending: false })
    : { data: [], error: null };

  async function addFromWishlist(formData: FormData) {
    'use server';
    await addProductToCart(formData, '/wishlist');
  }
  async function removeFromWishlist(formData: FormData) {
    'use server';
    await toggleWishlist(formData, '/wishlist');
  }

  return (
    <div className="market-section">
      {params.cart === 'added' && <p className="storefront-alert" role="status">Added to your cart.</p>}
      {params.cart_error && <p className="storefront-alert storefront-alert--error" role="alert">Could not add that item. Check availability and try again.</p>}
      {params.wishlist_error && <p className="storefront-alert storefront-alert--error" role="alert">Your wishlist could not be updated. Please try again.</p>}
      <div className="section-heading">
        <div><p className="eyebrow">Saved for later</p><h1>Your Wishlist</h1></div>
      </div>
      {wishlistError || productError ? (
        <div className="market-empty" role="alert"><strong>Your wishlist could not be loaded.</strong><span>Please refresh the page to try again.</span></div>
      ) : products?.length ? (
        <div className="market-product-grid">{products.map((product) => {
          const vendor = Array.isArray(product.vendors) ? product.vendors[0] : product.vendors;
          const location = Array.isArray(vendor?.locations) ? vendor.locations[0] : vendor?.locations;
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
                shop: vendor?.shop_name ?? 'Local shop',
                shopHref: vendor?.slug ? `/shop/${vendor.slug}` : '/',
                localTestShop: vendor?.is_local_test ?? false,
                location: location?.name ?? 'Malawi',
                stock,
                variantId: availableVariant?.id,
                featured: product.is_featured,
                saved: true,
              }}
              addAction={addFromWishlist}
              wishlistAction={removeFromWishlist}
            />
          );
        })}</div>
      ) : (
        <div className="market-empty"><strong>Your wishlist is empty.</strong><span>Save products you like and they’ll be waiting here.</span><Link className="section-link" href="/">Explore products →</Link></div>
      )}
    </div>
  );
}
