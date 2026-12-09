import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { isLocalTestAccount } from '@/lib/supabase/local-test';

type AccountSearchParams = {
  profile_saved?: string;
  email_confirmation_sent?: string;
  password_updated?: string;
  avatar_updated?: string;
  error?: string;
};

export default async function AccountPage({ searchParams }: { searchParams: Promise<AccountSearchParams> }) {
  const params = await searchParams;
  const { sb, user } = await requireUser();
  if (!user) {
    return (
      <section className="market-empty">
        <h1>Your account</h1>
        <p>Sign in to view your account, orders and saved products.</p>
        <Link className="market-hero-cta" href="/login?next=%2Faccount">Sign in</Link>
      </section>
    );
  }

  if (user.id === '00000000-0000-4000-8000-000000000001') {
    return (
      <div className="account-page">
        <header className="account-hero">
          <div className="account-identity">
            <span className="account-avatar" aria-hidden="true">D</span>
            <div>
              <p>Good to see you</p>
              <h1>DOORSTEP Test Buyer</h1>
              <span>{user.email}</span>
            </div>
          </div>
          <Link className="account-notification-button" href="/account#notifications" aria-label="View notifications">
            <span aria-hidden="true">◉</span>
          </Link>
          <div className="account-metrics">
            <Link href="/orders"><span>Total orders</span><strong>0</strong><small>View order history</small></Link>
            <Link href="/wishlist"><span>Saved products</span><strong>0</strong><small>Open wishlist</small></Link>
            <Link href="/account/locations"><span>Saved locations</span><strong>0</strong><small>Manage addresses</small></Link>
          </div>
        </header>
        <section className="account-dashboard-actions" aria-labelledby="preview-actions-heading">
          <div className="account-section-heading"><h2 id="preview-actions-heading">Quick actions</h2><span>Development preview</span></div>
          <div className="account-action-grid">
            <Link href="/orders"><span aria-hidden="true">▤</span><strong>My Orders</strong></Link>
            <Link href="/wishlist"><span aria-hidden="true">♡</span><strong>Wishlist</strong></Link>
            <Link href="/account/locations"><span aria-hidden="true">⌖</span><strong>Locations</strong></Link>
            <Link href="/"><span aria-hidden="true">⌂</span><strong>Shop Home</strong></Link>
            <Link href="/vendor/shop"><span aria-hidden="true">▣</span><strong>Become a seller</strong></Link>
            <Link href="/about#help-centre"><span aria-hidden="true">?</span><strong>Help & Support</strong></Link>
          </div>
        </section>
        <section className="account-section" aria-labelledby="preview-shopping-heading">
          <div className="account-section-heading"><h2 id="preview-shopping-heading">My Shopping</h2><span>Buyer tools</span></div>
          <nav className="account-links" aria-label="Shopping account links">
            <Link href="/orders"><span aria-hidden="true">▤</span><span><strong>My Orders</strong><small>Order history and delivery tracking</small></span><b aria-hidden="true">→</b></Link>
            <Link href="/wishlist"><span aria-hidden="true">♡</span><span><strong>Wishlist</strong><small>Products saved for later</small></span><b aria-hidden="true">→</b></Link>
            <Link href="/account/locations"><span aria-hidden="true">⌖</span><span><strong>My Locations</strong><small>Add a saved delivery address</small></span><b aria-hidden="true">→</b></Link>
          </nav>
        </section>
        <form action="/auth/signout" method="post"><button className="account-signout">Sign out</button></form>
      </div>
    );
  }

  const [
    { data: profile, error: profileError },
    { data: roles, error: rolesError },
    { data: vendorAccounts, error: vendorError },
    { data: addresses, error: addressesError },
    { data: notifications, error: notificationsError },
    { count: orderCount, error: orderError },
    { count: wishlistCount, error: wishlistError },
  ] = await Promise.all([
    sb.from('profiles').select('full_name,phone,avatar_path').eq('id', user.id).maybeSingle(),
    sb.from('user_roles').select('role').eq('user_id', user.id),
    sb.from('vendors').select('id,status,is_local_test').eq('owner_id', user.id),
    sb.from('addresses').select('id,label,line,phone,is_default,locations(name)')
      .eq('user_id', user.id).eq('is_active', true).order('is_default', { ascending: false }).order('id'),
    sb.from('user_notifications').select('id,title,message,read_at,created_at').eq('recipient_id', user.id).order('created_at', { ascending: false }).limit(8),
    sb.from('orders').select('id', { count: 'exact', head: true }).eq('buyer_id', user.id),
    sb.from('wishlist_items').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
  ]);
  if (profileError || rolesError || vendorError || addressesError || notificationsError) {
    return <p className="storefront-alert storefront-alert--error" role="alert">Your account details could not be loaded. Please try again.</p>;
  }
  const roleNames = new Set((roles ?? []).map((role) => role.role));
  const approvedVendor = (vendorAccounts ?? []).find((vendor) => vendor.status === 'approved');
  const sellerApproved = roleNames.has('vendor') && Boolean(approvedVendor);
  const hasSellerApplication = Boolean(vendorAccounts?.length);
  const { data: avatarResult, error: avatarError } = profile?.avatar_path
    ? await sb.storage.from('profile-photos').createSignedUrl(profile.avatar_path, 3600)
    : { data: null, error: null };

  async function updateProfile(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    const fullName = String(form.get('full_name') ?? '').trim();
    const phone = String(form.get('phone') ?? '').trim();
    if (!fullName) redirect('/account?error=Please%20enter%20your%20name');
    const { error } = await sb.from('profiles')
      .update({ full_name: fullName, phone: phone || null })
      .eq('id', user!.id);
    if (error) redirect(`/account?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/account');
    redirect('/account?profile_saved=1');
  }

  async function changeEmail(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect('/login?next=%2Faccount');
    const email = String(form.get('email') ?? '').trim();
    if (!email || email.length > 254) redirect('/account?error=Enter%20a%20valid%20email%20address');
    const { error } = await sb.auth.updateUser({ email });
    if (error) redirect(`/account?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/account');
    redirect('/account?email_confirmation_sent=1');
  }

  async function changePassword(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect('/login?next=%2Faccount');
    const password = String(form.get('new_password') ?? '');
    const confirmation = String(form.get('confirm_password') ?? '');
    if (password.length < 8) redirect('/account?error=Password%20must%20be%20at%20least%208%20characters');
    if (password !== confirmation) redirect('/account?error=Passwords%20do%20not%20match');
    const { error } = await sb.auth.updateUser({ password });
    if (error) redirect(`/account?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/account');
    redirect('/account?password_updated=1');
  }

  async function updateAvatar(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect('/login?next=%2Faccount');
    const file = form.get('avatar');
    if (!(file instanceof File) || file.size < 1 || file.size > 2 * 1024 * 1024) {
      redirect('/account?error=Choose%20an%20image%20smaller%20than%202%20MB');
    }
    const extension = file.type === 'image/jpeg' ? 'jpg'
      : file.type === 'image/png' ? 'png'
        : file.type === 'image/webp' ? 'webp'
          : null;
    if (!extension) redirect('/account?error=Use%20a%20JPEG,%20PNG%20or%20WebP%20image');

    const bytes = new Uint8Array(await file.arrayBuffer());
    const isJpeg = extension === 'jpg' && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = extension === 'png' && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isWebp = extension === 'webp'
      && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
      && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
    if (!isJpeg && !isPng && !isWebp) redirect('/account?error=The%20selected%20file%20is%20not%20a%20valid%20image');

    const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await sb.storage.from('profile-photos').upload(path, bytes, {
      contentType: file.type,
      cacheControl: '3600',
      upsert: false,
    });
    if (uploadError) redirect(`/account?error=${encodeURIComponent(uploadError.message)}`);

    const oldPath = profile?.avatar_path;
    const { error: profileError } = await sb.from('profiles').update({ avatar_path: path }).eq('id', user.id);
    if (profileError) {
      const { error: cleanupError } = await sb.storage.from('profile-photos').remove([path]);
      const message = cleanupError
        ? `${profileError.message}; uploaded file cleanup failed: ${cleanupError.message}`
        : profileError.message;
      redirect(`/account?error=${encodeURIComponent(message)}`);
    }
    if (oldPath) {
      const { error: removeError } = await sb.storage.from('profile-photos').remove([oldPath]);
      if (removeError) redirect(`/account?error=${encodeURIComponent(`Photo updated, but the previous photo could not be removed: ${removeError.message}`)}`);
    }
    revalidatePath('/account');
    redirect('/account?avatar_updated=1');
  }

  async function markRead(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const notificationId = Number(form.get('id'));
    if (!Number.isSafeInteger(notificationId) || notificationId < 1) redirect('/account?error=Invalid%20notification');
    const { error } = await sb.rpc('mark_notification_read', { p_notification: notificationId });
    if (error) redirect(`/account?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/account');
    revalidatePath('/');
  }

  return (
    <div className="account-page">
      {params.error && <p className="storefront-alert storefront-alert--error" role="alert">{params.error}</p>}
      {params.profile_saved && <p className="storefront-alert" role="status">Your profile was updated.</p>}
      {params.email_confirmation_sent && <p className="storefront-alert" role="status">Check your new email address to confirm the change.</p>}
      {params.password_updated && <p className="storefront-alert" role="status">Your password was updated.</p>}
      {params.avatar_updated && <p className="storefront-alert" role="status">Your profile photo was updated.</p>}
      {avatarError && <p className="storefront-alert storefront-alert--error" role="alert">Your profile photo could not be loaded.</p>}
      <header className="account-hero">
        <div className="account-identity">
          {avatarResult?.signedUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="account-avatar account-avatar-image" src={avatarResult.signedUrl} alt="Your profile photo" />
          ) : (
            <span className="account-avatar" aria-hidden="true">{profile?.full_name?.trim().charAt(0).toUpperCase() || 'D'}</span>
          )}
          <div>
            <p>Good to see you</p>
            <h1>{profile?.full_name || 'Welcome back'}</h1>
            <span>{isLocalTestAccount(user) ? 'Local test account' : user.email}</span>
          </div>
        </div>
        <Link className="account-notification-button" href="/account#notifications" aria-label="View notifications">
          <span aria-hidden="true">◉</span>
          {notifications?.some((notification) => !notification.read_at) && <b aria-label="Unread notifications">!</b>}
        </Link>

        <div className="account-metrics">
          <Link href="/orders">
            <span>Total orders</span>
            <strong>{orderCount ?? 0}</strong>
            <small>View order history</small>
          </Link>
          <Link href="/wishlist">
            <span>Saved products</span>
            <strong>{wishlistCount ?? 0}</strong>
            <small>Open wishlist</small>
          </Link>
          <Link href="/account/locations">
            <span>Saved locations</span>
            <strong>{addresses?.length ?? 0}</strong>
            <small>Manage addresses</small>
          </Link>
        </div>
      </header>
      {isLocalTestAccount(user) && (
        <p className="notice" role="status">
          Local test account: buyer, seller, and delivery-partner capabilities are simulated in this local database. No real verification has taken place.
        </p>
      )}

      <section className="account-dashboard-actions" aria-labelledby="quick-actions-heading">
        <div className="account-section-heading"><h2 id="quick-actions-heading">Quick actions</h2><span>Everything you need, in one place</span></div>
        <div className="account-action-grid">
          {sellerApproved ? (
            <>
              <Link href="/vendor/shop"><span aria-hidden="true">▣</span><strong>My Shop</strong></Link>
              <Link href="/vendor/orders"><span aria-hidden="true">▤</span><strong>Sales & Orders</strong></Link>
            </>
          ) : (
            <>
              <Link href="/orders"><span aria-hidden="true">▤</span><strong>My Orders</strong></Link>
              <Link href="/wishlist"><span aria-hidden="true">♡</span><strong>Wishlist</strong></Link>
            </>
          )}
          <Link href="/account/locations"><span aria-hidden="true">⌖</span><strong>Locations</strong></Link>
          <Link href="/orders"><span aria-hidden="true">↗</span><strong>Track order</strong></Link>
          {!sellerApproved && <Link href="/vendor/shop"><span aria-hidden="true">▣</span><strong>Become a seller</strong></Link>}
          <Link href="/about#help-centre"><span aria-hidden="true">?</span><strong>Help & Support</strong></Link>
        </div>
      </section>

      <section className="account-section" aria-labelledby="personal-heading">
        <div className="account-section-heading"><h2 id="personal-heading">Personal Profile</h2><span>Contact and account settings</span></div>
        <form action={updateProfile} className="account-profile-form">
          <label>Full name<input name="full_name" autoComplete="name" defaultValue={profile?.full_name ?? ''} required /></label>
          <label>Email address<input value={user.email ?? ''} readOnly aria-describedby="account-email-note" /></label>
          <small id="account-email-note">To change your email, contact DOORSTEP support.</small>
          <label>Phone number (private)<input name="phone" type="tel" inputMode="tel" autoComplete="tel" aria-describedby="profile-phone-note" defaultValue={profile?.phone ?? ''} /></label>
          <small id="profile-phone-note">This number is private to your account. Sellers can add a separate public number in My Shop.</small>
          <button type="submit">Save profile</button>
        </form>
        <form action={updateAvatar} className="account-avatar-form">
          <label>Profile photo<input name="avatar" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
          <small>Private to your account. JPEG, PNG or WebP, up to 2 MB.</small>
          <button type="submit" className="secondary">Upload photo</button>
        </form>
      </section>

      <section className="account-section" aria-labelledby="security-heading">
        <div className="account-section-heading"><h2 id="security-heading">Account Security</h2><span>Update your email and password securely</span></div>
        <div className="account-security-grid">
          <form action={changeEmail} className="account-security-form">
            <label>Change email address<input name="email" type="email" autoComplete="email" defaultValue={user.email ?? ''} maxLength={254} required /></label>
            <small>A confirmation link will be sent to the new address.</small>
            <button type="submit">Update email</button>
          </form>
          <form action={changePassword} className="account-security-form">
            <label>New password<input name="new_password" type="password" autoComplete="new-password" minLength={8} required /></label>
            <label>Confirm new password<input name="confirm_password" type="password" autoComplete="new-password" minLength={8} required /></label>
            <small>Use at least 8 characters. Your password is handled by Supabase Auth.</small>
            <button type="submit">Update password</button>
          </form>
        </div>
      </section>

      <section className="account-section" aria-labelledby="shopping-heading">
        <div className="account-section-heading"><h2 id="shopping-heading">My Shopping</h2><span>Orders, addresses and saved products</span></div>
        <nav className="account-links" aria-label="Shopping account links">
          <Link href="/orders"><span aria-hidden="true">▤</span><span><strong>My Orders</strong><small>Order history, status and delivery tracking</small></span><b aria-hidden="true">→</b></Link>
          <Link href="/wishlist"><span aria-hidden="true">♡</span><span><strong>Wishlist</strong><small>Products you saved for later</small></span><b aria-hidden="true">→</b></Link>
          <Link href="/account/locations"><span aria-hidden="true">⌖</span><span><strong>My Locations</strong><small>{addresses?.length ? `${addresses.length} active saved address${addresses.length === 1 ? '' : 'es'}` : 'Add a default delivery location'}</small></span><b aria-hidden="true">→</b></Link>
          <div className="account-payment-methods"><strong>Payment methods</strong><span>Cash on delivery is available where supported.</span><small>Any enabled mobile money methods will be shown at checkout.</small></div>
        </nav>
        {addresses?.length ? (
          <ul className="account-address-list" aria-label="Saved addresses">
            {addresses.map((address: any) => {
              const location = Array.isArray(address.locations) ? address.locations[0] : address.locations;
              return <li key={address.id}><strong>{address.label || location?.name || 'Saved address'}{address.is_default ? ' · Default' : ''}</strong><span>{address.line}, {location?.name ?? 'Location unavailable'}</span><small>{address.phone}</small></li>;
            })}
          </ul>
        ) : null}
      </section>

      {sellerApproved && (
        <section className="account-section" aria-labelledby="business-heading">
          <div className="account-section-heading">
            <h2 id="business-heading">My Business</h2>
            <span>{approvedVendor?.is_local_test ? 'Local test tools · not a verified seller' : 'Seller tools for your approved shop'}</span>
          </div>
          <nav className="account-links" aria-label="Seller account links">
            <Link href="/vendor/shop"><span aria-hidden="true">▣</span><span><strong>My Shop & Products</strong><small>Manage listings, add products and update inventory</small></span><b aria-hidden="true">→</b></Link>
            <Link href="/vendor/orders"><span aria-hidden="true">▤</span><span><strong>Sales & Orders</strong><small>Fulfil orders and review seller order totals and payments</small></span><b aria-hidden="true">→</b></Link>
          </nav>
        </section>
      )}

      <section id="notifications" className="account-section" aria-labelledby="notifications-heading">
        <div className="account-section-heading"><h2 id="notifications-heading">Notifications</h2><span>Recent order and account updates</span></div>
        {notifications?.length ? (
          <div className="account-notifications">
            {notifications.map((notification) => (
              <article key={notification.id} className={notification.read_at ? 'account-notification is-read' : 'account-notification'}>
                <div><strong>{notification.title}</strong><p>{notification.message}</p><small>{new Date(notification.created_at).toLocaleDateString('en-GB')}</small></div>
                {!notification.read_at && (
                  <form action={markRead}>
                    <input type="hidden" name="id" value={notification.id} />
                    <button className="secondary">Mark as read</button>
                  </form>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="market-empty"><strong>You’re all caught up.</strong><span>New notifications will appear here.</span></div>
        )}
      </section>

      <section className="account-section" aria-labelledby="services-heading">
        <div className="account-section-heading"><h2 id="services-heading">Additional Services</h2><span>Help and other ways to work with us</span></div>
        <nav className="account-links" aria-label="Additional account links">
          <Link href="/about#help-centre"><span aria-hidden="true">?</span><span><strong>Help & Support</strong><small>Contact DOORSTEP for help with your account or order</small></span><b aria-hidden="true">→</b></Link>
          {!sellerApproved && <Link href="/vendor/shop"><span aria-hidden="true">▣</span><span><strong>{hasSellerApplication ? 'Seller Application' : 'Become a Seller'}</strong><small>{hasSellerApplication ? 'Check your application status and next steps' : 'Apply to sell on DOORSTEP'}</small></span><b aria-hidden="true">→</b></Link>}
          {!roleNames.has('rider') ? (
            <Link href="/rider"><span aria-hidden="true">⌖</span><span><strong>Become a Delivery Partner</strong><small>Learn about delivery partner opportunities</small></span><b aria-hidden="true">→</b></Link>
          ) : (
            <Link href="/rider"><span aria-hidden="true">⌖</span><span><strong>Delivery Partner Dashboard</strong><small>Manage your delivery assignments</small></span><b aria-hidden="true">→</b></Link>
          )}
          {roleNames.has('admin') && (
            <>
              <Link href="/admin/vendors"><span aria-hidden="true">⚙</span><span><strong>Vendor Administration</strong><small>Review seller applications and shop access</small></span><b aria-hidden="true">→</b></Link>
              <Link href="/admin/operations"><span aria-hidden="true">⚙</span><span><strong>Marketplace Operations</strong><small>Open delivery and payment operations</small></span><b aria-hidden="true">→</b></Link>
            </>
          )}
        </nav>
      </section>

      <form action="/auth/signout" method="post"><button className="account-signout">Sign out</button></form>
    </div>
  );
}
