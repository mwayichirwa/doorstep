import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/supabase/server';
import { formatMwk } from '@/lib/pricing';

type SearchParams = { error?: string };

export default async function RiderDashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { error } = await searchParams;
  const { sb, user } = await requireUser();
  if (!user) redirect('/login?next=%2Frider');

  const [riderResult, locationsResult] = await Promise.all([
    sb.from('rider_profiles').select('*').eq('user_id', user.id).maybeSingle(),
    sb.from('locations').select('id,name,kind').in('kind', ['district', 'city', 'trading_centre']).order('name'),
  ]);
  if (riderResult.error) throw new Error(`Could not load rider profile: ${riderResult.error.message}`);
  if (locationsResult.error) throw new Error(`Could not load operating locations: ${locationsResult.error.message}`);
  const rider = riderResult.data;
  const locations = locationsResult.data;
  let assignments: { id: number; status: string; created_at: string }[] | null = [];
  let earnings: { amount_mwk: number; status: string; created_at: string }[] | null = [];
  if (rider?.status === 'approved') {
    const [assignmentResult, earningResult] = await Promise.all([
      sb.from('delivery_assignments').select('id,status,created_at')
        .eq('rider_id', user.id).order('created_at', { ascending: false }).limit(50),
      sb.from('financial_ledger').select('amount_mwk,status,created_at')
        .eq('account_user_id', user.id).eq('entry_type', 'rider_earning')
        .order('created_at', { ascending: false }).limit(50),
    ]);
    if (assignmentResult.error) throw new Error(`Could not load delivery history: ${assignmentResult.error.message}`);
    if (earningResult.error) throw new Error(`Could not load rider earnings: ${earningResult.error.message}`);
    assignments = assignmentResult.data;
    earnings = earningResult.data;
  }

  async function apply(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect('/login');
    const file = form.get('document');
    const vehicle = String(form.get('vehicle') ?? '').trim();
    const location = Number(form.get('location'));
    if (!(file instanceof File) || file.size === 0 || file.size > 5 * 1024 * 1024) {
      redirect('/rider?error=Upload%20an%20ID%20document%20up%20to%205%20MB');
    }
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
      redirect('/rider?error=ID%20document%20must%20be%20a%20PDF%2C%20JPG%20or%20PNG');
    }
    if (!vehicle || !Number.isSafeInteger(location) || location < 1) {
      redirect('/rider?error=Enter%20your%20vehicle%20and%20operating%20location');
    }
    const safeName = file.name.replace(/[^\w.-]/g, '_');
    const path = `${user.id}/${Date.now()}-${safeName}`;
    const { error: uploadError } = await sb.storage.from('rider-docs').upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) throw new Error(`Could not upload ID document: ${uploadError.message}`);
    const { error: applicationError } = await sb.rpc('rider_apply', {
      p_location: location,
      p_document_path: path,
      p_vehicle: vehicle,
    });
    if (applicationError) throw new Error(applicationError.message);
    revalidatePath('/rider');
  }

  async function availability(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const { error } = await sb.rpc('rider_set_availability', {
      p_available: String(form.get('available')) === 'true',
    });
    if (error) throw new Error(error.message);
    revalidatePath('/rider');
  }

  async function updateDelivery(form: FormData) {
    'use server';
    const { sb } = await requireUser();
    const amount = String(form.get('amount') ?? '').trim();
    const { error } = await sb.rpc('rider_update_delivery', {
      p_assignment: Number(form.get('id')),
      p_status: String(form.get('status')),
      p_amount_collected: amount ? Number(amount) : null,
    });
    if (error) redirect(`/rider?error=${encodeURIComponent(error.message)}`);
    revalidatePath('/rider');
    revalidatePath('/orders');
  }

  if (!rider || rider.status === 'draft' || rider.status === 'rejected') {
    return (
      <>
        <h1>Join DOORSTEP delivery</h1>
        <p>Register your operating area and submit an ID for administrator verification.</p>
        {error && <p className="error">{error}</p>}
        {rider?.status === 'rejected' && (
          <p className="notice">Previous application: {rider.rejection_reason ?? 'not approved'}. You may submit updated details.</p>
        )}
        <form action={apply} className="card" style={{ display: 'grid', gap: 8 }}>
          <label htmlFor="rider-location">Operating location</label>
          <select id="rider-location" name="location" required>
            <option value="">Select a district or town</option>
            {locations?.map((location) => (
              <option key={location.id} value={location.id}>{location.name} · {location.kind.replaceAll('_', ' ')}</option>
            ))}
          </select>
          <label htmlFor="rider-vehicle">Vehicle and registration details</label>
          <input id="rider-vehicle" name="vehicle" required maxLength={200} />
          <label htmlFor="rider-document">National ID or other government-issued ID</label>
          <input id="rider-document" name="document" type="file" accept=".pdf,.jpg,.jpeg,.png" required />
          <p className="muted">PDF, JPG or PNG · maximum 5 MB. Only DOORSTEP administrators can access your document.</p>
          <button>Submit for verification</button>
        </form>
      </>
    );
  }

  if (rider.status !== 'approved') {
    return (
      <>
        <h1>Rider application</h1>
        <p className="notice">Your application is {rider.status}. You can use the rider dashboard after approval.</p>
      </>
    );
  }

  const details = await Promise.all((assignments ?? []).map(async (assignment) => {
    const { data, error: detailError } = await sb.rpc('rider_delivery_details', {
      p_assignment: assignment.id,
    });
    if (detailError) throw new Error(detailError.message);
    return { assignment, detail: data };
  }));
  const totalEarnings = (earnings ?? []).reduce((total, entry) => total + entry.amount_mwk, 0);

  return (
    <>
      <h1>Rider dashboard</h1>
      {error && <p className="error">{error}</p>}
      {rider.is_local_test && (
        <p className="notice" role="status">LOCAL TEST ONLY: rider approval is simulated. This is not a verified delivery partner.</p>
      )}
      <div className="card" style={{ marginBottom: 12 }}>
      <p>Verification: <strong>{rider.is_local_test ? 'local test · not verified' : rider.status}</strong> · Operating location: {locations?.find((item) => item.id === rider.operating_location_id)?.name ?? 'Registered'}</p>
        <p>Availability: <strong>{rider.availability}</strong></p>
        <form action={availability}>
          <input type="hidden" name="available" value={rider.availability !== 'available' ? 'true' : 'false'} />
          <button className={rider.availability === 'available' ? 'secondary' : ''}>
            {rider.availability === 'available' ? 'Go offline' : 'Go available'}
          </button>
        </form>
        <p>Recorded delivery earnings: <strong>{formatMwk(totalEarnings)}</strong></p>
      </div>
      <h2>Delivery requests and history</h2>
      {!details.length && <p className="muted">No delivery requests yet.</p>}
      {details.map(({ assignment, detail }) => {
        const status = assignment.status as string;
        const next = status === 'offered' ? ['accepted', 'rejected']
          : status === 'accepted' ? ['picked_up']
          : status === 'picked_up' ? ['in_transit']
          : status === 'in_transit' ? ['delivered'] : [];
        return (
          <section key={assignment.id} className="card" style={{ marginBottom: 12 }}>
            <strong>{detail.reference}</strong> · {status.replaceAll('_', ' ')}
            <p>Pickup: {detail.shop_name}{detail.pickup_location ? ` · ${detail.pickup_location}` : ''}</p>
            <p>Partner earnings for this delivery: <strong>{formatMwk(detail.rider_earnings_mwk)}</strong></p>
            <ul>{detail.items.map((item: { name: string; variant: string; quantity: number }, index: number) => (
              <li key={index}>{item.quantity} × {item.name} ({item.variant})</li>
            ))}</ul>
            {detail.customer_name && (
              <p>
                Deliver to {detail.customer_name} · {detail.delivery_address} ·{' '}
                <a href={`tel:${detail.customer_phone}`}>{detail.customer_phone}</a>
              </p>
            )}
            {detail.payment_method === 'cod' && status !== 'delivered' && (
              <p>Cash to collect: {formatMwk(detail.amount_due_mwk)}</p>
            )}
            {next.map((nextStatus) => (
              <form key={nextStatus} action={updateDelivery} className="inline" style={{ margin: '6px 6px 0 0' }}>
                <input type="hidden" name="id" value={assignment.id} />
                <input type="hidden" name="status" value={nextStatus} />
                {nextStatus === 'delivered' && detail.payment_method === 'cod' && (
                  <input name="amount" type="number" min="0" step="1" required
                    placeholder={`Collected (${detail.amount_due_mwk} MWK)`} />
                )}
                <button className={nextStatus === 'rejected' ? 'danger' : ''}>
                  {nextStatus.replaceAll('_', ' ')}
                </button>
              </form>
            ))}
          </section>
        );
      })}
    </>
  );
}
