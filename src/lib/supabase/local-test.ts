import 'server-only';
import { createClient, type User } from '@supabase/supabase-js';

function isLoopbackSupabaseUrl(value: string | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:'
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function localTestSignupUnavailableReason() {
  if (process.env.DOORSTEP_LOCAL_TEST_ACCOUNTS !== 'true') return null;
  if (process.env.NODE_ENV !== 'development') return 'Local test accounts are disabled outside development.';
  if (!isLoopbackSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    return 'Local test accounts require a local Supabase URL. No approval or email-confirmation bypass was applied.';
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return 'Local test accounts require the local Supabase service-role key in the server environment.';
  }
  return null;
}

export function isLocalTestSignupEnabled() {
  return process.env.DOORSTEP_LOCAL_TEST_ACCOUNTS === 'true'
    && process.env.NODE_ENV === 'development'
    && isLoopbackSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)
    && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function createLocalTestAdminClient() {
  if (!isLocalTestSignupEnabled()) return null;
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

export function isLocalTestAccount(user: User | null) {
  return isLocalTestSignupEnabled() && user?.app_metadata?.doorstep_local_test_mode === true;
}

export const DEVELOPMENT_LOGIN_COOKIE = 'doorstep-development-login';

export function isDevelopmentLoginBypassEnabled() {
  return process.env.NODE_ENV === 'development';
}
