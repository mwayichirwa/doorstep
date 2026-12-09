'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';

function safeReturnPath(path: string) {
  return path === '/' || path === '/wishlist' || /^\/shop\/[a-z0-9-]+$/.test(path) ? path : '/';
}

export async function addProductToCart(formData: FormData, returnTo = '/') {
  const { sb, user } = await requireUser();
  const returnPath = safeReturnPath(returnTo);
  if (!user) redirect(`/login?next=${encodeURIComponent(returnPath)}`);

  const variantId = Number(formData.get('variant'));
  if (!Number.isSafeInteger(variantId) || variantId < 1) {
    redirect(`${returnPath}?cart_error=unavailable`);
  }
  const { data: variant, error: variantError } = await sb
    .from('product_variants')
    .select('id,stock,products(status,vendors(status))')
    .eq('id', variantId)
    .maybeSingle();
  const product = Array.isArray(variant?.products) ? variant.products[0] : variant?.products;
  const vendor = Array.isArray(product?.vendors) ? product.vendors[0] : product?.vendors;
  if (variantError || !variant || variant.stock < 1 || product?.status !== 'active' || vendor?.status !== 'approved') {
    redirect(`${returnPath}?cart_error=unavailable`);
  }

  const { data: existing, error: cartError } = await sb.from('cart_items')
    .select('quantity')
    .eq('user_id', user.id)
    .eq('variant_id', variantId)
    .maybeSingle();
  if (cartError || (existing?.quantity ?? 0) >= Math.min(variant.stock, 100)) {
    redirect(`${returnPath}?cart_error=unavailable`);
  }
  const { error } = await sb.from('cart_items').upsert({
    user_id: user.id,
    variant_id: variantId,
    quantity: (existing?.quantity ?? 0) + 1,
  });
  if (error) redirect(`${returnPath}?cart_error=unavailable`);

  revalidatePath('/');
  revalidatePath('/cart');
  redirect(`${returnPath}?cart=added`);
}

export async function toggleWishlist(formData: FormData, returnTo = '/') {
  const { sb, user } = await requireUser();
  const returnPath = safeReturnPath(returnTo);
  const productId = Number(formData.get('product'));
  const saved = formData.get('saved') === 'true';
  if (!user) redirect(`/login?next=${encodeURIComponent(returnPath)}`);
  if (!Number.isSafeInteger(productId) || productId < 1) {
    redirect(`${returnPath}?wishlist_error=invalid`);
  }

  const result = saved
    ? await sb.from('wishlist_items').delete().eq('user_id', user.id).eq('product_id', productId)
    : await sb.from('wishlist_items').insert({ user_id: user.id, product_id: productId });
  if (result.error && result.error.code !== '23505') redirect(`${returnPath}?wishlist_error=unavailable`);
  revalidatePath('/');
  revalidatePath(returnPath);
}
