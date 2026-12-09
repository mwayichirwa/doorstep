import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import {
  createLocalTestAdminClient,
  isLocalTestSignupEnabled,
  localTestSignupUnavailableReason,
  isDevelopmentLoginBypassEnabled,
  DEVELOPMENT_LOGIN_COOKIE,
} from '@/lib/supabase/local-test';
import { cookies } from 'next/headers';

function internalDestination(value: string) {
  try {
    const url = new URL(value, 'https://doorstep.invalid');
    return url.origin === 'https://doorstep.invalid' ? `${url.pathname}${url.search}${url.hash}` : '/';
  } catch {
    return '/';
  }
}

async function cleanupLocalTestAccount(
  admin: NonNullable<ReturnType<typeof createLocalTestAdminClient>>,
  userId: string,
  vendorId?: number,
) {
  const cleanupErrors: string[] = [];
  if (vendorId !== undefined) {
    const { error } = await admin.from('vendors').delete().eq('id', vendorId);
    if (error) cleanupErrors.push(error.message);
  }
  const { error: riderError } = await admin.from('rider_profiles').delete().eq('user_id', userId);
  if (riderError) cleanupErrors.push(riderError.message);
  const { error: rolesError } = await admin.from('user_roles').delete().eq('user_id', userId);
  if (rolesError) cleanupErrors.push(rolesError.message);
  const { error: deleteUserError } = await admin.auth.admin.deleteUser(userId);
  if (deleteUserError) cleanupErrors.push(deleteUserError.message);
  return cleanupErrors;
}

