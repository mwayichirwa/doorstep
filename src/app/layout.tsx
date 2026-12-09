import './globals.css';
import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/supabase/server';
import PwaRegister from './pwa-register';
import MobileNavigation from './mobile-navigation';
import HeaderSearch from './header-search';

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none">
        <path d="M21 11h7a13 13 0 0 1 0 26h-7" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
        <path d="M9 19h15M6 24h18M9 29h15" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        <path d="m18 18 7 6-7 6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function getNameInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'D';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : words[0][words[0].length - 1];
  return `${first}${last}`.toUpperCase();
}

export const metadata: Metadata = {
  title: 'DOORSTEP | Malawi’s Local Marketplace',
  description: 'Shop from verified vendors across Malawi and get delivery through DOORSTEP.',
  manifest: '/manifest.webmanifest',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#168a3b' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { sb, user } = await requireUser();
  const [{ data: defaultAddress, error: addressError }, { data: cartItems }, { count: unreadCount }, { data: profile }] = await Promise.all([
    user
      ? sb.from('addresses').select('location_id,locations(name)')
        .eq('user_id', user.id).eq('is_active', true).eq('is_default', true).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    user ? sb.from('cart_items').select('quantity').eq('user_id', user.id) : Promise.resolve({ data: [] }),
    user ? sb.from('user_notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', user.id).is('read_at', null) : Promise.resolve({ count: 0 }),
    user ? sb.from('profiles').select('full_name').eq('id', user.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const savedLocation = Array.isArray(defaultAddress?.locations) ? defaultAddress.locations[0] : defaultAddress?.locations;
  const { data: zoneId, error: zoneError } = user && defaultAddress && !addressError
    ? await sb.rpc('zone_for_location', { p_location: defaultAddress.location_id })
    : { data: null, error: null };
  const locationStatus = addressError || zoneError
    ? 'error'
    : !defaultAddress
      ? 'unset'
      : zoneId
        ? 'active'
        : 'inactive';
  const cartCount = (cartItems ?? []).reduce((total, item) => total + item.quantity, 0);
  const notificationsCount = unreadCount ?? 0;
  const displayName = profile?.full_name?.trim()
    || (typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim() : '')
    || user?.email?.split('@')[0]?.replace(/[._-]+/g, ' ')
    || '';
  const userInitials = user ? getNameInitials(displayName) : '';
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <div className="announcement-bar">
          <div className="announcement-inner"><span>Made for Malawi, delivered with care</span><span className="announcement-detail">Delivery is available in active delivery zones</span></div>
        </div>
        <header className="site-header">
          <div className="header-inner">
            <Link href="/" className="brand">
              <BrandMark />
              <span className="brand-wordmark">Doorstep<small>DELIVERY &amp; MARKETPLACE</small></span>
            </Link>
            <Suspense fallback={<div className="header-search header-search--loading" aria-hidden="true" />}>
              <HeaderSearch
                locationName={savedLocation?.name ?? null}
                locationStatus={locationStatus}
              />
            </Suspense>
            <div className="header-actions">
              <Link href={user ? '/account#notifications' : '/login?next=%2Faccount%23notifications'} className="header-icon-link notification-link" aria-label={notificationsCount ? `${notificationsCount} unread notifications` : 'Notifications'}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                  <path d="M10 21h4" />
                </svg>
                {notificationsCount > 0 && <span className="notification-count">{notificationsCount > 99 ? '99+' : notificationsCount}</span>}
              </Link>
              <Link href="/wishlist" className="header-icon-link wishlist-link" aria-label="Wishlist">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20.8 8.7c0 5.2-8.8 10.1-8.8 10.1S3.2 13.9 3.2 8.7A4.2 4.2 0 0 1 11 6.4l1 1 1-1a4.2 4.2 0 0 1 7.8 2.3Z" />
                </svg>
              </Link>
              <Link href="/cart" className="cart-link" aria-label={`Cart${cartCount > 0 ? `, ${cartCount} items` : ''}`}>
                <svg className="cart-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 4h2l2.2 11.1a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L22 8H6" />
                  <path d="M8 8h13l-2.2 7H9.4L8 8Z" />
                  <circle cx="10" cy="20" r="1" />
                  <circle cx="18" cy="20" r="1" />
                </svg>
                <span>Cart</span>{cartCount > 0 && <span className="cart-count">{cartCount > 99 ? '99+' : cartCount}</span>}
              </Link>
              <Link href="/account" className={`account-icon-link${user ? ' account-icon-link--initials' : ''}`} aria-label={user ? `Your profile, ${displayName}` : 'Sign in'}>
                {user ? userInitials : (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="3.5" />
                    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
                  </svg>
                )}
              </Link>
            </div>
          </div>
        </header>
        <main className="page-main">{children}</main>
        <footer className="site-footer">
          <div className="footer-inner footer-inner--market">
            <div className="footer-about">
              <Link href="/" className="footer-brand"><BrandMark /><span>Doorstep</span></Link>
              <p>Discover products from trusted local sellers across Malawi.</p>
            </div>
            <div className="footer-links">
              <div><strong>DOORSTEP</strong><Link href="/about#about-us">About Us</Link><Link href="/about#contact-us">Contact Us</Link><Link href="/about#help-centre">Help Centre</Link><Link href="/about#returns">Returns and Refunds</Link></div>
              <div><strong>Information</strong><Link href="/about#privacy-policy">Privacy Policy</Link><Link href="/about#terms">Terms and Conditions</Link><Link href={user ? '/vendor/shop' : '/login?next=%2Fvendor%2Fshop'}>Become a Seller</Link><Link href="/rider">Become a Delivery Partner</Link></div>
            </div>
            <span className="footer-country">Proudly connecting Malawi</span>
          </div>
        </footer>
        <MobileNavigation cartCount={cartCount} userInitials={userInitials} />
        <PwaRegister />
      </body>
    </html>
  );
}
