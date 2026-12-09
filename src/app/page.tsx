import Link from 'next/link';
import { supabaseServer } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';

type SP = { q?: string; category?: string; min?: string; max?: string; shop?: string; location?: string };
type Category = { id: number; name: string };
type Location = { id: number; name: string; kind: string };
type ProductCardItem = {
  id: string | number;
  href?: string;
  name: string;
  category: string;
  price: number;
  shop: string;
  location: string;
  imageUrl?: string;
  featured?: boolean;
  isDemo?: boolean;
  artClass: string;
  emoji: string;
};
type DemoProduct = ProductCardItem & { categoryId: number; locationNames: string[] };

const demoCategories: Category[] = [
  { id: 1, name: 'Groceries' },
  { id: 2, name: 'Electronics' },
  { id: 3, name: 'Fashion' },
  { id: 4, name: 'Home & Living' },
  { id: 5, name: 'Health & Beauty' },
];

const demoLocations: Location[] = [
  { id: 10, name: 'Lilongwe', kind: 'district' },
  { id: 11, name: 'Mzimba', kind: 'district' },
  { id: 12, name: 'Blantyre', kind: 'district' },
  { id: 13, name: 'Zomba', kind: 'district' },
];

const demoProducts: DemoProduct[] = [
  { id: 'demo-1', name: 'Malawi-grown groundnuts', category: 'Groceries', categoryId: 1, price: 4500, shop: 'Sample local seller', location: 'Lilongwe City', locationNames: ['Lilongwe', 'Central'], emoji: '🥜', artClass: 'product-art--groundnuts', isDemo: true },
  { id: 'demo-2', name: 'Fresh market tomatoes', category: 'Groceries', categoryId: 1, price: 2500, shop: 'Sample local seller', location: 'Blantyre', locationNames: ['Blantyre', 'Southern'], emoji: '🍅', artClass: 'product-art--tomatoes', isDemo: true },
  { id: 'demo-3', name: 'Handwoven chitenje tote', category: 'Fashion', categoryId: 3, price: 18000, shop: 'Sample local seller', location: 'Mzuzu', locationNames: ['Mzimba', 'Northern'], emoji: '👜', artClass: 'product-art--tote', isDemo: true },
  { id: 'demo-4', name: 'Everyday wireless headphones', category: 'Electronics', categoryId: 2, price: 48500, shop: 'Sample local seller', location: 'Lilongwe City', locationNames: ['Lilongwe', 'Central'], emoji: '🎧', artClass: 'product-art--headphones', isDemo: true },
  { id: 'demo-5', name: 'Hand-painted ceramic mug', category: 'Home & Living', categoryId: 4, price: 12000, shop: 'Sample local seller', location: 'Zomba', locationNames: ['Zomba', 'Southern'], emoji: '☕', artClass: 'product-art--mug', isDemo: true },
  { id: 'demo-6', name: 'Baobab body butter', category: 'Health & Beauty', categoryId: 5, price: 8500, shop: 'Sample local seller', location: 'Blantyre', locationNames: ['Blantyre', 'Southern'], emoji: '🧴', artClass: 'product-art--beauty', isDemo: true },
  { id: 'demo-7', name: 'Soft cotton chitenje wrap', category: 'Fashion', categoryId: 3, price: 25000, shop: 'Sample local seller', location: 'Lilongwe City', locationNames: ['Lilongwe', 'Central'], emoji: '🧣', artClass: 'product-art--wrap', isDemo: true },
  { id: 'demo-8', name: 'Woven home basket', category: 'Home & Living', categoryId: 4, price: 16000, shop: 'Sample local seller', location: 'Mzuzu', locationNames: ['Mzimba', 'Northern'], emoji: '🧺', artClass: 'product-art--basket', isDemo: true },
];

function categoryEmoji(name: string) {
  if (name === 'Groceries') return '🥭';
  if (name === 'Electronics') return '🎧';
  if (name === 'Fashion') return '🧵';
  if (name === 'Home & Living') return '🏺';
  if (name === 'Health & Beauty') return '✨';
  return '✦';
}

