import { notFound } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { hasRole, requireUser } from '@/lib/supabase/server';

// UI gate is a convenience only: admin_set_vendor_status() and RLS enforce admin-only access in the database.
export default async function AdminVendors() {
  if (!(await hasRole('admin'))) notFound();
  const { sb } = await requireUser();
  const { data: vendors } = await sb
    .from('vendors')
    .select('id,shop_name,status,is_local_test,description,created_at,vendor_documents(id,doc_type,storage_path)')
    .order('created_at', { ascending: false });

  // Short-lived signed links so private documents are never publicly addressable.
  const docLinks = new Map<string, string>();
  for (const v of vendors ?? []) {
    for (const d of v.vendor_documents ?? []) {
      const { data } = await sb.storage.from('vendor-docs').createSignedUrl(d.storage_path, 300);
      if (data?.signedUrl) docLinks.set(d.storage_path, data.signedUrl);
    }
  }

  async function setStatus(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('admin_set_vendor_status', {
      p_vendor: Number(form.get('id')), p_status: String(form.get('status')), p_reason: String(form.get('reason') ?? '') || null,
    });
    if (error) throw new Error(error.message);
    revalidatePath('/admin/vendors');
  }

  return (
    <>
      <h1>Vendor verification</h1>
      {vendors?.map((v) => (
        <div key={v.id} className="card" style={{ marginBottom: 12 }}>
          <strong>{v.shop_name}</strong> · {v.is_local_test ? 'Local test · not verified (simulated approval)' : v.status}
          <p className="muted">{v.description}</p>
          {v.vendor_documents?.map((d) => (
            <div key={d.id}>{docLinks.get(d.storage_path) ? <a href={docLinks.get(d.storage_path)} target="_blank" rel="noopener noreferrer">{d.doc_type}</a> : d.doc_type}</div>
          ))}
          <form action={setStatus} className="inline" style={{ marginTop: 8 }}>
            <input type="hidden" name="id" value={v.id} />
            <input name="reason" placeholder="Reason (required to reject)" />
            <button name="status" value="approved">Approve</button>
            <button name="status" value="rejected" className="danger">Reject</button>
            <button name="status" value="suspended" className="secondary">Suspend</button>
          </form>
        </div>
      ))}
    </>
  );
}
