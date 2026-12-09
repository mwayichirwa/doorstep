import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';

const LABEL: Record<string, string> = {
  awaiting_vendor: 'Waiting for seller', accepted: 'Accepted', rejected: 'Rejected by seller', preparing: 'Being prepared',
  ready_for_pickup: 'Ready for pickup', picked_up: 'Picked up', delivered: 'Delivered', confirmed: 'Received', cancelled: 'Cancelled',
};

// Consolidated tracking: one master order with a status line per seller.
export default async function Orders({ searchParams }: { searchParams: Promise<{ placed?: string; error?: string }> }) {
  const { placed, error } = await searchParams;
  const { sb } = await requireUser();
  const { data: orders } = await sb
    .from('orders')
    .select('id,reference,status,payment_method,products_total_mwk,delivery_fee_mwk,grand_total_mwk,created_at,payment_transactions(status,gateway_reference,provider_reference,verified_at),user_notifications(id,title,message,read_at,created_at),vendor_orders(id,status,subtotal_mwk,vendors(shop_name),order_items(product_name,variant_name,quantity),delivery_assignments(id,status),cod_collections(amount_due_mwk,amount_collected_mwk,status))')
    .order('created_at', { ascending: false });

  async function confirm(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('buyer_confirm_receipt', { p_vendor_order: Number(form.get('id')) });
    if (error) redirect(`/orders?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/orders');
  }

  async function markRead(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('mark_notification_read', { p_notification: Number(form.get('id')) });
    if (error) redirect(`/orders?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/orders');
  }

  async function complain(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('submit_complaint', {
      p_order: Number(form.get('order')),
      p_vendor_order: Number(form.get('vendor_order')) || null,
      p_assignment: Number(form.get('assignment')) || null,
      p_subject: String(form.get('subject') ?? ''),
      p_details: String(form.get('details') ?? ''),
    });
    if (error) redirect(`/orders?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/orders');
  }

  return (
    <>
      <h1>My orders</h1>
      {error && <p className="error">{error}</p>}
      {placed && <p className="notice">Order placed. Thank you!</p>}
      {orders?.length === 0 && <p className="muted">No orders yet.</p>}
      {orders?.map((o) => (
        <div key={o.id} className="card" style={{ marginBottom: 12 }}>
          <strong>{o.reference}</strong> · {new Date(o.created_at).toLocaleDateString('en-GB')}
          <div className="muted">
            {o.payment_method === 'cod' ? 'Cash on delivery' : o.payment_method === 'airtel_money' ? 'Airtel Money' : 'TNM Mpamba'}
            {o.status === 'pending_payment' && ' · awaiting payment confirmation'}
          </div>
          {o.payment_method !== 'cod' && (Array.isArray(o.payment_transactions)
            ? o.payment_transactions
            : o.payment_transactions ? [o.payment_transactions] : []).map((transaction: any) => (
            <p key={transaction.gateway_reference} className="muted">
              Payment: {transaction.status.replaceAll('_', ' ')}
              {transaction.gateway_reference && ` · DOORSTEP reference ${transaction.gateway_reference}`}
              {transaction.provider_reference && ` · Provider reference ${transaction.provider_reference}`}
              {transaction.status === 'pending' && o.payment_method !== 'cod' &&
                ' · Waiting for a verified provider confirmation; DOORSTEP support cannot confirm payment manually.'}
            </p>
          ))}
          {o.user_notifications?.length > 0 && (
            <section aria-label="Delivery notifications">
              <h3>Delivery updates</h3>
              {o.user_notifications.map((notification: any) => (
                <div key={notification.id} className={notification.read_at ? 'muted' : 'notice'}>
                  <strong>{notification.title}</strong> · {notification.message}
                  {!notification.read_at && (
                    <form action={markRead}>
                      <input type="hidden" name="id" value={notification.id} />
                      <button className="secondary">Mark as read</button>
                    </form>
                  )}
                </div>
              ))}
            </section>
          )}
          {o.vendor_orders?.map((vo: any) => (
            <div key={vo.id} style={{ borderTop: '1px solid var(--line)', marginTop: 8, paddingTop: 8 }}>
              <strong>{(Array.isArray(vo.vendors) ? vo.vendors[0] : vo.vendors)?.shop_name}</strong> · {LABEL[vo.status] ?? vo.status}
              <ul>{vo.order_items?.map((it: any, i: number) => <li key={i}>{it.quantity} × {it.product_name} ({it.variant_name})</li>)}</ul>
              {vo.delivery_assignments?.map((assignment: any) => (
                <p key={assignment.id} className="muted">Delivery: {assignment.status.replaceAll('_', ' ')}</p>
              ))}
              {o.payment_method === 'cod' && (Array.isArray(vo.cod_collections)
                ? vo.cod_collections
                : vo.cod_collections ? [vo.cod_collections] : []).map((collection: any, index: number) => (
                <p key={index} className="muted">
                  Cash due {formatMwk(collection.amount_due_mwk)} · Collected {formatMwk(collection.amount_collected_mwk)} · {collection.status}
                </p>
              ))}
              {vo.status === 'delivered' && (
                <form action={confirm}><input type="hidden" name="id" value={vo.id} /><button>I received this</button></form>
              )}
              <details style={{ marginTop: 8 }}>
                <summary>Report an issue with this seller order</summary>
                <form action={complain} className="card" style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                  <input type="hidden" name="order" value={o.id} />
                  <input type="hidden" name="vendor_order" value={vo.id} />
                  <input type="hidden" name="assignment" value={vo.delivery_assignments?.[0]?.id ?? ''} />
                  <input name="subject" placeholder="Issue title" required maxLength={160} />
                  <textarea name="details" placeholder="Describe the issue" required rows={3} />
                  <button>Send to DOORSTEP support</button>
                </form>
              </details>
            </div>
          ))}
          <p>Products {formatMwk(o.products_total_mwk)} · Delivery {formatMwk(o.delivery_fee_mwk)} · <strong>Total {formatMwk(o.grand_total_mwk)}</strong></p>
        </div>
      ))}
    </>
  );
}