function ProductCard({ product }: { product: ProductCardItem }) {
  const content = (
    <>
      <div className={`product-art ${product.artClass}`}>
        {product.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.imageUrl} alt={product.name} loading="lazy" />
        ) : (
          <span className="product-emoji" aria-hidden="true">{product.emoji}</span>
        )}
        {product.isDemo && <span className="product-label product-label--demo">Sample listing</span>}
        {!product.isDemo && product.featured && <span className="product-label">Featured</span>}
      </div>
      <div className="product-card-body">
        <p className="product-category">{product.category}</p>
        <h3>{product.name}</h3>
        <div className="product-card-bottom">
          <div>
            <p className="product-shop">{product.shop}</p>
            <p className="product-location"><span aria-hidden="true">⌖</span> {product.location}</p>
          </div>
          <strong className="product-price">{formatMwk(product.price)}</strong>
        </div>
      </div>
    </>
  );

  return product.href ? (
    <Link href={product.href} className="product-card product-card-link">{content}</Link>
  ) : (
    <article className="product-card">{content}</article>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const sb = await supabaseServer();

  const [{ data: categories }, { data: locations }] = await Promise.all([
    sb.from('categories').select('id,name').order('name'),
    sb.from('locations').select('id,name,kind')
      .in('kind', ['region', 'district', 'city', 'trading_centre', 'campus', 'neighbourhood']).order('name'),
  ]);
  const categoryOptions: Category[] = categories?.length ? categories : demoCategories;
  const locationOptions: Location[] = locations?.length ? locations : demoLocations;

  let locationIds: number[] | null = null;
  let locationError: string | null = null;
  if (sp.location) {
    const locationId = Number(sp.location);
    if (!Number.isSafeInteger(locationId) || locationId < 1) {
      locationError = 'Choose a valid marketplace location.';
      locationIds = [];
    } else {
      const { data, error } = await sb.rpc('location_descendants', { p_location: locationId });
      if (error) locationError = 'Could not filter products by location. Please try again.';
      locationIds = data ?? [];
    }
  }

  let query = sb
    .from('products')
    .select('id,name,price_mwk,image_urls,is_featured,vendors!inner(id,shop_name,location_id)')
    .order('is_featured', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(60);
  if (sp.q?.trim()) query = query.textSearch('search', sp.q.trim(), { type: 'websearch', config: 'simple' });
  if (sp.category) query = query.eq('category_id', Number(sp.category));
  const min = parseInt(sp.min ?? '', 10);
  const max = parseInt(sp.max ?? '', 10);
  if (Number.isInteger(min)) query = query.gte('price_mwk', min);
  if (Number.isInteger(max)) query = query.lte('price_mwk', max);
  if (sp.shop) query = query.eq('vendor_id', Number(sp.shop));
  if (sp.location) query = query.in('vendors.location_id', locationIds ?? []);

  let products = null;
  let error: { message: string } | null = locationError ? { message: locationError } : null;
  if (!locationError) {
    const result = await query;
    products = result.data;
    error = result.error;
  }

  const selectedCategory = categoryOptions.find((category) => String(category.id) === sp.category)?.name.toLowerCase();
  const selectedLocation = locationOptions.find((location) => String(location.id) === sp.location)?.name.toLowerCase();
  const demoMatches = demoProducts.filter((product) => {
    const searchable = `${product.name} ${product.category} ${product.shop} ${product.location}`.toLowerCase();
    return (!sp.q?.trim() || searchable.includes(sp.q.trim().toLowerCase()))
      && (!selectedCategory || product.category.toLowerCase() === selectedCategory)
      && (!Number.isInteger(min) || product.price >= min)
      && (!Number.isInteger(max) || product.price <= max)
      && (!selectedLocation || product.locationNames.some((name) => name.toLowerCase() === selectedLocation))
      && !sp.shop;
  });
  const hasFilters = Boolean(sp.q?.trim() || sp.category || sp.min || sp.max || sp.shop || sp.location);
  const showDemo = Boolean(error) || (!hasFilters && !products?.length);

  const liveProducts: ProductCardItem[] = (products ?? []).map((product) => {
    const vendor = Array.isArray(product.vendors) ? product.vendors[0] : product.vendors;
    const vendorLocation = locationOptions.find((location) => location.id === vendor?.location_id)?.name;
    return {
      id: product.id,
      href: `/product/${product.id}`,
      name: product.name,
      category: 'Marketplace find',
      price: product.price_mwk,
      shop: vendor?.shop_name ?? 'DOORSTEP shop',
      location: vendorLocation ?? 'Malawi',
      imageUrl: product.image_urls?.[0],
      featured: product.is_featured,
      artClass: 'product-art--market',
      emoji: '✦',
    };
  });

  const visibleProducts = showDemo ? demoMatches : liveProducts;

  return (
    <div className="storefront">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="eyebrow-dot" /> Malawi’s homegrown marketplace</p>
          <h1>Good things,<br /><span>closer to home.</span></h1>
          <p className="hero-description">Discover the people, products and little everyday finds that make Malawi special. Shop local, all in one place.</p>
          <div className="hero-points">
            <span><span aria-hidden="true">✓</span> Shops from across Malawi</span>
            <span><span aria-hidden="true">✓</span> Made for your doorstep</span>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="hero-sun" />
          <div className="hero-orbit hero-orbit--one" />
          <div className="hero-orbit hero-orbit--two" />
          <div className="hero-bag">🛍️</div>
          <div className="hero-floating-card hero-floating-card--top"><span>✿</span><div><strong>Made nearby</strong><small>Good finds, close to home</small></div></div>
          <div className="hero-floating-card hero-floating-card--bottom"><span>🇲🇼</span><div><strong>Shop Malawi</strong><small>From local sellers</small></div></div>
          <span className="hero-spark hero-spark--one">✦</span>
          <span className="hero-spark hero-spark--two">✳</span>
        </div>
      </section>

      <section className="catalogue-section" aria-labelledby="browse-heading">
        <form className="search-panel" method="get">
          <div className="search-panel-heading">
            <div>
              <p className="eyebrow">Find your next favourite</p>
              <h2 id="browse-heading">What are you looking for?</h2>
            </div>
            <span className="search-note">Search local shops across Malawi</span>
          </div>
          <div className="search-grid">
            <label className="field search-field">
              <span>Search</span>
              <span className="input-with-icon"><span aria-hidden="true">⌕</span><input name="q" placeholder="Try “chitenje” or “groundnuts”" defaultValue={sp.q} /></span>
            </label>
            <label className="field">
              <span>Category</span>
              <select name="category" defaultValue={sp.category ?? ''}>
                <option value="">All categories</option>
                {categoryOptions.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Location</span>
              <select name="location" defaultValue={sp.location ?? ''}>
                <option value="">Anywhere in Malawi</option>
                {locationOptions.map((location) => <option key={location.id} value={location.id}>{location.name} · {location.kind.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
            <label className="field price-field">
              <span>Min price · MWK</span>
              <input name="min" type="number" min="0" inputMode="numeric" placeholder="No minimum" defaultValue={sp.min} />
            </label>
            <label className="field price-field">
              <span>Max price · MWK</span>
              <input name="max" type="number" min="0" inputMode="numeric" placeholder="No maximum" defaultValue={sp.max} />
            </label>
            <button className="search-submit" type="submit"><span aria-hidden="true">⌕</span> Search products</button>
          </div>
        </form>

        <div className="section-heading category-heading">
          <div><p className="eyebrow">A little bit of everything</p><h2>Browse categories</h2></div>
        </div>
        <div className="category-list">
          {categoryOptions.map((category) => (
            <Link key={category.id} href={`/?category=${category.id}`} className={`category-tile${sp.category === String(category.id) ? ' is-selected' : ''}`}>
              <span className="category-icon" aria-hidden="true">{categoryEmoji(category.name)}</span>
              <span>{category.name}</span>
              <span className="category-arrow" aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>

        <div className="section-heading product-heading">
          <div><p className="eyebrow">{showDemo ? 'A preview of what’s to come' : 'Good finds, picked for you'}</p><h2>{hasFilters ? 'Search results' : 'Popular right now'}</h2></div>
          <span className="results-caption">{showDemo ? 'Sample catalogue' : `${visibleProducts.length} finds`}</span>
        </div>

        {showDemo && (
          <div className="preview-notice">
            <span className="preview-notice-icon" aria-hidden="true">✦</span>
            <p><strong>Storefront preview</strong><span>These clearly marked sample listings let us polish the shopping experience before connecting live products.</span></p>
          </div>
        )}

        {visibleProducts.length === 0 ? (
          <div className="empty-state"><span aria-hidden="true">⌕</span><h3>No matching finds just yet</h3><p>Try a different search or clear a filter to explore more of the marketplace.</p><Link href="/" className="text-link">Browse everything <span aria-hidden="true">→</span></Link></div>
        ) : (
          <div className="product-grid">
            {visibleProducts.map((product) => <ProductCard key={product.id} product={product} />)}
          </div>
        )}
      </section>

      <section className="seller-callout">
        <div className="seller-callout-icon" aria-hidden="true">✿</div>
        <div><p className="eyebrow">Your shop belongs here</p><h2>Make something wonderful?</h2><p>Bring your products to shoppers across Malawi.</p></div>
        <Link href="/vendor/shop" className="seller-callout-link">Start selling <span aria-hidden="true">→</span></Link>
      </section>
    </div>
  );
}
