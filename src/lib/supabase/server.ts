import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { User } from '@supabase/supabase-js';
import { DEVELOPMENT_LOGIN_COOKIE, isDevelopmentLoginBypassEnabled } from './local-test';

/** Server-side Supabase client bound to the signed-in user's session. RLS applies to every query. */
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* called from a Server Component; middleware refreshes the session instead */
        }
      },
    },
  });
}

export async function requireUser() {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (data.user) return { sb, user: data.user };

  if (isDevelopmentLoginBypassEnabled()) {
    const store = await cookies();
    const bypassEmail = store.get(DEVELOPMENT_LOGIN_COOKIE)?.value;
    if (bypassEmail) {
      const bypassUser = {
        id: '00000000-0000-4000-8000-000000000001',
        aud: 'authenticated',
        role: 'authenticated',
        email: bypassEmail,
        app_metadata: {},
        user_metadata: { full_name: 'DOORSTEP Test Buyer' },
        identities: [],
        created_at: new Date(0).toISOString(),
      } as User;
      return { sb, user: bypassUser };
    }
  }

  return { sb, user: null };
}

export async function hasRole(role: 'buyer' | 'vendor' | 'rider' | 'admin') {
  const { sb, user } = await requireUser();
  if (!user) return false;
  const { data } = await sb.from('user_roles').select('role').eq('user_id', user.id).eq('role', role).maybeSingle();
  return !!data;
}
