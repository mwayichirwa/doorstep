import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';

type SearchParams = { saved?: string; error?: string; returnTo?: string };

export default async function AccountLocationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const { sb, user } = await requireUser();
  if (!user) redirect('/login?next=%2Faccount%2Flocations');

  const [{ data: addresses, error: addressError }, { data: locations, error: locationError }] = await Promise.all([
    sb.from('addresses')
      .select('id,label,address_type,location_id,line,phone,instructions,is_default,created_at,locations(name)')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false }),
    sb.from('locations')
      .select('id,name,kind')
      .in('kind', ['district', 'city', 'trading_centre', 'campus', 'neighbourhood'])
      .order('name'),
  ]);
  const returnToCheckout = params.returnTo === '/checkout';

  async function saveAddress(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect('/login?next=%2Faccount%2Flocations');

    const addressValue = String(form.get('address_id') ?? '').trim();
    const addressId = addressValue ? Number(addressValue) : null;
    const locationId = Number(form.get('location_id'));
    const label = String(form.get('label') ?? '').trim();
    const addressType = String(form.get('address_type') ?? '');
    const line = String(form.get('line') ?? '').trim();
    const phone = String(form.get('phone') ?? '').trim();
    const instructions = String(form.get('instructions') ?? '').trim();
    const makeDefault = form.get('is_default') === 'on';
    const returnTo = form.get('return_to') === '/checkout' ? '/checkout' : '/account/locations';

    if ((addressId !== null && (!Number.isSafeInteger(addressId) || addressId < 1))
      || !Number.isSafeInteger(locationId) || locationId < 1
      || !label || label.length > 40
      || !['home', 'work', 'other'].includes(addressType)
      || line.length < 5 || line.length > 200
      || phone.length < 7 || phone.length > 25
      || instructions.length > 250) {
      redirect(`/account/locations?returnTo=${returnTo}&error=${encodeURIComponent('Check the address details and try again.')}`);
    }

    const { error } = await sb.rpc('save_delivery_address', {
      p_address: addressId,
      p_label: label,
      p_address_type: addressType,
      p_location: locationId,
      p_line: line,
      p_phone: phone,
      p_instructions: instructions || null,
      p_make_default: makeDefault,
    });
    if (error) {
      redirect(`/account/locations?returnTo=${returnTo}&error=${encodeURIComponent(error.message)}`);
    }

    revalidatePath('/account');
    revalidatePath('/account/locations');
    revalidatePath('/');
    revalidatePath('/cart');
    revalidatePath('/checkout');
    if (returnTo === '/checkout') redirect('/checkout?updated=1');
    redirect('/account/locations?saved=1');
  }

  async function archiveAddress(form: FormData) {
    'use server';
    const { sb, user } = await requireUser();
    if (!user) redirect('/login?next=%2Faccount%2Flocations');

    const addressId = Number(form.get('address_id'));
    const returnTo = form.get('return_to') === '/checkout' ? '/checkout' : '/account/locations';
    if (!Number.isSafeInteger(addressId) || addressId < 1) {
      redirect(`/account/locations?returnTo=${returnTo}&error=Invalid%20saved%20address`);
    }
    const { error } = await sb.rpc('archive_delivery_address', { p_address: addressId });
    if (error) {
      redirect(`/account/locations?returnTo=${returnTo}&error=${encodeURIComponent(error.message)}`);
    }

    revalidatePath('/account');
    revalidatePath('/account/locations');
    revalidatePath('/');
    revalidatePath('/cart');
    revalidatePath('/checkout');
    if (returnTo === '/checkout') redirect('/checkout?updated=1');
    redirect('/account/locations?saved=1');
  }

  const locationName = (address: { locations: { name: string } | { name: string }[] | null }) =>
    Array.isArray(address.locations) ? address.locations[0]?.name : address.locations?.name;
  const returnField = returnToCheckout ? <input type="hidden" name="return_to" value="/checkout" /> : null;

  return (
    <div className="account-page">
      <header className="account-heading">
        <Link className="location-back-link" href="/account">← Account</Link>
        <div><p className="eyebrow">Personal profile</p><h1>My Locations</h1><p>Manage the saved address used for delivery and checkout.</p></div>
      </header>
      {params.error && <p className="storefront-alert storefront-alert--error" role="alert">{params.error}</p>}
      {params.saved && <p className="storefront-alert" role="status">Your saved locations were updated.</p>}
      {addressError && <p className="storefront-alert storefront-alert--error" role="alert">Saved locations could not be loaded. Please refresh the page.</p>}
      {locationError && <p className="storefront-alert storefront-alert--error" role="alert">Supported delivery locations could not be loaded. Please try again later.</p>}

      <section className="account-section location-manager" aria-labelledby="saved-locations-heading">
        <div className="account-section-heading">
          <h2 id="saved-locations-heading">Saved delivery addresses</h2>
          <span>{addresses?.length ?? 0} active</span>
        </div>
        {addresses?.length ? (
          <div className="location-card-list">
            {addresses.map((address) => (
              <article className="location-card" key={address.id}>
                <div className="location-card-heading">
                  <div>
                    <p className="eyebrow">{address.address_type.replace('_', ' ')}</p>
                    <h3>{address.label || locationName(address) || 'Saved address'}</h3>
                  </div>
                  {address.is_default && <span className="location-default-badge">Default for delivery</span>}
                </div>
                <p>{address.line}</p>
                <p>{locationName(address) ?? 'Location unavailable'}</p>
                <small>Delivery phone: {address.phone}</small>
                {address.instructions && <small>Rider instructions: {address.instructions}</small>}

                <details className="location-edit-details">
                  <summary>Edit address</summary>
                  <form action={saveAddress} className="location-form">
                    <input type="hidden" name="address_id" value={address.id} />
                    {returnField}
                    <label>Address name
                      <input name="label" defaultValue={address.label ?? ''} maxLength={40} required />
                    </label>
                    <label>Address type
                      <select name="address_type" defaultValue={address.address_type} required>
                        <option value="home">Home</option>
                        <option value="work">Work</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label>District, town or neighbourhood
                      <select name="location_id" defaultValue={address.location_id} required>
                        {(locations ?? []).map((location) => (
                          <option key={location.id} value={location.id}>{location.name} · {location.kind.replaceAll('_', ' ')}</option>
                        ))}
                      </select>
                    </label>
                    <label>Street, house or landmark
                      <input name="line" defaultValue={address.line} maxLength={200} autoComplete="street-address" required />
                    </label>
                    <label>Delivery phone number
                      <input name="phone" type="tel" inputMode="tel" autoComplete="tel" defaultValue={address.phone} maxLength={25} required />
                    </label>
                    <label>Instructions for the delivery partner <span className="field-optional">(optional)</span>
                      <textarea name="instructions" defaultValue={address.instructions ?? ''} maxLength={250} rows={3} />
                    </label>
                    <label className="location-default-toggle">
                      <input type="checkbox" name="is_default" defaultChecked={address.is_default} disabled={address.is_default} />
                      {address.is_default ? 'This is the current default location' : 'Use as my default delivery location'}
                    </label>
                    <button type="submit">Save changes</button>
                  </form>
                </details>

                <details className="location-archive-details">
                  <summary>Remove this address</summary>
                  <p>This hides the address from future checkout. Existing orders keep their original delivery details.</p>
                  <form action={archiveAddress}>
                    <input type="hidden" name="address_id" value={address.id} />
                    {returnField}
                    <button className="location-remove-button" type="submit">Remove saved address</button>
                  </form>
                </details>
              </article>
            ))}
          </div>
        ) : !addressError ? (
          <div className="market-empty"><strong>No delivery addresses saved.</strong><span>Add one below to set a delivery location for your account.</span></div>
        ) : null}
      </section>

      <section className="account-section location-add-section" aria-labelledby="add-location-heading">
        <div className="account-section-heading"><h2 id="add-location-heading">Add a location</h2><span>Saved privately to your account</span></div>
        <form action={saveAddress} className="location-form">
          {returnField}
          <label>Address name
            <input name="label" placeholder="For example, Home or Work" maxLength={40} required />
          </label>
          <label>Address type
            <select name="address_type" defaultValue="home" required>
              <option value="home">Home</option>
              <option value="work">Work</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>District, town or neighbourhood
            <select name="location_id" defaultValue="" required>
              <option value="" disabled>Select a supported location</option>
              {(locations ?? []).map((location) => (
                <option key={location.id} value={location.id}>{location.name} · {location.kind.replaceAll('_', ' ')}</option>
              ))}
            </select>
          </label>
          <label>Street, house or landmark
            <input name="line" placeholder="House number, street or nearby landmark" autoComplete="street-address" maxLength={200} required />
          </label>
          <label>Delivery phone number
            <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+265…" maxLength={25} required />
          </label>
          <label>Instructions for the delivery partner <span className="field-optional">(optional)</span>
            <textarea name="instructions" placeholder="Helpful directions, gate or building details" maxLength={250} rows={3} />
          </label>
          <label className="location-default-toggle">
            <input type="checkbox" name="is_default" defaultChecked={!addresses?.length} />
            Use as my default delivery location
          </label>
          <p className="location-privacy-note">Your street address and delivery phone are only used to fulfil your orders. Only the general area is shown in marketplace discovery.</p>
          <button type="submit" disabled={!locations?.length}>Save location</button>
        </form>
      </section>
      <Link className="location-back-link" href="/account">Return to Account</Link>
    </div>
  );
}
