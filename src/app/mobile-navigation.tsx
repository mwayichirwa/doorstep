'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const items = [
  { href: '/', label: 'HOME' },
  { href: '/cart', label: 'CART' },
  { href: '/account', label: 'PROFILE' },
];

export default function MobileNavigation({
  cartCount,
  userInitials,
}: {
  cartCount: number;
  userInitials: string;
}) {
  const pathname = usePathname();
  const [selected, setSelected] = useState('HOME');
  useEffect(() => {
    if (pathname === '/') setSelected('HOME');
    else if (pathname.startsWith('/cart') || pathname.startsWith('/checkout')) setSelected('CART');
    else setSelected('PROFILE');
  }, [pathname]);
  return (
    <nav className="mobile-navigation" aria-label="Mobile navigation">
      {items.map((item) => {
        const href = item.href;
        const active = selected === item.label;
        return (
          <Link key={item.label} href={href} aria-label={item.label === 'PROFILE' ? 'Profile' : item.label === 'CART' ? 'Cart' : 'Home'} onClick={() => setSelected(item.label)} className={active ? 'is-active' : ''} aria-current={active ? 'page' : undefined}>
            <span className="mobile-nav-icon" aria-hidden="true">
              {item.label === 'CART' ? (
                <svg className="mobile-cart-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 4h2l2.2 11.1a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L22 8H6" />
                  <path d="M8 8h13l-2.2 7H9.4L8 8Z" />
                  <circle cx="10" cy="20" r="1" />
                  <circle cx="18" cy="20" r="1" />
                </svg>
              ) : item.label === 'PROFILE' ? (
                userInitials || (
                  <svg className="mobile-profile-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="3.5" />
                    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
                  </svg>
                )
              ) : (
                <svg className="mobile-home-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m3 10 9-7 9 7" />
                  <path d="M5 9v12h14V9M9 21v-7h6v7" />
                </svg>
              )}
              {item.label === 'CART' && cartCount > 0 && <span className="mobile-nav-badge">{cartCount > 99 ? '99+' : cartCount}</span>}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
