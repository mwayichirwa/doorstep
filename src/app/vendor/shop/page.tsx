import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';
import { normalizeMalawiContactPhone } from '@/lib/phone';

export default async function ShopPage({ searchParams }: { searchParams: Promise<{ error?: string; contact_saved?: string }> }) {
  const { error, contact_saved: contactSaved } = await searchParams;
  const { sb, user } = await requireUser();
  const { data: shop } = await sb.from('vendors').select('*').eq('owner_id', user!.id).maybeSingle();
  const [{ data: locations }, { data: categories }] = await Promise.all([
    sb.from('locations').select('id,name,kind')
      .in('kind', ['district', 'city', 'trading_centre', 'campus', 'neighbourhood']).order('name'),
    sb.from('categories').select('id,name').order('name'),
  ]);

  async function register(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    const name = String(form.get('shop_name')).trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Math.random().toString(36).slice(2, 6);
    const { data: v, error } = await sb.from('vendors').insert({
      owner_id: user!.id, shop_name: name, slug, description: String(form.get('description')),
      location_id: Number(form.get('location')), status: 'pending',
    }).select('id').single();
    if (error || !v) redirect('/vendor/shop?error=Could%20not%20register%20your%20shop');
    // Verification documents go to the private 'vendor-docs' bucket (see README); only the path is stored.
    const file = form.get('document') as File | null;
    if (file && file.size > 0) {
      const path = `${user!.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
      const up = await sb.storage.from('vendor-docs').upload(path, file, { contentType: file.type });
      if (!up.error) await sb.from('vendor_documents').insert({ vendor_id: v.id, doc_type: String(form.get('doc_type')), storage_path: path });
    }
    revalidatePath('/vendor/shop');
  }

  async function updateShopContact(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect('/login?next=%2Fvendor%2Fshop');
    const vendorId = Number(form.get('vendor'));
    const inputPhone = String(form.get('contact_phone') ?? '').trim();
    const contactPhone = normalizeMalawiContactPhone(inputPhone);
    if (!Number.isSafeInteger(vendorId) || vendorId < 1) redirect('/vendor/shop?error=Invalid%20shop');
    if (inputPhone && !contactPhone) {
      redirect('/vendor/shop?error=Enter%20a%20Malawi%20number%20like%20099%20123%204567%20or%20%2B265%2099%20123%204567');
    }
    const { data: updatedShop, error } = await sb.from('vendors')
      .update({ contact_phone: contactPhone })
      .eq('id', vendorId)
      .eq('owner_id', user.id)
      .select('id')
      .maybeSingle();
    if (error || !updatedShop) {
      redirect(`/vendor/shop?error=${encodeURIComponent(error?.message ?? 'Could not update shop contact number')}`);
    }
    revalidatePath('/vendor/shop');
    revalidatePath('/shop/[slug]', 'page');
    redirect('/vendor/shop?contact_saved=1');
  }

  async function addProduct(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const price = parseInt(String(form.get('price')), 10);
    const stock = parseInt(String(form.get('stock')), 10);
    if (!Number.isInteger(price) || price < 1 || !Number.isInteger(stock) || stock < 0) redirect('/vendor/shop?error=Enter%20a%20whole%20number%20price%20and%20stock');
    const imageUrl = String(form.get('image_url') ?? '').trim();
    const { data: p, error } = await sb.from('products').insert({
      vendor_id: Number(form.get('vendor')), category_id: Number(form.get('category')) || null,
      name: String(form.get('name')).trim(), description: String(form.get('description')),
      price_mwk: price, image_urls: imageUrl ? [imageUrl] : [], status: 'active',
    }).select('id').single();
    if (error || !p) redirect('/vendor/shop?error=Could%20not%20save%20product');
    await sb.from('product_variants').insert({ product_id: p.id, name: 'default', stock });
    revalidatePath('/vendor/shop');
  }

  const { data: products } = shop
    ? await sb.from('products').select('id,name,price_mwk,status,product_variants(stock)').eq('vendor_id', shop.id).order('id', { ascending: false })
    : { data: [] };

  if (!shop) {
    return (
      <>
        <h1>Open a shop on DOORSTEP</h1>
        {error && <p className="error">{error}</p>}
        <form action={register} className="card" style={{ display: 'grid', gap: 8 }}>
          <input name="shop_name" placeholder="Shop name" required />
          <textarea name="description" placeholder="What do you sell?" rows={3} />
          <select name="location" required>
            <option value="">Where is your shop?</option>
            {locations?.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.kind.replaceAll('_', ' ')}</option>)}
          </select>
          <select name="doc_type"><option>National ID</option><option>Business registration</option><option>Trading licence</option></select>
          <input name="document" type="file" accept="image/*,application/pdf" />
          <button>Submit for verification</button>
        </form>
      </>
    );
  }

  return (
    <>
      <h1>{shop.shop_name}</h1>
      {error && <p className="error">{error}</p>}
      {contactSaved && <p className="storefront-alert" role="status">Your public shop contact number was updated.</p>}
      {shop.is_local_test && (
        <p className="notice" role="status">LOCAL TEST ONLY: seller approval is simulated. This shop is not a real verified seller.</p>
      )}
      <p className="notice">
        Status: <strong>{shop.is_local_test ? 'local test · not verified' : shop.status}</strong>
        {shop.status === 'pending' && ' — an administrator is reviewing your documents.'}
        {shop.status === 'rejected' && ` — ${shop.rejection_reason ?? ''}`}
        {shop.status === 'suspended' && ' — contact DOORSTEP support.'}
      </p>
      <section className="vendor-contact-section" aria-labelledby="vendor-contact-heading">
        <h2 id="vendor-contact-heading">Public shop contact</h2>
        <p>Customers can call or WhatsApp this number from your approved public shop profile. Your personal profile number stays private.</p>
        <form action={updateShopContact} className="vendor-contact-form">
          <input type="hidden" name="vendor" value={shop.id} />
          <label>
            Phone number
            <input
              name="contact_phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={24}
              placeholder="099 123 4567 or +265 99 123 4567"
              defaultValue={shop.contact_phone ?? ''}
            />
          </label>
          <small>Leave blank to hide contact buttons. Only Malawi numbers are supported.</small>
          <button type="submit">Save contact number</button>
        </form>
      </section>
      {shop.status === 'approved' && (
        <>
          <h2>Add a product</h2>
          <form action={addProduct} className="card" style={{ display: 'grid', gap: 8 }}>
            <input type="hidden" name="vendor" value={shop.id} />
            <input name="name" placeholder="Product name" required />
            <textarea name="description" placeholder="Description" rows={2} />
            <select name="category"><option value="">Category</option>{categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <input name="price" type="number" min="1" step="1" inputMode="numeric" placeholder="Price in MWK" required />
            <input name="stock" type="number" min="0" step="1" inputMode="numeric" placeholder="Stock quantity" required />
            <input name="image_url" type="url" placeholder="Image URL (optional)" />
            <button>Publish product</button>
          </form>
          <h2>Your products</h2>
          <table><tbody>
            {products?.map((p: any) => (
              <tr key={p.id}><td>{p.name}</td><td>{formatMwk(p.price_mwk)}</td><td>{p.product_variants?.reduce((s: number, v: any) => s + v.stock, 0)} in stock</td></tr>
            ))}
          </tbody></table>
        </>
      )}
    </>
  );
}
