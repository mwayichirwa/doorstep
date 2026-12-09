import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';

export default async function Cart() {
  const { sb, user } = await requireUser();
  const { data: items } = await sb
    .from('cart_items')
    .select('variant_id,quantity,product_variants(name,price_mwk,stock,products(name,price_mwk,vendors(shop_name)))')
    .eq('user_id', user!.id);

  async function setQty(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    const variantId = Number(form.get('variant'));
    const qty = parseInt(String(form.get('qty')), 10);
    if (!qty || qty < 1) await sb.from('cart_items').delete().eq('user_id', user!.id).eq('variant_id', variantId);
    else await sb.from('cart_items').update({ quantity: Math.min(qty, 100) }).eq('user_id', user!.id).eq('variant_id', variantId);
    revalidatePath('/cart');
  }

  type Row = NonNullable<typeof items>[number];
  const unwrap = <T,>(x: T | T[]): T => (Array.isArray(x) ? x[0] : x);
  const rows = (items ?? []).map((i: Row) => {
    const v = unwrap(i.product_variants as any);
    const p = unwrap(v.products);
    const price: number = v.price_mwk ?? p.price_mwk;
    return { id: i.variant_id, qty: i.quantity, name: p.name, variant: v.name, shop: unwrap(p.vendors).shop_name as string, price, stock: v.stock as number };
  });
  const subtotal = rows.reduce((s, r) => s + r.price * r.qty, 0);

  return (
    <>
      <h1>Your cart</h1>
      {rows.length === 0 ? (
        <p>Your cart is empty. <Link href="/">Browse products</Link></p>
      ) : (
        <>
          <table>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.name} <span className="muted">({r.variant}) · {r.shop}</span>{r.qty > r.stock && <div className="error">Only {r.stock} in stock</div>}</td>
                  <td className="price">{formatMwk(r.price * r.qty)}</td>
                  <td>
                    <form action={setQty} className="inline">
                      <input type="hidden" name="variant" value={r.id} />
                      <input name="qty" type="number" min="0" max="100" defaultValue={r.qty} inputMode="numeric" style={{ maxWidth: 80 }} />
                      <button className="secondary">Update</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="price">Products: {formatMwk(subtotal)}</p>
          <p className="muted">Delivery fee is shown at checkout once you choose an address.</p>
          <Link className="btn" href="/checkout">Checkout</Link>
        </>
      )}
    </>
  );
}
