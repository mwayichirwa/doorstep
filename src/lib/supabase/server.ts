import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/** Server-side Supabase client bound to the signed-in user's session. RLS applies to every query. */
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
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
  return { sb, user: data.user };
}

export async function hasRole(role: 'buyer' | 'vendor' | 'rider' | 'admin') {
  const { sb, user } = await requireUser();
  if (!user) return false;
  const { data } = await sb.from('user_roles').select('role').eq('user_id', user.id).eq('role', role).maybeSingle();
  return !!data;
}