// Email + password for Stage 1. Phone/OTP login needs an SMS provider (see README: outstanding configuration).
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; notice?: string }> }) {
  const { next = '/', error, notice } = await searchParams;
  const localTestMode = isLocalTestSignupEnabled();
  const localTestUnavailable = localTestSignupUnavailableReason();
  const { data: localLocations, error: localLocationsError } = localTestMode
    ? await (await supabaseServer()).from('locations')
      .select('id,name,kind')
      .in('kind', ['district', 'city', 'trading_centre', 'campus', 'neighbourhood'])
      .order('name')
    : { data: [], error: null };

  async function signIn(form: FormData) {
    'use server';
    const email = String(form.get('email') ?? '').trim();
    if (isDevelopmentLoginBypassEnabled()) {
      const store = await cookies();
      store.set(DEVELOPMENT_LOGIN_COOKIE, email || 'test@doorstep.local', {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        path: '/',
      });
      redirect(internalDestination(next));
    }
    const sb = await supabaseServer();
    const { error } = await sb.auth.signInWithPassword({
      email: String(form.get('email')),
      password: String(form.get('password')),
    });
    if (error) redirect(`/login?error=${encodeURIComponent('Wrong email or password')}&next=${encodeURIComponent(next)}`);
    redirect(internalDestination(next));
  }

  async function signUp(form: FormData) {
    'use server';
    const sb = await supabaseServer();
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password'));
    const fullName = String(form.get('full_name') ?? '').trim() || 'DOORSTEP buyer';
    const phone = String(form.get('phone') ?? '').trim();

    if (isLocalTestSignupEnabled()) {
      const admin = createLocalTestAdminClient();
      if (!admin) redirect('/login?error=Local%20test%20accounts%20are%20not%20configured');
      const submittedLocationId = Number(form.get('test_location'));
      const submittedLocationIsValid = Number.isSafeInteger(submittedLocationId) && submittedLocationId > 0;
      const fallbackLocation = (localLocations ?? [])[0];
      let location: { id: number } | null = fallbackLocation ? { id: fallbackLocation.id } : null;
      if (submittedLocationIsValid) {
        const { data: submittedLocation } = await admin.from('locations')
          .select('id')
          .eq('id', submittedLocationId)
          .in('kind', ['district', 'city', 'trading_centre', 'campus', 'neighbourhood'])
          .maybeSingle();
        location = submittedLocation ?? location;
      }

      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, phone: phone || null },
        app_metadata: {
          doorstep_local_test_mode: true,
          doorstep_test_capabilities: location ? ['buyer', 'vendor', 'rider'] : ['buyer'],
        },
      });
      if (createError || !created.user) {
        redirect(`/login?error=${encodeURIComponent(createError?.message ?? 'Local test account creation failed')}`);
      }

      const userId = created.user.id;
      if (location) {
        const slug = `local-test-${userId.replace(/-/g, '').slice(0, 16)}`;
        const { data: vendor, error: vendorError } = await admin.from('vendors').insert({
          owner_id: userId,
          shop_name: `LOCAL TEST - ${fullName}'s shop`,
          slug,
          description: 'LOCAL TEST ONLY: seller approval is simulated. This is not a real verified seller.',
          location_id: location.id,
          status: 'approved',
          is_featured: false,
          is_local_test: true,
        }).select('id').single();
        if (vendorError || !vendor) {
          const cleanupErrors = await cleanupLocalTestAccount(admin, userId);
          const detail = cleanupErrors.length ? ` Cleanup also failed: ${cleanupErrors.join('; ')}` : '';
          redirect(`/login?error=${encodeURIComponent(`${vendorError?.message ?? 'Local test shop setup failed'}.${detail}`)}`);
        }

        const { error: riderError } = await admin.from('rider_profiles').insert({
          user_id: userId,
          operating_location_id: location.id,
          id_document_path: 'local-test-only/no-document',
          vehicle_details: 'LOCAL TEST ONLY - no real vehicle',
          status: 'approved',
          availability: 'offline',
          is_local_test: true,
        });
        if (riderError) {
          const cleanupErrors = await cleanupLocalTestAccount(admin, userId, vendor.id);
          const detail = cleanupErrors.length ? ` Cleanup also failed: ${cleanupErrors.join('; ')}` : '';
          redirect(`/login?error=${encodeURIComponent(`${riderError.message}.${detail}`)}`);
        }

        const { error: roleError } = await admin.from('user_roles').upsert([
          { user_id: userId, role: 'vendor' },
          { user_id: userId, role: 'rider' },
        ], { onConflict: 'user_id,role' });
        if (roleError) {
          const cleanupErrors = await cleanupLocalTestAccount(admin, userId, vendor.id);
          const detail = cleanupErrors.length ? ` Cleanup also failed: ${cleanupErrors.join('; ')}` : '';
          redirect(`/login?error=${encodeURIComponent(`${roleError.message}.${detail}`)}`);
        }
      }

      const { data: signedIn, error: signInError } = await sb.auth.signInWithPassword({ email, password });
      if (signInError || !signedIn.session) {
        redirect(`/login?notice=${encodeURIComponent('Local test account created. Sign in with the email and password you chose.')}&next=${encodeURIComponent(next)}`);
      }
      redirect(internalDestination(next));
    }

    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, phone } },
    });
    if (error || !data.user) redirect(`/login?error=${encodeURIComponent(error?.message ?? 'Sign-up failed')}`);
    if (data.session) redirect(internalDestination(next));
    const { data: signedIn } = await sb.auth.signInWithPassword({ email, password });
    if (signedIn.session) redirect(internalDestination(next));
    redirect(`/login?notice=${encodeURIComponent('Account created. Sign in to continue.')}`);
  }

  return (
    <>
      <h1>Sign in</h1>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {localTestMode && (
        <p className="notice" role="status">
          LOCAL TEST MODE: new accounts receive buyer, seller and delivery-partner test profiles with simulated approval. This mode is restricted to local Supabase and is not real verification.
        </p>
      )}
      {localTestUnavailable && (
        <p className="error" role="alert">
          {localTestUnavailable} Normal buyer signup remains available with standard Supabase Auth.
        </p>
      )}
      {localTestMode && localLocationsError && (
        <p className="error" role="alert">Test locations could not be loaded. Apply the local migrations and seed data before creating a test account.</p>
      )}
      <form action={signIn} className="card" noValidate style={{ display: 'grid', gap: 8 }}>
        <input name="email" placeholder="Email" autoComplete="email" />
        {isDevelopmentLoginBypassEnabled() && (
          <p className="notice" role="status">Development login: password verification is disabled.</p>
        )}
        <button>{isDevelopmentLoginBypassEnabled() ? 'Continue as test account' : 'Sign in'}</button>
      </form>
      <h2>New to DOORSTEP?</h2>
      <form action={signUp} className="card" noValidate style={{ display: 'grid', gap: 8 }}>
        <input name="full_name" placeholder="Full name (optional)" />
        <input name="phone" placeholder="Phone (e.g. +265 99 123 4567)" inputMode="tel" />
        {localTestMode && (
          <label>
            Test operating location
            <select name="test_location" defaultValue="" disabled={Boolean(localLocationsError)}>
              <option value="">Use first available location</option>
              {(localLocations ?? []).map((location) => (
                <option key={location.id} value={location.id}>{location.name} · {location.kind.replaceAll('_', ' ')}</option>
              ))}
            </select>
          </label>
        )}
        <input name="email" placeholder="Email" autoComplete="email" />
        <input
          name="password"
          type="password"
          placeholder="Password"
          autoComplete="new-password"
        />
        <button>Create account</button>
      </form>
    </>
  );
}
