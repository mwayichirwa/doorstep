'use client';

import { usePathname, useSearchParams } from 'next/navigation';

type LocationStatus = 'active' | 'inactive' | 'unset' | 'error';

export default function HeaderSearch({
  locationName,
  locationStatus,
}: {
  locationName: string | null;
  locationStatus: LocationStatus;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const isAccountArea = [
    '/account',
    '/admin',
    '/cart',
    '/checkout',
    '/orders',
    '/rider',
    '/vendor',
    '/wishlist',
  ].some((route) => pathname === route || pathname.startsWith(`${route}/`));

  if (isAccountArea) {
    return null;
  }

  return (
    <form className="header-search" action="/" method="get">
      <div className="header-zone" aria-label="Saved delivery location">
        <span>Deliver to</span>
        <strong className="header-zone-value">
          {locationName ?? (locationStatus === 'error' ? 'Unavailable' : 'Not set')}
        </strong>
        <small>
          {locationStatus === 'active' ? 'Active delivery zone' : ''}
          {locationStatus === 'inactive' ? 'No active delivery zone' : ''}
          {locationStatus === 'unset' ? 'Set only in Account' : ''}
          {locationStatus === 'error' ? 'Account location unavailable' : ''}
        </small>
      </div>
      <label className="header-search-input">
        <span className="visually-hidden">Search products, brands and shops</span>
        <span aria-hidden="true">⌕</span>
        <input name="q" placeholder="Products, brands, shops" defaultValue={searchParams.get('q') ?? ''} />
      </label>
      <button type="submit" aria-label="Search">Search</button>
    </form>
  );
}
