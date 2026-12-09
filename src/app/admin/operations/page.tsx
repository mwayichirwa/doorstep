import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { hasRole, requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';

type SearchParams = { error?: string; notice?: string };

export default async function AdminOperations({ searchParams }: { searchParams: Promise<SearchParams> }) {
  if (!(await hasRole('admin'))) notFound();
  const { error, notice } = await searchParams;
  const { sb, user } = await requireUser();
  const results = await Promise.all([
    sb.from('rider_profiles').select('user_id,status,is_local_test,availability,vehicle_details,rejection_reason,created_at,profiles(full_name,phone),locations(name),id_document_path')
      .order('created_at', { ascending: false }),
    sb.from('locations').select('id,name,kind').in('kind', ['district', 'city', 'trading_centre', 'campus']).order('name'),
    sb.from('delivery_zones').select('id,name,status,delivery_fee_mwk,extra_pickup_fee_mwk,delivery_partner_earnings_mwk,delivery_zone_locations(location_id,locations(name))')
      .order('name'),
    sb.from('vendor_orders').select('id,subtotal_mwk,vendors(shop_name),orders(reference,zone_id)')
      .eq('status', 'ready_for_pickup').order('id', { ascending: false }),
    sb.from('delivery_assignments').select('vendor_order_id')
      .in('status', ['offered', 'accepted', 'picked_up', 'in_transit']),
    sb.from('rider_profiles').select('user_id,profiles(full_name)')
      .eq('status', 'approved').eq('availability', 'available'),
    sb.from('cod_collections').select('id,amount_due_mwk,amount_collected_mwk,status,vendor_orders(orders(reference),vendors(shop_name))')
      .in('status', ['due', 'collected', 'remitted', 'disputed']).order('id', { ascending: false }).limit(100),
    sb.from('complaints').select('id,subject,details,status,resolution,created_at')
      .in('status', ['open', 'investigating']).order('created_at', { ascending: true }),
    sb.from('revenue_fee_rules').select('fee_key,amount_mwk,active,effective_from').order('effective_from', { ascending: false }),
    sb.from('commission_rules').select('id,rate_bps,effective_from').eq('scope', 'global').order('effective_from', { ascending: false }),
    sb.from('financial_ledger').select('id,entry_type,account_user_id,order_id,vendor_order_id,amount_mwk,status,created_at,profiles(full_name)')
      .order('created_at', { ascending: false }).limit(100),
    sb.from('payment_provider_config').select('method,checkout_enabled,updated_at').order('method'),
  ]);
  const queryError = results.find((result) => result.error)?.error;
  if (queryError) throw new Error(`Could not load DOORSTEP operations data: ${queryError.message}`);
  const [
    { data: riders },
    { data: locations },
    { data: zones },
    { data: readyOrders },
    { data: activeAssignments },
    { data: availableRiders },
    { data: codCollections },
    { data: complaints },
    { data: feeRules },
    { data: commissions },
    { data: ledgerEntries },
    { data: paymentProviders },
  ] = results;
  const assignedOrderIds = new Set((activeAssignments ?? []).map((assignment) => assignment.vendor_order_id));
  const unassignedOrders = (readyOrders ?? []).filter((order) => !assignedOrderIds.has(order.id));
  const documentUrls = new Map<string, string>();
  for (const rider of riders ?? []) {
    const { data, error: documentError } = await sb.storage.from('rider-docs').createSignedUrl(rider.id_document_path, 300);
    if (documentError) throw new Error(`Could not open private rider document: ${documentError.message}`);
    if (data?.signedUrl) documentUrls.set(rider.user_id, data.signedUrl);
  }

  async function reviewRider(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('admin_set_rider_status', {
      p_rider: String(form.get('rider')),
      p_status: String(form.get('status')),
      p_reason: String(form.get('reason') ?? '') || null,
    });
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
    revalidatePath('/rider');
  }

  async function saveZone(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const id = String(form.get('id') ?? '');
    const values = {
      p_zone_id: id ? Number(id) : null,
      p_name: String(form.get('name') ?? '').trim(),
      p_status: String(form.get('status')),
      p_delivery_fee: Number(form.get('delivery_fee')),
      p_extra_pickup_fee: Number(form.get('extra_pickup_fee')),
      p_rider_earnings: Number(form.get('rider_earnings')),
      p_location_ids: form.getAll('locations').map(Number),
    };
    if (![values.p_delivery_fee, values.p_extra_pickup_fee, values.p_rider_earnings]
      .every((amount) => Number.isSafeInteger(amount) && amount >= 0)) {
      redirect('/admin/operations?error=Delivery%20fees%20must%20be%20non-negative%20whole%20MWK');
    }
    const { error } = await sb.rpc('admin_save_delivery_zone', values);
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
    revalidatePath('/checkout');
  }

  async function assignOrder(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const rider = String(form.get('rider') ?? '');
    const { error } = await sb.rpc('admin_assign_delivery', {
      p_vendor_order: Number(form.get('order')),
      p_rider: rider || null,
    });
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
    revalidatePath('/rider');
  }

  async function reconcileCod(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('admin_reconcile_cod', {
      p_collection: Number(form.get('collection')),
      p_status: String(form.get('status')),
      p_note: String(form.get('note') ?? '') || null,
    });
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
  }

  async function resolveComplaint(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('admin_update_complaint', {
      p_complaint: Number(form.get('complaint')),
      p_status: String(form.get('status')),
      p_resolution: String(form.get('resolution') ?? ''),
    });
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
  }

  async function reconcileLedger(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('admin_reconcile_ledger', {
      p_entry: Number(form.get('entry')),
      p_status: String(form.get('status')),
      p_note: String(form.get('note') ?? '') || null,
    });
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
  }

  async function setPaymentProvider(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const method = String(form.get('method'));
    const enabled = String(form.get('enabled')) === 'true';
    const ready = method === 'airtel_money'
      ? process.env.AIRTEL_MONEY_CHECKOUT_ENABLED === 'true'
        && Boolean(process.env.AIRTEL_MONEY_WEBHOOK_SECRET)
        && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
      : method === 'tnm_mpamba'
        && process.env.TNM_MPAMBA_CHECKOUT_ENABLED === 'true'
        && Boolean(process.env.TNM_MPAMBA_WEBHOOK_SECRET)
        && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
    if (enabled && !ready) {
      redirect('/admin/operations?error=Provider%20initiation%20and%20signed%20webhook%20adapter%20must%20be%20deployed%20first');
    }
    const { error } = await sb.rpc('admin_set_payment_provider_enabled', {
      p_method: method,
      p_enabled: enabled,
    });
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
    revalidatePath('/checkout');
  }

  async function saveCommission(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    const percent = Number(form.get('rate_percent'));
    const rate = percent * 100;
    if (!Number.isFinite(percent) || percent < 0 || percent > 100 || !Number.isSafeInteger(rate)) {
      redirect('/admin/operations?error=Commission%20must%20be%20between%200%20and%20100%20percent');
    }
    const { error } = await sb.from('commission_rules').insert({
      scope: 'global',
      rate_bps: rate,
      created_by: user?.id,
    });
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
  }

  async function saveFee(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    const key = String(form.get('fee_key'));
    const amount = Number(form.get('amount_mwk'));
    if (!['featured_product', 'featured_shop', 'vendor_subscription', 'payment_processing'].includes(key)
      || !Number.isSafeInteger(amount) || amount < 0) {
      redirect('/admin/operations?error=Enter%20a%20valid%20fee%20in%20whole%20MWK');
    }
    const { error } = await sb.from('revenue_fee_rules').insert({
      fee_key: key,
      amount_mwk: amount,
      created_by: user?.id,
    });
    if (error) redirect(`/admin/operations?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/admin/operations');
  }

  return (
    <>
      <h1>DOORSTEP operations</h1>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <h2>Rider verification</h2>
      {!riders?.length && <p className="muted">No rider applications yet.</p>}
      {riders?.map((rider) => {
        const profile = Array.isArray(rider.profiles) ? rider.profiles[0] : rider.profiles;
        const location = Array.isArray(rider.locations) ? rider.locations[0] : rider.locations;
        return (
          <section key={rider.user_id} className="card" style={{ marginBottom: 10 }}>
            <strong>{profile?.full_name ?? rider.user_id}</strong> · {rider.is_local_test ? 'Local test · not verified (simulated approval)' : rider.status}
            <p>{profile?.phone ?? 'No phone'} · {location?.name} · {rider.vehicle_details}</p>
            {documentUrls.get(rider.user_id) && (
              <p><a href={documentUrls.get(rider.user_id)} target="_blank" rel="noopener noreferrer">View private ID document</a></p>
            )}
            {rider.status !== 'approved' && (
              <form action={reviewRider} className="inline">
                <input type="hidden" name="rider" value={rider.user_id} />
                <input name="reason" placeholder="Rejection reason (required to reject)" />
                <button name="status" value="approved">Approve</button>
                <button name="status" value="rejected" className="danger">Reject</button>
              </form>
            )}
            {rider.status === 'approved' && (
              <form action={reviewRider}>
                <input type="hidden" name="rider" value={rider.user_id} />
                <button name="status" value="suspended" className="danger">Suspend rider</button>
              </form>
            )}
          </section>
        );
      })}

      <h2>Delivery zones</h2>
      <p className="muted">Only active zones are eligible for checkout and rider assignment.</p>
      {zones?.map((zone) => (
        <form key={zone.id} action={saveZone} className="card" style={{ display: 'grid', gap: 8, marginBottom: 10 }}>
          <input type="hidden" name="id" value={zone.id} />
          <strong>{zone.name} · {zone.status}</strong>
          <input name="name" aria-label="Zone name" defaultValue={zone.name} required />
          <div className="grid">
            <label>Customer delivery fee (MWK)<input name="delivery_fee" type="number" min="0" step="1" defaultValue={zone.delivery_fee_mwk} required /></label>
            <label>Additional seller pickup (MWK)<input name="extra_pickup_fee" type="number" min="0" step="1" defaultValue={zone.extra_pickup_fee_mwk} required /></label>
            <label>Rider earnings per seller delivery (MWK)<input name="rider_earnings" type="number" min="0" step="1" defaultValue={zone.delivery_partner_earnings_mwk} required /></label>
          </div>
          <label>Status
            <select name="status" defaultValue={zone.status}>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>
          <fieldset>
            <legend>Covered locations</legend>
            <div className="grid">
              {locations?.map((location) => (
                <label key={location.id}>
                  <input type="checkbox" name="locations" value={location.id}
                    defaultChecked={zone.delivery_zone_locations?.some((covered) => covered.location_id === location.id)}
                    style={{ width: 'auto', minHeight: 0 }} />
                  {location.name}
                </label>
              ))}
            </div>
          </fieldset>
          <button>Save zone</button>
        </form>
      ))}
      <details className="card">
        <summary>Create a delivery zone</summary>
        <form action={saveZone} style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <input name="name" placeholder="Zone name" required />
          <label>Delivery fee (MWK)<input name="delivery_fee" type="number" min="0" step="1" required /></label>
          <label>Extra pickup fee (MWK)<input name="extra_pickup_fee" type="number" min="0" step="1" defaultValue="0" required /></label>
          <label>Rider earnings per seller delivery (MWK)<input name="rider_earnings" type="number" min="0" step="1" defaultValue="0" required /></label>
          <label>Status<select name="status" defaultValue="suspended"><option value="suspended">Suspended</option><option value="active">Active</option></select></label>
          <fieldset><legend>Covered locations</legend>
            <div className="grid">{locations?.map((location) => (
              <label key={location.id}>
                <input type="checkbox" name="locations" value={location.id} style={{ width: 'auto', minHeight: 0 }} />
                {location.name}
              </label>
            ))}</div>
          </fieldset>
          <button>Create zone</button>
        </form>
      </details>

      <h2>Delivery assignment</h2>
      {!unassignedOrders.length && <p className="muted">No seller orders are awaiting an assignment.</p>}
      {unassignedOrders.map((order) => {
        const master = Array.isArray(order.orders) ? order.orders[0] : order.orders;
        const shop = Array.isArray(order.vendors) ? order.vendors[0] : order.vendors;
        return (
          <form key={order.id} action={assignOrder} className="card inline" style={{ marginBottom: 8 }}>
            <input type="hidden" name="order" value={order.id} />
            <span>{master?.reference} · {shop?.shop_name} · {formatMwk(order.subtotal_mwk)}</span>
            <select name="rider" defaultValue="">
              <option value="">Auto-select an available rider</option>
              {availableRiders?.map((rider) => {
                const profile = Array.isArray(rider.profiles) ? rider.profiles[0] : rider.profiles;
                return <option key={rider.user_id} value={rider.user_id}>{profile?.full_name ?? rider.user_id}</option>;
              })}
            </select>
            <button>Assign delivery</button>
          </form>
        );
      })}

      <h2>Cash-on-delivery reconciliation</h2>
      {codCollections?.map((collection) => {
        const order = Array.isArray(collection.vendor_orders) ? collection.vendor_orders[0] : collection.vendor_orders;
        const master = Array.isArray(order?.orders) ? order.orders[0] : order?.orders;
        const shop = Array.isArray(order?.vendors) ? order.vendors[0] : order?.vendors;
        return (
          <form key={collection.id} action={reconcileCod} className="card inline" style={{ marginBottom: 8 }}>
            <input type="hidden" name="collection" value={collection.id} />
            <span>{master?.reference} · {shop?.shop_name} · {formatMwk(collection.amount_collected_mwk)} / {formatMwk(collection.amount_due_mwk)} · {collection.status}</span>
            <input name="note" placeholder="Remittance note (optional)" />
            {['collected', 'disputed'].includes(collection.status) &&
              <button name="status" value="remitted">Mark remitted</button>}
            {['remitted', 'disputed'].includes(collection.status) &&
              <button name="status" value="reconciled">Reconcile</button>}
            {collection.status !== 'disputed' &&
              <button name="status" value="disputed" className="danger">Dispute</button>}
          </form>
        );
      })}

      <h2>Complaints and disputes</h2>
      {!complaints?.length && <p className="muted">No open complaints.</p>}
      {complaints?.map((complaint) => (
        <form key={complaint.id} action={resolveComplaint} className="card" style={{ display: 'grid', gap: 8, marginBottom: 8 }}>
          <input type="hidden" name="complaint" value={complaint.id} />
          <strong>{complaint.subject} · {complaint.status}</strong>
          <p>{complaint.details}</p>
          <textarea name="resolution" placeholder="Resolution or investigation note" defaultValue={complaint.resolution ?? ''} required />
          <div className="inline">
            <button name="status" value="investigating" className="secondary">Investigating</button>
            <button name="status" value="resolved">Resolve</button>
            <button name="status" value="rejected" className="danger">Reject</button>
          </div>
        </form>
      ))}

      <h2>Revenue configuration</h2>
      <p>Global sales commission is {(commissions?.[0]?.rate_bps ?? 1000) / 100}%.</p>
      <form action={saveCommission} className="inline card">
        <label>New global commission (%)<input name="rate_percent" type="number" min="0" max="100" step="0.01"
          defaultValue={((commissions?.[0]?.rate_bps ?? 1000) / 100).toFixed(2)} required /></label>
        <button>Save commission</button>
      </form>
      <form action={saveFee} className="inline card" style={{ marginTop: 8 }}>
        <select name="fee_key" required>
          <option value="featured_product">Featured product fee</option>
          <option value="featured_shop">Featured shop fee</option>
          <option value="vendor_subscription">Vendor subscription package</option>
          <option value="payment_processing">Payment processing fee</option>
        </select>
        <input name="amount_mwk" type="number" min="0" step="1" placeholder="Amount in MWK" required />
        <button>Set fee</button>
      </form>
      <ul>{feeRules?.filter((fee, index, all) =>
        all.findIndex((entry) => entry.fee_key === fee.fee_key) === index
      ).map((fee) => (
        <li key={`${fee.fee_key}-${fee.effective_from}`}>{fee.fee_key.replaceAll('_', ' ')}: {formatMwk(fee.amount_mwk)} · {fee.active ? 'active' : 'inactive'}</li>
      ))}</ul>

      <h2>Mobile-money checkout configuration</h2>
      <p className="notice">
        Enable a provider only after its native payment-initiation and signed-webhook adapters have been deployed and tested.
        Environment flags alone do not implement a provider integration.
      </p>
      {paymentProviders?.map((provider) => {
        const method = provider.method as 'airtel_money' | 'tnm_mpamba';
        const ready = method === 'airtel_money'
          ? process.env.AIRTEL_MONEY_CHECKOUT_ENABLED === 'true'
            && Boolean(process.env.AIRTEL_MONEY_WEBHOOK_SECRET)
            && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
          : process.env.TNM_MPAMBA_CHECKOUT_ENABLED === 'true'
            && Boolean(process.env.TNM_MPAMBA_WEBHOOK_SECRET)
            && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
        return (
          <form key={provider.method} action={setPaymentProvider} className="card inline" style={{ marginBottom: 8 }}>
            <input type="hidden" name="method" value={provider.method} />
            <span>{provider.method === 'airtel_money' ? 'Airtel Money' : 'TNM Mpamba'} · {provider.checkout_enabled ? 'enabled' : 'disabled'}</span>
            <button name="enabled" value={provider.checkout_enabled ? 'false' : 'true'}
              disabled={!ready && !provider.checkout_enabled}>
              {provider.checkout_enabled ? 'Disable checkout' : ready ? 'Enable checkout' : 'Integration not ready'}
            </button>
          </form>
        );
      })}

      <h2>Financial ledger</h2>
      <div className="card" style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Entry</th><th>Account</th><th>Order</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>{ledgerEntries?.map((entry) => {
            const profile = Array.isArray(entry.profiles) ? entry.profiles[0] : entry.profiles;
            return (
              <tr key={entry.id}>
                <td>{entry.entry_type.replaceAll('_', ' ')}</td>
                <td>{profile?.full_name ?? 'DOORSTEP'}</td>
                <td>{entry.order_id ?? '—'}</td>
                <td>{formatMwk(entry.amount_mwk)}</td>
                <td>
                  {entry.status}
                  {entry.status === 'pending' && (
                    <form action={reconcileLedger} className="inline" style={{ marginLeft: 8 }}>
                      <input type="hidden" name="entry" value={entry.id} />
                      <input name="note" placeholder="Reconciliation note" />
                      <button name="status" value="reconciled" className="secondary">Reconcile</button>
                    </form>
                  )}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}
