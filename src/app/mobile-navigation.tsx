'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const items = [
  { href: '/', label: 'HOME', icon: '⌂' },
  { href: '/cart', label: 'CART', icon: '▢' },
  { href: '/account', label: 'ACCOUNT', icon: '◉' },
];

export default function MobileNavigation({
  cartCount,
}: {
  cartCount: number;
}) {
  const pathname = usePathname();
  const [selected, setSelected] = useState('HOME');
  useEffect(() => {
    if (pathname === '/') setSelected('HOME');
    else if (pathname.startsWith('/cart') || pathname.startsWith('/checkout')) setSelected('CART');
    else setSelected('ACCOUNT');
  }, [pathname]);
  return (
    <nav className="mobile-navigation" aria-label="Mobile navigation">
      {items.map((item) => {
        const href = item.href;
        const active = selected === item.label;
        return (
          <Link key={item.label} href={href} onClick={() => setSelected(item.label)} className={active ? 'is-active' : ''} aria-current={active ? 'page' : undefined}>
            <span className="mobile-nav-icon" aria-hidden="true">
              {item.icon}
              {item.label === 'CART' && cartCount > 0 && <span className="mobile-nav-badge">{cartCount > 99 ? '99+' : cartCount}</span>}
            </span>
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
