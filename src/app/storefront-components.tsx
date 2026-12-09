import Link from 'next/link';
import { formatMwk } from '@/lib/pricing';

type Product = {
  id: number;
  name: string;
  price: number;
  imageUrl: string | null;
  category: string;
  shop: string;
  shopHref: string;
  localTestShop: boolean;
  location: string;
  stock: number;
  variantId?: number;
  featured: boolean;
  saved: boolean;
};

type Action = (formData: FormData) => void | Promise<void>;

export function ProductCard({
  product,
  addAction,
  wishlistAction,
}: {
  product: Product;
  addAction: Action;
  wishlistAction: Action;
}) {
  return (
    <article className="market-product-card">
      <div className="market-product-image">
        <Link href={`/product/${product.id}`} aria-label={`View ${product.name}`}>
          {product.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.imageUrl} alt={product.name} loading="lazy" />
          ) : (
            <span className="product-placeholder" aria-hidden="true"><span>◇</span><small>Product photo coming soon</small></span>
          )}
        </Link>
        {product.featured && <span className="market-product-badge">Featured</span>}
        <form action={wishlistAction} className="wishlist-form">
          <input type="hidden" name="product" value={product.id} />
          <input type="hidden" name="saved" value={String(product.saved)} />
          <button type="submit" className={`wishlist-button${product.saved ? ' is-saved' : ''}`} aria-label={product.saved ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.7a5.4 5.4 0 0 0-7.6 0L12 5.9l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6l1.2 1.2L12 21l7.6-7.5 1.2-1.2a5.4 5.4 0 0 0 0-7.6Z" /></svg>
          </button>
        </form>
      </div>
      <div className="market-product-content">
        <p className="market-product-category">{product.category}</p>
        <Link className="market-product-name" href={`/product/${product.id}`}>{product.name}</Link>
        <Link className="market-product-shop" href={product.shopHref}>{product.shop}</Link>
        {product.localTestShop && <span className="shop-verified shop-verified--test">Local test · not verified</span>}
        <div className="market-product-location"><span aria-hidden="true">⌖</span> {product.location}</div>
        <div className="market-product-meta">
          <strong>{formatMwk(product.price)}</strong>
          <span className={product.stock ? 'stock-available' : 'stock-unavailable'}>
            {product.stock ? 'In stock' : 'Out of stock'}
          </span>
        </div>
        <form action={addAction} className="add-cart-form">
          {product.variantId && <input type="hidden" name="variant" value={product.variantId} />}
          <button type="submit" disabled={!product.variantId}>
            {product.variantId ? 'Add to cart' : 'Unavailable'}
          </button>
        </form>
      </div>
    </article>
  );
}

export function ShowcaseProductCard({
  slug,
  name,
  category,
  samplePriceMwk,
  imageUrl,
}: {
  slug: string;
  name: string;
  category: string;
  samplePriceMwk: number;
  imageUrl: string;
}) {
  return (
    <article className="market-product-card showcase-product-card">
      <div className="market-product-image">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt={name} loading="lazy" />
        <span className="market-product-badge showcase-product-badge">Demo preview</span>
        <button type="button" className="wishlist-button showcase-wishlist" disabled aria-label="Wishlist unavailable for preview items">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.7a5.4 5.4 0 0 0-7.6 0L12 5.9l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6l1.2 1.2L12 21l7.6-7.5 1.2-1.2a5.4 5.4 0 0 0 0-7.6Z" /></svg>
        </button>
      </div>
      <div className="market-product-content">
        <p className="market-product-category">{category}</p>
        <h3 className="showcase-product-name">{name}</h3>
        <p className="showcase-product-note">Sample content · no seller attached</p>
        <div className="market-product-meta showcase-product-meta">
          <strong>{formatMwk(samplePriceMwk)}</strong>
          <span>Sample price</span>
        </div>
        <form action="/cart" method="get" className="showcase-preview-form">
          <input type="hidden" name="preview" value={slug} />
          <input type="hidden" name="previewQty" value="1" />
          <button type="submit" className="showcase-preview-button">Add sample to cart</button>
        </form>
      </div>
    </article>
  );
}

export function ShopCard({
  name,
  href,
  location,
  verified,
  localTest = false,
}: {
  name: string;
  href: string;
  location: string;
  verified: boolean;
  localTest?: boolean;
}) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return (
    <Link href={href} className="market-shop-card">
      <span className="shop-logo" aria-hidden="true">{initials || 'D'}</span>
      <span className="shop-card-copy">
        <strong>{name}</strong>
        <small><span aria-hidden="true">⌖</span> {location}</small>
      </span>
      {localTest
        ? <span className="shop-verified shop-verified--test">Local test · not verified</span>
        : verified && <span className="shop-verified"><span aria-hidden="true">✓</span> Approved</span>}
      <span className="shop-card-arrow" aria-hidden="true">↗</span>
    </Link>
  );
}

