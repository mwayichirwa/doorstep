import { notFound, redirect } from 'next/navigation';
import { requireUser, supabaseServer } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string; error?: string }> }) {
  const { id } = await params;
  const { added, error } = await searchParams;
  const sb = await supabaseServer();
  const { data: p } = await sb
    .from('products')
    .select('id,name,description,price_mwk,image_urls,vendors(id,shop_name,slug,is_local_test),product_variants(id,name,price_mwk,stock)')
    .eq('id', Number(id))
    .maybeSingle();
  if (!p) notFound();
  const vendor = Array.isArray(p.vendors) ? p.vendors[0] : p.vendors;

  async function addToCart(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect(`/login?next=/product/${id}`);
    const variantId = Number(form.get('variant'));
    const quantity = Math.min(Math.max(parseInt(String(form.get('qty')), 10) || 1, 1), 100);
    // Upsert, adding to any quantity already in the cart. Price is never sent from the client.
    const { data: existing } = await sb.from('cart_items').select('quantity').eq('user_id', user.id).eq('variant_id', variantId).maybeSingle();
    const { error } = await sb.from('cart_items').upsert({ user_id: user.id, variant_id: variantId, quantity: Math.min((existing?.quantity ?? 0) + quantity, 100) });
    redirect(error ? `/product/${id}?error=1` : `/product/${id}?added=1`);
  }

  const shareUrl = `${process.env.NEXT_PUBLIC_SITE_URL ?? ''}/product/${p.id}`;
  const waText = encodeURIComponent(`${p.name} on DOORSTEP: ${shareUrl}`);

  return (
    <>
      <h1>{p.name}</h1>
      {added && <p className="notice">Added to your cart.</p>}
      {error && <p className="error">Could not add to cart. Please try again.</p>}
      {p.image_urls?.[0] && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.image_urls[0]} alt={p.name} style={{ width: '100%', maxHeight: 320, objectFit: 'cover', borderRadius: 10 }} />
      )}
      <p className="price">{formatMwk(p.price_mwk)}</p>
      <p>{p.description}</p>
      <p className="muted">
        Sold by {vendor?.shop_name}
        {vendor?.is_local_test && <strong className="shop-verified shop-verified--test"> · local test, not verified</strong>}
      </p>
      <form action={addToCart} className="inline">
        <select name="variant" required>
          {p.product_variants?.map((v) => (
            <option key={v.id} value={v.id} disabled={v.stock < 1}>
              {v.name} · {formatMwk(v.price_mwk ?? p.price_mwk)} {v.stock < 1 ? '(out of stock)' : ''}
            </option>
          ))}
        </select>
        <input name="qty" type="number" min="1" max="100" defaultValue="1" inputMode="numeric" />
        <button>Add to cart</button>
      </form>
      <p><a href={`https://wa.me/?text=${waText}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a></p>
    </>
  );
}
