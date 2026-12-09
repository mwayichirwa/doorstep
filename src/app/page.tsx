import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { addProductToCart, toggleWishlist } from './storefront-actions';
import { ProductCard, ShowcaseProductCard, ShopCard } from './storefront-components';
import { categoryTiles, marketplaceImageUrl } from './marketplace-categories';
import { developmentShowcaseProducts } from './development-showcase';

type SearchParams = {
  q?: string;
  category?: string;
  minPrice?: string;
  maxPrice?: string;
  shop?: string;
  available?: string;
  all?: string;
  page?: string;
  cart?: string;
  cart_error?: string;
  wishlist_error?: string;
};

export default async function Home({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const sb = await supabaseServer();
  const [
    { data: categories, error: categoryError },
    { data: userData },
    { data: filterShops, error: filterShopError },
  ] = await Promise.all([
    sb.from('categories').select('id,name,slug').order('name'),
    sb.auth.getUser(),
    sb.from('vendors').select('id,shop_name').eq('status', 'approved').order('shop_name').limit(100),
  ]);
  let selectedZoneId: number | null = null;
  let savedLocationError = false;
  if (userData.user) {
    const { data: defaultAddress, error: addressError } = await sb.from('addresses')
      .select('location_id')
      .eq('user_id', userData.user.id)
      .eq('is_active', true)
      .eq('is_default', true)
      .maybeSingle();
    if (addressError) {
      savedLocationError = true;
    } else if (defaultAddress) {
      const { data: zoneId, error: zoneLookupError } = await sb.rpc('zone_for_location', { p_location: defaultAddress.location_id });
      if (zoneLookupError) savedLocationError = true;
      else if (zoneId !== null) selectedZoneId = Number(zoneId);
    }
  }
  const categoryIds = new Map((categories ?? []).map((category) => [category.slug, category.id]));
  const selectedCategory = params.category ? Number(params.category) : null;
  let filterError: string | null = categoryError || filterShopError ? 'Marketplace options could not be loaded. Please refresh the page.' : null;
  const requestedPage = params.page && /^\d+$/.test(params.page) ? Number(params.page) : 1;
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1 || requestedPage > 10000) {
    filterError = 'That product page is not available.';
  }
  const pageSize = 24;
  const pageNumber = params.all === '1' ? requestedPage : 1;
  const minPrice = params.minPrice && /^\d+$/.test(params.minPrice) ? Number(params.minPrice) : null;
  const maxPrice = params.maxPrice && /^\d+$/.test(params.maxPrice) ? Number(params.maxPrice) : null;
  const selectedShopId = params.shop && /^\d+$/.test(params.shop) ? Number(params.shop) : null;
  if ((params.minPrice && minPrice === null) || (params.maxPrice && maxPrice === null)) {
    filterError = 'Enter a valid minimum and maximum price in MWK.';
  }
  if (minPrice !== null && maxPrice !== null && maxPrice < minPrice) {
    filterError = 'Maximum price must be greater than or equal to minimum price.';
  }
  if (params.shop && (!selectedShopId || !(filterShops ?? []).some((shop) => shop.id === selectedShopId))) {
    filterError = 'Choose an approved seller.';
  }
  let coveredLocationIds: number[] | null = null;

  if (params.category && (!Number.isSafeInteger(selectedCategory) || !categoryIdsHas(categories, selectedCategory))) {
    filterError = 'That category is not available.';
  }
  if (selectedZoneId !== null) {
    const { data: zoneLocations, error: zoneError } = await sb
      .from('delivery_zone_locations')
      .select('location_id')
      .eq('zone_id', selectedZoneId);
    if (zoneError) filterError = 'Could not load delivery availability. Please try again.';
    const descendants = await Promise.all((zoneLocations ?? []).map(({ location_id }) =>
      sb.rpc('location_descendants', { p_location: location_id }),
    ));
    if (descendants.some(({ error }) => error)) {
      filterError = 'Could not load delivery availability. Please try again.';
      coveredLocationIds = [];
    } else {
      coveredLocationIds = [...new Set((zoneLocations ?? []).flatMap(({ location_id }, index) =>
        [location_id, ...(descendants[index].data ?? [])],
      ))];
    }
  }

  const search = params.q?.trim() ?? '';
  let matchingShopIds: number[] = [];
  if (search) {
    let shopSearch = sb
      .from('vendors')
      .select('id,shop_name,slug,location_id,is_featured,locations(name)')
      .eq('status', 'approved')
      .ilike('shop_name', `%${search.replace(/[%_,]/g, ' ')}%`)
      .order('is_featured', { ascending: false })
      .limit(8);
    if (selectedZoneId !== null && coveredLocationIds) shopSearch = shopSearch.in('location_id', coveredLocationIds);
    const { data: shops, error: shopSearchError } = await shopSearch;
    if (shopSearchError) filterError = 'Search is temporarily unavailable. Please try again.';
    matchingShopIds = (shops ?? []).map((shop) => shop.id);
  }

  const makeProductQuery = (recent = false) => {
    let query = sb.from('products')
      .select('id,name,price_mwk,image_urls,is_featured,created_at,category_id,categories(name),vendors!inner(id,shop_name,slug,location_id,is_local_test,locations(name)),product_variants(id,stock,price_mwk)', !recent ? { count: 'exact' } : undefined)
      .eq('status', 'active')
      .eq('vendors.status', 'approved')
      .order(recent ? 'created_at' : 'is_featured', { ascending: false });
    if (!recent) query = query.order('created_at', { ascending: false });
    if (params.category && selectedCategory) query = query.eq('category_id', selectedCategory);
    if (selectedZoneId !== null && coveredLocationIds) query = query.in('vendors.location_id', coveredLocationIds);
    if (selectedShopId) query = query.eq('vendor_id', selectedShopId);
    if (search) query = query.textSearch('search', search, { type: 'websearch', config: 'simple' });
    if (recent) return query.limit(8);
    return params.all === '1'
      ? query.range((pageNumber - 1) * pageSize, pageNumber * pageSize - 1)
      : query.limit(60);
  };

  const recentOrdersQuery = userData.user
    ? sb.from('orders')
      .select('id,reference,status,created_at,vendor_orders(status,delivery_assignments(status))')
      .order('created_at', { ascending: false })
      .limit(3)
    : Promise.resolve({ data: [], error: null });
  const [productResult, recentResult, recentOrdersResult] = await Promise.all([
    filterError ? Promise.resolve({ data: [], error: null }) : makeProductQuery(),
    filterError || search ? Promise.resolve({ data: [], error: null }) : makeProductQuery(true),
    recentOrdersQuery,
  ]);
  if (productResult.error || recentResult.error) filterError = 'Products could not be loaded. Please try again.';
  let products = productResult.data ?? [];
  if (matchingShopIds.length && !filterError && params.all !== '1') {
    let shopProducts = sb.from('products')
      .select('id,name,price_mwk,image_urls,is_featured,created_at,category_id,categories(name),vendors!inner(id,shop_name,slug,location_id,is_local_test,locations(name)),product_variants(id,stock,price_mwk)')
      .eq('status', 'active')
      .eq('vendors.status', 'approved')
      .in('vendor_id', matchingShopIds)
      .order('created_at', { ascending: false })
      .limit(60);
    if (params.category && selectedCategory) shopProducts = shopProducts.eq('category_id', selectedCategory);
    if (selectedZoneId !== null && coveredLocationIds) shopProducts = shopProducts.in('vendors.location_id', coveredLocationIds);
    if (selectedShopId) shopProducts = shopProducts.eq('vendor_id', selectedShopId);
    const { data, error } = await shopProducts;
    if (error) filterError = 'Search is temporarily unavailable. Please try again.';
    products = [...products, ...(data ?? []).filter((item) => !products.some((match) => match.id === item.id))];
  }

  let featuredShopQuery = sb.from('vendors')
    .select('id,shop_name,slug,location_id,is_featured,is_local_test,locations(name)')
    .eq('status', 'approved')
    .order('shop_name')
    .limit(6);
  if (!search && !selectedShopId) featuredShopQuery = featuredShopQuery.eq('is_featured', true);
  if (selectedShopId) featuredShopQuery = featuredShopQuery.eq('id', selectedShopId);
  if (selectedZoneId !== null && coveredLocationIds) featuredShopQuery = featuredShopQuery.in('location_id', coveredLocationIds);
  if (search) featuredShopQuery = sb.from('vendors')
    .select('id,shop_name,slug,location_id,is_featured,is_local_test,locations(name)')
    .eq('status', 'approved')
    .ilike('shop_name', `%${search.replace(/[%_,]/g, ' ')}%`)
    .order('shop_name')
    .limit(6);
  if (search && selectedZoneId !== null && coveredLocationIds) featuredShopQuery = featuredShopQuery.in('location_id', coveredLocationIds);
  if (selectedShopId) featuredShopQuery = featuredShopQuery.eq('id', selectedShopId);
  const [{ data: featuredShops, error: featuredShopError }, { data: savedItems, error: wishlistError }] = await Promise.all([
    featuredShopQuery,
    userData.user
      ? sb.from('wishlist_items').select('product_id').eq('user_id', userData.user.id)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (featuredShopError) filterError = 'Shops could not be loaded. Please try again.';
  if (wishlistError) filterError = 'Your saved products could not be loaded. Please refresh the page.';
  const savedProductIds = new Set((savedItems ?? []).map((item) => item.product_id));
  const getPrice = (product: any) => product.product_variants?.find((variant: { stock: number }) => variant.stock > 0)?.price_mwk ?? product.price_mwk;
  products = products.filter((product: any) => {
    const stock = (product.product_variants ?? []).reduce((total: number, variant: { stock: number }) => total + variant.stock, 0);
    const price = getPrice(product);
    return (params.available !== '1' || stock > 0)
      && (minPrice === null || price >= minPrice)
      && (maxPrice === null || price <= maxPrice);
  });
  const recommendedProducts = products.filter((product: any) => product.is_featured).slice(0, params.all === '1' ? pageSize : 4);
  const recommendedIds = new Set(recommendedProducts.map((product: any) => product.id));
  const popularProducts = products.filter((product: any) => !recommendedIds.has(product.id)).slice(0, params.all === '1' ? pageSize : 8);
  const productCount = 'count' in productResult ? productResult.count ?? products.length : products.length;
  const showDevelopmentShowcase = process.env.NODE_ENV === 'development'
    && products.length === 0
    && !search
    && !params.category
    && selectedZoneId === null
    && !params.shop
    && !params.minPrice
    && !params.maxPrice
    && params.available !== '1'
    && params.all !== '1';
  const recentProducts = (recentResult.data ?? []).filter((product: any) => {
    const stock = (product.product_variants ?? []).reduce((total: number, variant: { stock: number }) => total + variant.stock, 0);
    const price = getPrice(product);
    return (params.available !== '1' || stock > 0)
      && (minPrice === null || price >= minPrice)
      && (maxPrice === null || price <= maxPrice);
  });
  const wishlistIds = savedProductIds;

  async function addFromHome(formData: FormData) {
    'use server';
    await addProductToCart(formData, '/');
  }

  async function toggleSaved(formData: FormData) {
    'use server';
    await toggleWishlist(formData, '/');
  }

  const categoryMap = new Map((categories ?? []).map((category) => [category.slug, category]));
  const userSaved = (id: number) => wishlistIds.has(id);
  const allProductsParams = new URLSearchParams();
  if (params.q) allProductsParams.set('q', params.q);
  if (params.category) allProductsParams.set('category', params.category);
  if (params.minPrice) allProductsParams.set('minPrice', params.minPrice);
  if (params.maxPrice) allProductsParams.set('maxPrice', params.maxPrice);
  if (params.shop) allProductsParams.set('shop', params.shop);
  if (params.available === '1') allProductsParams.set('available', '1');
  allProductsParams.set('all', '1');
  allProductsParams.set('page', '1');
  const allProductsHref = `/?${allProductsParams.toString()}#popular-products`;
  const pageHref = (page: number) => {
    const pageParams = new URLSearchParams(allProductsParams);
    pageParams.set('page', String(page));
    return `/?${pageParams.toString()}#popular-products`;
  };
  const renderCard = (product: any) => {
    const vendor = Array.isArray(product.vendors) ? product.vendors[0] : product.vendors;
    const category = Array.isArray(product.categories) ? product.categories[0] : product.categories;
    const location = Array.isArray(vendor?.locations) ? vendor.locations[0] : vendor?.locations;
    const stock = (product.product_variants ?? []).reduce((total: number, variant: { stock: number }) => total + variant.stock, 0);
    const availableVariant = product.product_variants?.find((variant: { stock: number }) => variant.stock > 0);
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
          saved: userSaved(product.id),
        }}
        addAction={addFromHome}
        wishlistAction={toggleSaved}
      />
    );
  };

  return (
    <div className="storefront">
      {params.cart === 'added' && <p className="storefront-alert" role="status">Added to your cart.</p>}
      {params.cart_error && <p className="storefront-alert storefront-alert--error" role="alert">Could not add that item. Check availability and try again.</p>}
      {params.wishlist_error && <p className="storefront-alert storefront-alert--error" role="alert">Your wishlist could not be updated. Please try again.</p>}
      {filterError && <p className="storefront-alert storefront-alert--error" role="alert">{filterError}</p>}
      {savedLocationError && (
        <p className="storefront-alert storefront-alert--error" role="alert">
          We couldn’t verify your saved delivery area. You can still browse; delivery availability will be confirmed before checkout.
        </p>
      )}

      <section className="market-hero">
        <div className="market-hero-copy">
          <p className="eyebrow"><span className="eyebrow-dot" /> Malawi’s homegrown marketplace</p>
          <h1>Everything you need, <span>delivered to your doorstep.</span></h1>
          <p>Discover products from trusted local sellers across Malawi.</p>
          <Link className="market-hero-cta" href="#popular-products">Start Shopping <span aria-hidden="true">→</span></Link>
        </div>
        <div className="market-hero-image" role="img" aria-label="A smiling customer receiving a package at home">
          <div className="hero-image-note"><span className="hero-note-icon" aria-hidden="true">✓</span><span><strong>Shop local</strong><small>From trusted Malawi sellers</small></span></div>
        </div>
      </section>

      {userData.user && recentOrdersResult.error && (
        <p className="storefront-alert storefront-alert--error" role="alert">Your recent orders could not be loaded. Open My Orders to check order status.</p>
      )}
      {userData.user && recentOrdersResult.data?.length ? (
        <section className="market-section recent-orders-section" aria-labelledby="recent-orders-heading">
          <div className="section-heading">
            <div><p className="eyebrow">Updates from your sellers and delivery partners</p><h2 id="recent-orders-heading">My Recent Orders</h2></div>
            <Link className="section-link" href="/orders">Track My Orders <span aria-hidden="true">→</span></Link>
          </div>
          <div className="recent-order-grid">
            {recentOrdersResult.data.map((order: any) => (
              <Link className="recent-order-card" href="/orders" key={order.id}>
                <span><strong>Order {order.reference}</strong><small>{new Date(order.created_at).toLocaleDateString('en-GB')}</small></span>
                <span className="order-status-pill">{homeOrderStatus(order)}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section id="categories" className="market-section" aria-labelledby="categories-heading">
        <div className="section-heading">
          <div><p className="eyebrow">Explore the marketplace</p><h2 id="categories-heading">Shop by category</h2></div>
          <Link className="section-link" href="/#categories">View All Categories <span aria-hidden="true">→</span></Link>
        </div>
        <div className="category-photo-grid">
          {categoryTiles.map((tile) => {
            const category = categoryMap.get(tile.slug);
            return category ? (
              <Link key={tile.slug} href={`/?category=${category.id}`} className="category-photo-tile">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={marketplaceImageUrl(tile.image, 560)} alt="" loading="lazy" />
                <span>{tile.label}</span>
              </Link>
            ) : null;
          })}
        </div>
      </section>

      <form className="market-filters" action="/" method="get" aria-label="Filter products">
        <div className="market-filters-heading">
          <strong>Refine your search</strong>
          <Link href="/">Clear filters</Link>
        </div>
        {params.q && <input type="hidden" name="q" value={params.q} />}
        <label>Category
          <select name="category" defaultValue={params.category ?? ''}>
            <option value="">All categories</option>
            {(categories ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label>Seller
          <select name="shop" defaultValue={params.shop ?? ''}>
            <option value="">All approved sellers</option>
            {(filterShops ?? []).map((shop) => <option key={shop.id} value={shop.id}>{shop.shop_name}</option>)}
          </select>
        </label>
        <label>Minimum price (MWK)
          <input name="minPrice" type="number" min="0" step="1" inputMode="numeric" defaultValue={params.minPrice ?? ''} />
        </label>
        <label>Maximum price (MWK)
          <input name="maxPrice" type="number" min="0" step="1" inputMode="numeric" defaultValue={params.maxPrice ?? ''} />
        </label>
        <label className="market-filter-checkbox">
          <input type="checkbox" name="available" value="1" defaultChecked={params.available === '1'} />
          In stock only
        </label>
        <button type="submit">Apply filters</button>
        <p className="market-filter-note">Seller availability is filtered by your saved Account location when it is covered by an active zone. Rating filters are unavailable because ratings are not recorded yet.</p>
      </form>

      <section className="market-section" aria-labelledby="deals-heading">
        <div className="section-heading">
          <div><p className="eyebrow">Genuine price drops only</p><h2 id="deals-heading">Today’s Deals</h2></div>
          <span className="section-caption">Sale-price data not configured</span>
        </div>
        <div className="market-empty"><strong>No discounted listings are available yet.</strong><span>We only show deals when genuine sale-price data is configured.</span></div>
      </section>

      <section id="popular-products" className="market-section" aria-labelledby="popular-heading">
        <div className="section-heading">
          <div><p className="eyebrow">{search ? `Results for “${search}”` : showDevelopmentShowcase ? 'Development-only visuals · sample items are not real listings or for sale.' : 'Popular sales rankings are not recorded; browse real listings from approved sellers.'}</p><h2 id="popular-heading">{search ? 'Search results' : 'Popular Products'}</h2></div>
          <span className="section-caption">{showDevelopmentShowcase ? 'Demo preview' : params.all === '1' ? `${products.length} products · page ${pageNumber}` : `${productCount} matching products`}</span>
        </div>
        {popularProducts.length ? (
          <div className="market-product-grid">{popularProducts.map(renderCard)}</div>
        ) : showDevelopmentShowcase ? (
          <div className="market-product-grid">
            {developmentShowcaseProducts.map((product) => (
              <ShowcaseProductCard
                key={product.name}
                name={product.name}
                category={product.category}
                samplePriceMwk={product.samplePriceMwk}
                imageUrl={marketplaceImageUrl(product.image, 640)}
              />
            ))}
          </div>
        ) : (
          <div className="market-empty"><strong>{search ? 'No matching products found.' : recommendedProducts.length ? 'Browse the DOORSTEP-featured listings below.' : 'No products are available yet.'}</strong><span>{search ? 'Try another search or explore the categories above.' : 'Featured and recently added products appear here when available.'}</span></div>
        )}
      </section>

      <section className="market-section" aria-labelledby="shops-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{search ? 'Approved sellers matching your search' : selectedShopId ? 'Approved seller selected in your filters' : 'Meet the people behind the products'}</p>
            <h2 id="shops-heading">{search ? 'Matching Shops' : selectedShopId ? 'Selected Seller' : 'Featured Shops'}</h2>
          </div>
        </div>
        {featuredShops?.length ? (
          <div className="shop-grid">{featuredShops.map((shop: any) => {
            const location = Array.isArray(shop.locations) ? shop.locations[0] : shop.locations;
            return <ShopCard key={shop.id} name={shop.shop_name} href={`/shop/${shop.slug}`} location={location?.name ?? 'Malawi'} verified={!shop.is_local_test} localTest={shop.is_local_test} />;
          })}</div>
        ) : (
          <div className="market-empty"><strong>{search ? 'No matching shops found.' : 'No featured shops just yet.'}</strong><span>{search ? 'Try another search term.' : 'Approved local sellers will appear here as they join the marketplace.'}</span></div>
        )}
      </section>

      <section className="market-section" aria-labelledby="recommended-heading">
        <div className="section-heading">
          <div><p className="eyebrow">Handpicked by DOORSTEP</p><h2 id="recommended-heading">Recommended Products</h2></div>
        </div>
        {recommendedProducts.length ? (
          <div className="market-product-grid market-product-grid--four">{recommendedProducts.map(renderCard)}</div>
        ) : (
          <div className="market-empty"><strong>Recommendations are coming soon.</strong><span>Products featured by DOORSTEP will appear here.</span></div>
        )}
      </section>

      <section className="market-section" aria-labelledby="recent-heading">
        <div className="section-heading">
          <div><p className="eyebrow">Fresh from local sellers</p><h2 id="recent-heading">Recently Added Products</h2></div>
        </div>
        {recentProducts.length ? (
          <div className="market-product-grid market-product-grid--four">{recentProducts.slice(0, 4).map(renderCard)}</div>
        ) : (
          <div className="market-empty"><strong>New finds are on their way.</strong><span>Recently listed products from approved sellers will show up here.</span></div>
        )}
      </section>

      <section className="market-section market-view-all-section" aria-label="Browse all products">
        {params.all === '1' ? (
          <div className="market-pagination">
            {pageNumber > 1 && <Link className="section-link" href={pageHref(pageNumber - 1)}>← Previous products</Link>}
            {productCount > pageNumber * pageSize && <Link className="market-hero-cta" href={pageHref(pageNumber + 1)}>More Products <span aria-hidden="true">→</span></Link>}
            <Link className="section-link" href="/#popular-products">Back to the top <span aria-hidden="true">↑</span></Link>
          </div>
        ) : productCount > 12 || products.length > 12 ? (
          <Link className="market-hero-cta" href={allProductsHref}>View All Products <span aria-hidden="true">→</span></Link>
        ) : null}
      </section>

      <section id="why-doorstep" className="benefit-section" aria-labelledby="benefits-heading">
        <div className="section-heading">
          <div><p className="eyebrow">Shopping, made closer</p><h2 id="benefits-heading">Why Shop with DOORSTEP</h2></div>
        </div>
        <div className="benefit-grid">
          <article><span aria-hidden="true">✓</span><h3>Trusted local sellers</h3><p>Shop from vendors approved by DOORSTEP.</p></article>
          <article><span aria-hidden="true">⌕</span><h3>Convenient shopping</h3><p>Discover local products and shops in one place.</p></article>
          <article><span aria-hidden="true">◈</span><h3>Secure payment options</h3><p>Choose from the payment methods available at checkout.</p></article>
          <article><span aria-hidden="true">⌖</span><h3>Reliable delivery</h3><p>Delivery is available only in active delivery zones.</p></article>
        </div>
      </section>

    </div>
  );
}

function categoryIdsHas(categories: { id: number }[] | null, id: number | null): boolean {
  return Number.isSafeInteger(id) && Boolean(categories?.some((category) => category.id === id));
}

function homeOrderStatus(order: {
  status: string;
  vendor_orders?: { status: string; delivery_assignments?: { status: string }[] }[];
}): string {
  if (order.status === 'cancelled') return 'Cancelled';
  if (order.status === 'pending_payment') return 'Pending';
  const vendors = order.vendor_orders ?? [];
  const statuses = vendors.map((vendor) => vendor.status);
  const deliveries = vendors.flatMap((vendor) => vendor.delivery_assignments ?? []).map((assignment) => assignment.status);
  if (order.status === 'completed' || (statuses.length && statuses.every((status) => ['delivered', 'confirmed'].includes(status)))) return 'Delivered';
  if (statuses.length && statuses.every((status) => ['cancelled', 'rejected'].includes(status))) return 'Cancelled';
  if (deliveries.some((status) => ['picked_up', 'in_transit'].includes(status))) return 'Out for Delivery';
  if (statuses.includes('ready_for_pickup')) return 'Ready for Pickup';
  if (statuses.some((status) => ['accepted', 'preparing', 'picked_up', 'delivered', 'confirmed'].includes(status))) return 'Processing';
  return 'Pending';
}
