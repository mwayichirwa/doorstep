import './globals.css';
import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/supabase/server';
import PwaRegister from './pwa-register';

export const metadata: Metadata = {
  title: 'DOORSTEP',
  description: 'Shop from verified vendors across Malawi and get delivery through DOORSTEP.',
  manifest: '/manifest.webmanifest',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#14803c' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { sb, user } = await requireUser();
  let roles: string[] = [];
  if (user) {
    const { data } = await sb.from('user_roles').select('role').eq('user_id', user.id);
    roles = (data ?? []).map((r) => r.role);
  }
  return (
    <html lang="en">
      <body>
        <div className="announcement-bar">
          <div className="announcement-inner"><span>Made for Malawi, delivered with care</span><span className="announcement-detail">Discover local shops from every corner of the country</span></div>
        </div>
        <header className="site-header">
          <div className="header-inner">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden="true">D</span>
              <span className="brand-wordmark">DOORSTEP<small>THE MALAWI MARKETPLACE</small></span>
            </Link>
            <nav className="primary-nav" aria-label="Main navigation">
              <Link href="/" className="nav-link">Discover</Link>
              {user && <Link href="/vendor/shop" className="nav-link">{roles.includes('vendor') ? 'My shop' : 'Sell with us'}</Link>}
              {roles.includes('vendor') && <Link href="/vendor/orders" className="nav-link">Shop orders</Link>}
              {user && <Link href="/rider" className="nav-link">{roles.includes('rider') ? 'Rider dashboard' : 'Deliver with us'}</Link>}
              {roles.includes('admin') && <Link href="/admin/vendors" className="nav-link">Admin vendors</Link>}
              {roles.includes('admin') && <Link href="/admin/operations" className="nav-link">Operations</Link>}
            </nav>
            <div className="header-actions">
              {user && <Link href="/orders" className="orders-link">My orders</Link>}
              <Link href="/cart" className="cart-link"><span aria-hidden="true">🛒</span><span>Cart</span></Link>
              <span className="account-action">
            {user ? (
                  <form action="/auth/signout" method="post"><button className="sign-out-button">Sign out</button></form>
            ) : (
                  <Link href="/login" className="sign-in-button">Sign in</Link>
            )}
              </span>
            </div>
          </div>
        </header>
        <main className="page-main">{children}</main>
        <footer className="site-footer">
          <div className="footer-inner">
            <Link href="/" className="footer-brand"><span className="brand-mark" aria-hidden="true">D</span><span>DOORSTEP</span></Link>
            <p>Good things, closer to home. A marketplace made for Malawi.</p>
            <span className="footer-country">Proudly connecting Malawi <span aria-hidden="true">🇲🇼</span></span>
          </div>
        </footer>
        <PwaRegister />
      </body>
    </html>
  );
}
