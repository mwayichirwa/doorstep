import { NextResponse, type NextRequest } from 'next/server';
import { supabaseServer } from '@/lib/supabase/server';
import { cookies } from 'next/headers';
import { DEVELOPMENT_LOGIN_COOKIE } from '@/lib/supabase/local-test';

export async function POST(req: NextRequest) {
  const sb = await supabaseServer();
  await sb.auth.signOut();
  const store = await cookies();
  store.delete(DEVELOPMENT_LOGIN_COOKIE);
  return NextResponse.redirect(new URL('/', req.url), { status: 303 });
}
