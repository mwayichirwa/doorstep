import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';

function internalDestination(value: string) {
  try {
    const url = new URL(value, 'https://doorstep.invalid');
    return url.origin === 'https://doorstep.invalid' ? `${url.pathname}${url.search}${url.hash}` : '/';
  } catch {
    return '/';
  }
}

// Email + password for Stage 1. Phone/OTP login needs an SMS provider (see README: outstanding configuration).
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; notice?: string }> }) {
  const { next = '/', error, notice } = await searchParams;

  async function signIn(form: FormData) {
    'use server';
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
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    const fullName = String(form.get('full_name') ?? '').trim();
    const phone = String(form.get('phone') ?? '').trim();
    if (password.length < 8) redirect(`/login?error=${encodeURIComponent('Password must be at least 8 characters')}`);
    if (!fullName || fullName.length > 120 || phone.length > 32) {
      redirect(`/login?error=${encodeURIComponent('Enter a valid name and phone number')}`);
    }
    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, phone } },
    });
    if (error || !data.user) redirect(`/login?error=${encodeURIComponent(error?.message ?? 'Sign-up failed')}`);
    if (data.session) redirect(internalDestination(next));
    redirect(`/login?notice=${encodeURIComponent('Account created. Check your email to confirm your address, then sign in.')}`);
  }

  return (
    <>
      <h1>Sign in</h1>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      <form action={signIn} className="card" style={{ display: 'grid', gap: 8 }}>
        <input name="email" type="email" placeholder="Email" required autoComplete="email" />
        <input name="password" type="password" placeholder="Password" required autoComplete="current-password" />
        <button>Sign in</button>
      </form>
      <h2>New to DOORSTEP?</h2>
      <form action={signUp} className="card" style={{ display: 'grid', gap: 8 }}>
        <input name="full_name" placeholder="Full name" required />
        <input name="phone" placeholder="Phone (e.g. +265 99 123 4567)" inputMode="tel" />
        <input name="email" type="email" placeholder="Email" required autoComplete="email" />
        <input name="password" type="password" placeholder="Password (8+ characters)" required autoComplete="new-password" />
        <button>Create account</button>
      </form>
    </>
  );
}
