-- Stage 2: delivery operations, payment verification and financial records.

create type delivery_assignment_status as enum (
  'offered', 'accepted', 'rejected', 'picked_up', 'in_transit', 'delivered', 'cancelled'
);
create type payment_transaction_status as enum ('pending', 'succeeded', 'failed', 'refunded', 'reversed');
create type ledger_entry_type as enum (
  'vendor_earning', 'doorstep_commission', 'rider_earning', 'payment_processing_fee', 'refund', 'reversal'
);
create type cod_status as enum ('due', 'collected', 'remitted', 'reconciled', 'disputed', 'cancelled');
create type complaint_status as enum ('open', 'investigating', 'resolved', 'rejected');

alter table delivery_zones
  add column delivery_partner_earnings_mwk integer not null default 0
    check (delivery_partner_earnings_mwk >= 0);
alter table vendor_orders
  add column delivery_fee_mwk integer not null default 0 check (delivery_fee_mwk >= 0);
alter table vendor_orders
  add column rider_earnings_mwk integer not null default 0 check (rider_earnings_mwk >= 0);

create table rider_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  operating_location_id bigint not null references locations(id),
  id_document_path text not null,
  vehicle_details text not null,
  status verification_status not null default 'pending',
  availability text not null default 'offline' check (availability in ('offline', 'available', 'busy')),
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table delivery_assignments (
  id bigint generated always as identity primary key,
  vendor_order_id bigint not null references vendor_orders(id),
  rider_id uuid not null references rider_profiles(user_id),
  status delivery_assignment_status not null default 'offered',
  assignment_source text not null check (assignment_source in ('automatic', 'manual')),
  rider_earnings_mwk integer not null check (rider_earnings_mwk >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index delivery_one_active_assignment
  on delivery_assignments(vendor_order_id)
  where status in ('offered', 'accepted', 'picked_up', 'in_transit');
create index delivery_assignments_rider_status on delivery_assignments(rider_id, status);

create table delivery_assignment_events (
  id bigint generated always as identity primary key,
  assignment_id bigint not null references delivery_assignments(id) on delete cascade,
  actor_id uuid references profiles(id),
  from_status delivery_assignment_status,
  to_status delivery_assignment_status not null,
  note text,
  created_at timestamptz not null default now()
);

create table payment_transactions (
  id bigint generated always as identity primary key,
  order_id bigint not null unique references orders(id),
  method payment_method not null,
  status payment_transaction_status not null default 'pending',
  amount_mwk integer not null check (amount_mwk >= 0),
  gateway_reference text,
  provider_reference text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (method, provider_reference)
);

create table payment_provider_config (
  method payment_method primary key check (method in ('airtel_money', 'tnm_mpamba')),
  checkout_enabled boolean not null default false,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);
insert into payment_provider_config(method, checkout_enabled) values
  ('airtel_money', false), ('tnm_mpamba', false);

create table payment_webhook_events (
  id bigint generated always as identity primary key,
  method payment_method not null,
  event_reference text not null,
  received_at timestamptz not null default now(),
  unique (method, event_reference)
);

create table cod_collections (
  id bigint generated always as identity primary key,
  vendor_order_id bigint not null unique references vendor_orders(id),
  amount_due_mwk integer not null check (amount_due_mwk >= 0),
  amount_collected_mwk integer not null default 0 check (amount_collected_mwk >= 0),
  collecting_rider_id uuid references rider_profiles(user_id),
  status cod_status not null default 'due',
  collected_at timestamptz,
  remitted_at timestamptz,
  reconciled_at timestamptz,
  updated_at timestamptz not null default now()
);

create table cod_reconciliation_events (
  id bigint generated always as identity primary key,
  collection_id bigint not null references cod_collections(id),
  actor_id uuid references profiles(id),
  previous_status cod_status,
  new_status cod_status not null,
  amount_mwk integer not null check (amount_mwk >= 0),
  note text,
  created_at timestamptz not null default now()
);

create table financial_ledger (
  id bigint generated always as identity primary key,
  entry_type ledger_entry_type not null,
  account_user_id uuid references profiles(id),
  order_id bigint references orders(id),
  vendor_order_id bigint references vendor_orders(id),
  assignment_id bigint references delivery_assignments(id),
  amount_mwk integer not null check (amount_mwk >= 0),
  status text not null default 'pending' check (status in ('pending', 'reconciled', 'reversed')),
  source_key text not null unique,
  created_at timestamptz not null default now()
);

create table revenue_fee_rules (
  fee_key text not null check (fee_key in (
    'featured_product', 'featured_shop', 'vendor_subscription', 'payment_processing'
  )),
  amount_mwk integer not null check (amount_mwk >= 0),
  active boolean not null default true,
  effective_from timestamptz not null default now(),
  created_by uuid references profiles(id),
  primary key (fee_key, effective_from)
);

create table complaints (
  id bigint generated always as identity primary key,
  order_id bigint not null references orders(id),
  vendor_order_id bigint references vendor_orders(id),
  assignment_id bigint references delivery_assignments(id),
  submitted_by uuid not null references profiles(id),
  subject text not null,
  details text not null,
  status complaint_status not null default 'open',
  resolution text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table user_notifications (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  message text not null,
  order_id bigint references orders(id),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Delivery fees are split across vendor fulfilment orders so each rider/COD amount
-- remains traceable while the sum still matches the single master-order quote.
create function allocate_vendor_delivery_fee() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_zone delivery_zones; v_existing integer;
begin
  select z.* into v_zone from orders o
    join delivery_zones z on z.id = o.zone_id where o.id = new.order_id;
  select count(*) into v_existing from vendor_orders where order_id = new.order_id;
  new.delivery_fee_mwk := case when v_existing = 0 then v_zone.delivery_fee_mwk
                               else v_zone.extra_pickup_fee_mwk end;
  new.rider_earnings_mwk := v_zone.delivery_partner_earnings_mwk;
  return new;
end $$;
create trigger vendor_order_delivery_fee
  before insert on vendor_orders for each row execute function allocate_vendor_delivery_fee();

create function sync_cod_collection() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_method payment_method;
begin
  select payment_method into v_method from orders where id = new.order_id;
  if v_method = 'cod' then
    if new.status in ('rejected', 'cancelled') then
      update cod_collections set amount_due_mwk = 0, amount_collected_mwk = 0,
        status = 'cancelled', updated_at = now()
      where vendor_order_id = new.id;
      return new;
    end if;
    insert into cod_collections(vendor_order_id, amount_due_mwk)
    values (new.id, new.subtotal_mwk + new.delivery_fee_mwk)
    on conflict (vendor_order_id) do update
      set amount_due_mwk = excluded.amount_due_mwk, updated_at = now();
  end if;
  return new;
end $$;
create trigger vendor_order_cod_collection
  after insert or update of subtotal_mwk, status on vendor_orders
  for each row execute function sync_cod_collection();

create function guard_unpaid_vendor_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status
     and exists (select 1 from orders where id = new.order_id and status = 'pending_payment') then
    raise exception 'mobile payment must be verified before vendor fulfilment';
  end if;
  return new;
end $$;
create trigger vendor_order_payment_guard
  before update of status on vendor_orders for each row execute function guard_unpaid_vendor_order();

create function record_accepted_vendor_earnings() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_order orders; v_vendor vendors;
begin
  if new.status = 'accepted' and old.status is distinct from new.status then
    select o.* into v_order from orders o where o.id = new.order_id;
    if v_order.payment_method <> 'cod' then
      if not exists (select 1 from payment_transactions pt
        where pt.order_id = new.order_id and pt.status = 'succeeded') then
        raise exception 'verified payment is required before recording vendor earnings';
      end if;
      select * into v_vendor from vendors where id = new.vendor_id;
      insert into financial_ledger(entry_type, account_user_id, order_id, vendor_order_id,
        amount_mwk, source_key)
      values ('vendor_earning', v_vendor.owner_id, v_order.id, new.id, new.net_vendor_mwk,
        'vendor:' || new.id::text) on conflict (source_key) do nothing;
      insert into financial_ledger(entry_type, order_id, vendor_order_id, amount_mwk, source_key)
      values ('doorstep_commission', v_order.id, new.id, new.commission_mwk,
        'commission:' || new.id::text) on conflict (source_key) do nothing;
    end if;
  end if;
  return new;
end $$;
create trigger vendor_order_financial_entries
  after update of status on vendor_orders for each row execute function record_accepted_vendor_earnings();

create function sync_master_order_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_total integer; v_terminal integer; v_confirmed integer; v_current master_order_status;
begin
  select status into v_current from orders where id = new.order_id for update;
  if v_current in ('pending_payment', 'cancelled') then return new; end if;
  select count(*),
    count(*) filter (where status in ('confirmed', 'rejected', 'cancelled')),
    count(*) filter (where status = 'confirmed')
    into v_total, v_terminal, v_confirmed
  from vendor_orders where order_id = new.order_id;
  if v_total > 0 and v_terminal = v_total then
    update orders set status = case when v_confirmed > 0 then 'completed'::master_order_status
                                    else 'cancelled'::master_order_status end
    where id = new.order_id;
  elsif new.status not in ('awaiting_vendor', 'accepted') then
    update orders set status = 'partially_fulfilled' where id = new.order_id;
  end if;
  return new;
end $$;
create trigger vendor_order_master_status
  after update of status on vendor_orders for each row execute function sync_master_order_status();

create function create_payment_transaction() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_method <> 'cod' then
    insert into payment_transactions(order_id, method, amount_mwk, gateway_reference)
    values (new.id, new.payment_method, new.grand_total_mwk, new.reference);
  end if;
  return new;
end $$;
create trigger order_payment_transaction
  after insert on orders for each row execute function create_payment_transaction();

create function guard_mobile_money_checkout() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_method <> 'cod' and not exists (
    select 1 from payment_provider_config
    where method = new.payment_method and checkout_enabled
  ) then
    raise exception 'mobile-money checkout is not configured for this provider';
  end if;
  return new;
end $$;
create trigger order_payment_provider_guard
  before insert on orders for each row execute function guard_mobile_money_checkout();

create function admin_set_payment_provider_enabled(p_method payment_method, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('admin') then raise exception 'forbidden'; end if;
  if p_method not in ('airtel_money', 'tnm_mpamba') or p_enabled is null then
    raise exception 'invalid payment provider configuration';
  end if;
  update payment_provider_config set checkout_enabled = p_enabled,
    updated_by = auth.uid(), updated_at = now() where method = p_method;
  if not found then raise exception 'payment provider not found'; end if;
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'payment_provider_configuration_changed', 'payment_provider', p_method::text,
    jsonb_build_object('checkout_enabled', p_enabled));
end $$;

create function add_delivery_notification(
  p_recipient uuid, p_title text, p_message text, p_order bigint
) returns void language sql security definer set search_path = public as $$
  insert into user_notifications(recipient_id, title, message, order_id)
  values (p_recipient, p_title, p_message, p_order);
$$;

create function location_descendants(p_location bigint)
returns setof bigint language sql stable set search_path = public as $$
  with recursive tree as (
    select id from locations where id = p_location
    union all
    select child.id from locations child join tree parent on child.parent_id = parent.id
  )
  select id from tree
$$;

-- Rider applicants may only write their own document path; approval grants the rider role.
create function rider_apply(p_location bigint, p_document_path text, p_vehicle text)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if p_document_path is null or p_document_path not like (v_uid::text || '/%') then
    raise exception 'invalid document path';
  end if;
  if coalesce(trim(p_vehicle), '') = '' then raise exception 'vehicle details are required'; end if;
  insert into rider_profiles(user_id, operating_location_id, id_document_path, vehicle_details, status)
  values (v_uid, p_location, p_document_path, trim(p_vehicle), 'pending')
  on conflict (user_id) do update set operating_location_id = excluded.operating_location_id,
    id_document_path = excluded.id_document_path, vehicle_details = excluded.vehicle_details,
    status = 'pending', availability = 'offline', rejection_reason = null, updated_at = now()
  where rider_profiles.status in ('draft', 'rejected');
  if not found then raise exception 'an application is already under review or approved'; end if;
  insert into audit_log(actor_id, action, entity, entity_id)
  values (v_uid, 'rider_application_submitted', 'rider', v_uid::text);
end $$;

create function admin_set_rider_status(p_rider uuid, p_status verification_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('admin') then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected', 'suspended') then raise exception 'invalid status'; end if;
  if p_status = 'rejected' and coalesce(trim(p_reason), '') = '' then
    raise exception 'a rejection reason is required';
  end if;
  update rider_profiles set status = p_status, availability = 'offline',
    rejection_reason = case when p_status = 'rejected' then p_reason else null end,
    updated_at = now() where user_id = p_rider;
  if not found then raise exception 'rider not found'; end if;
  if p_status = 'approved' then
    insert into user_roles(user_id, role) values (p_rider, 'rider') on conflict do nothing;
  elsif p_status in ('rejected', 'suspended') then
    delete from user_roles where user_id = p_rider and role = 'rider';
  end if;
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'rider_status_changed', 'rider', p_rider::text,
          jsonb_build_object('status', p_status, 'reason', p_reason));
end $$;

create function rider_set_availability(p_available boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update rider_profiles set availability = case when p_available then 'available' else 'offline' end,
    updated_at = now()
  where user_id = auth.uid() and status = 'approved';
  if not found then raise exception 'approved rider profile required'; end if;
end $$;

create function assign_delivery(p_vendor_order bigint, p_rider uuid, p_source text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_order orders; v_vo vendor_orders; v_rider rider_profiles; v_assignment bigint;
begin
  select * into v_vo from vendor_orders where id = p_vendor_order for update;
  if v_vo.id is null or v_vo.status <> 'ready_for_pickup' then
    raise exception 'order is not ready for pickup';
  end if;
  select * into v_order from orders where id = v_vo.order_id;
  select * into v_rider from rider_profiles where user_id = p_rider
    and status = 'approved' and availability = 'available' for update skip locked;
  if v_rider.user_id is null then raise exception 'rider is not available'; end if;
  if zone_for_location(v_rider.operating_location_id) is distinct from v_order.zone_id then
    raise exception 'rider does not operate in this delivery zone';
  end if;
  insert into delivery_assignments(vendor_order_id, rider_id, assignment_source, rider_earnings_mwk)
  values (p_vendor_order, p_rider, p_source, v_vo.rider_earnings_mwk)
  returning id into v_assignment;
  update rider_profiles set availability = 'busy', updated_at = now() where user_id = p_rider;
  insert into delivery_assignment_events(assignment_id, actor_id, to_status, note)
  values (v_assignment, auth.uid(), 'offered', p_source);
  perform add_delivery_notification(p_rider, 'New delivery request',
    'A seller order is ready for pickup. Accept or reject the request from your DOORSTEP dashboard.',
    v_order.id);
  return v_assignment;
end $$;

create function admin_assign_delivery(p_vendor_order bigint, p_rider uuid default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_rider uuid; v_order orders; v_assignment bigint;
begin
  if not has_role('admin') then raise exception 'forbidden'; end if;
  select o.* into v_order from vendor_orders vo join orders o on o.id = vo.order_id
    where vo.id = p_vendor_order;
  if v_order.id is null then raise exception 'order not found'; end if;
  if p_rider is null then
    select rp.user_id into v_rider from rider_profiles rp
    where rp.status = 'approved' and rp.availability = 'available'
      and zone_for_location(rp.operating_location_id) = v_order.zone_id
      and not exists (
        select 1 from delivery_assignments da
        where da.rider_id = rp.user_id and da.status in ('offered','accepted','picked_up','in_transit')
      )
    order by rp.created_at, rp.user_id limit 1 for update skip locked;
    if v_rider is null then raise exception 'no available rider in this delivery zone'; end if;
  else
    v_rider := p_rider;
  end if;
  v_assignment := assign_delivery(p_vendor_order, v_rider, 'manual');
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'delivery_manually_assigned', 'delivery_assignment', v_assignment::text,
          jsonb_build_object('vendor_order_id', p_vendor_order, 'rider_id', v_rider));
  return v_assignment;
end $$;

create function auto_assign_delivery(p_vendor_order bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_rider uuid; v_zone bigint;
begin
  select o.zone_id into v_zone from vendor_orders vo join orders o on o.id = vo.order_id
    where vo.id = p_vendor_order;
  select rp.user_id into v_rider from rider_profiles rp
  where rp.status = 'approved' and rp.availability = 'available'
    and zone_for_location(rp.operating_location_id) = v_zone
    and not exists (
      select 1 from delivery_assignments da
      where da.rider_id = rp.user_id and da.status in ('offered','accepted','picked_up','in_transit')
    )
  order by rp.created_at, rp.user_id limit 1 for update skip locked;
  if v_rider is not null then
    perform assign_delivery(p_vendor_order, v_rider, 'automatic');
  end if;
end $$;

create function rider_update_delivery(p_assignment bigint, p_status delivery_assignment_status,
                                      p_amount_collected integer default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  da delivery_assignments; vo vendor_orders; o orders; v_toast text;
begin
  if not has_role('rider') or not exists (
    select 1 from rider_profiles where user_id = auth.uid() and status = 'approved'
  ) then raise exception 'approved rider access required'; end if;
  select * into da from delivery_assignments where id = p_assignment for update;
  if da.id is null or da.rider_id <> auth.uid() then raise exception 'forbidden'; end if;
  select * into vo from vendor_orders where id = da.vendor_order_id for update;
  select * into o from orders where id = vo.order_id;
  if not ((da.status = 'offered' and p_status in ('accepted','rejected'))
       or (da.status = 'accepted' and p_status = 'picked_up')
       or (da.status = 'picked_up' and p_status = 'in_transit')
       or (da.status = 'in_transit' and p_status = 'delivered')) then
    raise exception 'invalid delivery status transition';
  end if;
  if p_status = 'delivered' and o.payment_method = 'cod' then
    if p_amount_collected is null then raise exception 'cash collected amount is required'; end if;
    update cod_collections set amount_collected_mwk = p_amount_collected,
      collecting_rider_id = auth.uid(), status = 'collected', collected_at = now(), updated_at = now()
    where vendor_order_id = vo.id and amount_due_mwk = p_amount_collected;
    if not found then raise exception 'cash collected amount does not match the amount due'; end if;
    insert into financial_ledger(entry_type, account_user_id, order_id, vendor_order_id,
      amount_mwk, source_key)
    select 'vendor_earning', v.owner_id, o.id, vo.id, vo.net_vendor_mwk,
      'vendor:' || vo.id::text from vendors v where v.id = vo.vendor_id
    on conflict (source_key) do nothing;
    insert into financial_ledger(entry_type, order_id, vendor_order_id, amount_mwk, source_key)
    values ('doorstep_commission', o.id, vo.id, vo.commission_mwk,
      'commission:' || vo.id::text) on conflict (source_key) do nothing;
  end if;
  update delivery_assignments set status = p_status, updated_at = now() where id = da.id;
  insert into delivery_assignment_events(assignment_id, actor_id, from_status, to_status)
  values (da.id, auth.uid(), da.status, p_status);
  if p_status = 'picked_up' then
    update vendor_orders set status = 'picked_up', updated_at = now() where id = vo.id;
    v_toast := 'Your seller order has been picked up by a DOORSTEP delivery partner.';
  elsif p_status = 'delivered' then
    update vendor_orders set status = 'delivered', updated_at = now() where id = vo.id;
    update rider_profiles set availability = 'available', updated_at = now() where user_id = auth.uid();
    insert into financial_ledger(entry_type, account_user_id, order_id, vendor_order_id,
      assignment_id, amount_mwk, source_key)
    values ('rider_earning', auth.uid(), o.id, vo.id, da.id, da.rider_earnings_mwk,
      'delivery:' || da.id::text) on conflict (source_key) do nothing;
    v_toast := 'Your seller order has been delivered. Confirm receipt in DOORSTEP.';
  elsif p_status = 'in_transit' then
    v_toast := 'Your seller order is on the way.';
  elsif p_status = 'rejected' then
    update rider_profiles set availability = 'available', updated_at = now() where user_id = auth.uid();
  end if;
  if v_toast is not null then
    perform add_delivery_notification(o.buyer_id, 'Delivery update', v_toast, o.id);
  end if;
end $$;

create function rider_delivery_details(p_assignment bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_details jsonb;
begin
  if not has_role('rider') or not exists (
    select 1 from rider_profiles where user_id = auth.uid() and status = 'approved'
  ) then raise exception 'approved rider access required'; end if;
  select jsonb_build_object(
    'assignment_id', da.id,
    'status', da.status,
    'reference', o.reference,
    'shop_name', v.shop_name,
    'pickup_location', vl.name,
    'payment_method', o.payment_method,
    'rider_earnings_mwk', da.rider_earnings_mwk,
    'amount_due_mwk', coalesce(c.amount_due_mwk, vo.subtotal_mwk + vo.delivery_fee_mwk),
    'customer_name', case when da.status in ('accepted','picked_up','in_transit','delivered')
      then p.full_name else null end,
    'customer_phone', case when da.status in ('accepted','picked_up','in_transit','delivered')
      then a.phone else null end,
    'delivery_address', case when da.status in ('accepted','picked_up','in_transit','delivered')
      then concat_ws(', ', a.line, l.name) else null end,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('name', oi.product_name, 'variant', oi.variant_name,
                                          'quantity', oi.quantity))
      from order_items oi where oi.vendor_order_id = vo.id
    ), '[]'::jsonb)
  ) into v_details
  from delivery_assignments da
  join vendor_orders vo on vo.id = da.vendor_order_id
  join orders o on o.id = vo.order_id
  join vendors v on v.id = vo.vendor_id
  left join locations vl on vl.id = v.location_id
  join addresses a on a.id = o.address_id
  join locations l on l.id = a.location_id
  join profiles p on p.id = o.buyer_id
  left join cod_collections c on c.vendor_order_id = vo.id
  where da.id = p_assignment and da.rider_id = auth.uid();
  if v_details is null then raise exception 'delivery not found'; end if;
  return v_details;
end $$;

-- Called only by the server-side webhook adapter after verifying the provider signature.
create function process_verified_payment(
  p_method payment_method, p_event_reference text, p_order_reference text,
  p_provider_reference text, p_status payment_transaction_status, p_amount_mwk integer,
  p_processing_fee_mwk integer default 0
) returns boolean language plpgsql security definer set search_path = public as $$
declare v_order orders; v_tx payment_transactions; v_vo record;
begin
  if auth.role() <> 'service_role' then raise exception 'forbidden'; end if;
  if p_method not in ('airtel_money', 'tnm_mpamba')
     or p_status not in ('succeeded', 'failed', 'refunded', 'reversed')
     or coalesce(trim(p_event_reference), '') = ''
     or coalesce(trim(p_provider_reference), '') = ''
     or p_amount_mwk is null or p_amount_mwk < 0
     or p_processing_fee_mwk is null or p_processing_fee_mwk < 0 or p_processing_fee_mwk > p_amount_mwk
     then raise exception 'invalid payment event'; end if;
  insert into payment_webhook_events(method, event_reference)
  values (p_method, p_event_reference) on conflict do nothing;
  if not found then return false; end if;
  select * into v_order from orders where reference = p_order_reference for update;
  if v_order.id is null then raise exception 'order not found'; end if;
  select * into v_tx from payment_transactions where order_id = v_order.id for update;
  if v_tx.method <> p_method or v_tx.amount_mwk <> p_amount_mwk then
    raise exception 'payment method or amount does not match the order';
  end if;
  if v_order.status not in ('pending_payment', 'placed') then
    if p_status not in ('refunded', 'reversed') then raise exception 'order is not payable'; end if;
  end if;
  if p_status in ('refunded', 'reversed') and v_tx.status <> 'succeeded' then
    raise exception 'only a successful payment can be refunded or reversed';
  end if;
  if p_status in ('succeeded', 'failed') and v_tx.status in ('succeeded', 'refunded', 'reversed') then
    return false;
  end if;
  if p_status in ('refunded', 'reversed') and p_amount_mwk <> v_tx.amount_mwk then
    raise exception 'only a full-order refund or reversal is supported';
  end if;
  update payment_transactions set status = p_status, provider_reference = p_provider_reference,
    verified_at = now(), updated_at = now() where id = v_tx.id;
  if p_status = 'succeeded' then
    update orders set status = 'placed' where id = v_order.id and status = 'pending_payment';
    if p_processing_fee_mwk > 0 then
      insert into financial_ledger(entry_type, order_id, amount_mwk, source_key)
      values ('payment_processing_fee', v_order.id, p_processing_fee_mwk,
        'processing_fee:' || v_order.id::text) on conflict (source_key) do nothing;
    end if;
  elsif p_status in ('refunded', 'reversed') then
    for v_vo in select vo.*, v.owner_id from vendor_orders vo
      join vendors v on v.id = vo.vendor_id where vo.order_id = v_order.id loop
      insert into financial_ledger(entry_type, account_user_id, order_id, vendor_order_id,
        amount_mwk, source_key)
      values (case when p_status = 'refunded' then 'refund'::ledger_entry_type else 'reversal'::ledger_entry_type end,
        v_vo.owner_id, v_order.id, v_vo.id, v_vo.net_vendor_mwk,
        p_status::text || ':' || p_event_reference || ':vendor:' || v_vo.id::text)
      on conflict (source_key) do nothing;
      insert into financial_ledger(entry_type, order_id, vendor_order_id, amount_mwk, source_key)
      values (case when p_status = 'refunded' then 'refund'::ledger_entry_type else 'reversal'::ledger_entry_type end,
        v_order.id, v_vo.id, v_vo.commission_mwk,
        p_status::text || ':' || p_event_reference || ':commission:' || v_vo.id::text)
      on conflict (source_key) do nothing;
    end loop;
  end if;
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (null, 'mobile_payment_verified', 'order', v_order.id::text,
    jsonb_build_object('method', p_method, 'status', p_status, 'provider_reference', p_provider_reference));
  return true;
end $$;

create function admin_save_delivery_zone(
  p_zone_id bigint, p_name text, p_status zone_status, p_delivery_fee integer,
  p_extra_pickup_fee integer, p_rider_earnings integer, p_location_ids bigint[]
) returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not has_role('admin') then raise exception 'forbidden'; end if;
  if coalesce(trim(p_name), '') = '' or p_delivery_fee < 0
     or p_extra_pickup_fee < 0 or p_rider_earnings < 0
     or coalesce(array_length(p_location_ids, 1), 0) = 0 then
    raise exception 'zone name, non-negative fees and at least one location are required';
  end if;
  if p_status = 'active' and exists (
    select 1 from delivery_zone_locations zl
    join delivery_zones z on z.id = zl.zone_id
    where zl.location_id = any(p_location_ids) and z.status = 'active'
      and (p_zone_id is null or z.id <> p_zone_id)
  ) then
    raise exception 'a location cannot belong to multiple active zones';
  end if;
  if p_zone_id is null then
    insert into delivery_zones(name, status, delivery_fee_mwk, extra_pickup_fee_mwk,
      delivery_partner_earnings_mwk)
    values (trim(p_name), p_status, p_delivery_fee, p_extra_pickup_fee, p_rider_earnings)
    returning id into v_id;
  else
    update delivery_zones set name = trim(p_name), status = p_status,
      delivery_fee_mwk = p_delivery_fee, extra_pickup_fee_mwk = p_extra_pickup_fee,
      delivery_partner_earnings_mwk = p_rider_earnings
    where id = p_zone_id returning id into v_id;
    if v_id is null then raise exception 'zone not found'; end if;
    delete from delivery_zone_locations where zone_id = v_id;
  end if;
  insert into delivery_zone_locations(zone_id, location_id)
  select v_id, distinct_location_id from (select distinct unnest(p_location_ids) as distinct_location_id) locations;
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'delivery_zone_saved', 'delivery_zone', v_id::text,
    jsonb_build_object('status', p_status, 'locations', p_location_ids));
  return v_id;
end $$;

create function admin_reconcile_cod(p_collection bigint, p_status cod_status, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c cod_collections;
begin
  if not has_role('admin') then raise exception 'forbidden'; end if;
  if p_status not in ('remitted', 'reconciled', 'disputed') then raise exception 'invalid status'; end if;
  select * into c from cod_collections where id = p_collection for update;
  if c.id is null then raise exception 'collection not found'; end if;
  if not ((c.status = 'collected' and p_status in ('remitted', 'disputed'))
       or (c.status = 'remitted' and p_status in ('reconciled', 'disputed'))
       or (c.status = 'disputed' and p_status in ('remitted', 'reconciled'))) then
    raise exception 'invalid cash reconciliation transition';
  end if;
  if p_status in ('remitted', 'reconciled') and c.amount_collected_mwk <> c.amount_due_mwk then
    raise exception 'collection must match the amount due';
  end if;
  update cod_collections set status = p_status,
    remitted_at = case when p_status = 'remitted' then now() else remitted_at end,
    reconciled_at = case when p_status = 'reconciled' then now() else reconciled_at end,
    updated_at = now() where id = c.id;
  insert into cod_reconciliation_events(collection_id, actor_id, previous_status, new_status, amount_mwk, note)
  values (c.id, auth.uid(), c.status, p_status, c.amount_collected_mwk, p_note);
  if p_status = 'reconciled' then
    update financial_ledger set status = 'reconciled'
    where vendor_order_id = c.vendor_order_id and status = 'pending';
  end if;
end $$;

create function admin_update_complaint(p_complaint bigint, p_status complaint_status, p_resolution text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role('admin') then raise exception 'forbidden'; end if;
  if p_status in ('resolved', 'rejected') and coalesce(trim(p_resolution), '') = '' then
    raise exception 'a resolution is required to close a complaint';
  end if;
  update complaints set status = p_status, resolution = nullif(trim(p_resolution), ''),
    updated_at = now() where id = p_complaint;
  if not found then raise exception 'complaint not found'; end if;
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'complaint_updated', 'complaint', p_complaint::text,
    jsonb_build_object('status', p_status));
end $$;

create function admin_reconcile_ledger(p_entry bigint, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_entry financial_ledger;
begin
  if not has_role('admin') then raise exception 'forbidden'; end if;
  if p_status not in ('reconciled', 'reversed') then raise exception 'invalid ledger status'; end if;
  select * into v_entry from financial_ledger where id = p_entry for update;
  if v_entry.id is null then raise exception 'ledger entry not found'; end if;
  if v_entry.status <> 'pending' then raise exception 'ledger entry is not pending reconciliation'; end if;
  update financial_ledger set status = p_status where id = v_entry.id;
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'ledger_entry_reconciled', 'financial_ledger', p_entry::text,
    jsonb_build_object('status', p_status, 'note', p_note));
end $$;

create function mark_notification_read(p_notification bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update user_notifications set read_at = now()
  where id = p_notification and recipient_id = auth.uid();
  if not found then raise exception 'notification not found'; end if;
end $$;

create function submit_complaint(p_order bigint, p_vendor_order bigint, p_assignment bigint,
                                 p_subject text, p_details text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_order orders;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into v_order from orders where id = p_order and buyer_id = auth.uid();
  if v_order.id is null then raise exception 'order not found'; end if;
  if p_vendor_order is not null and not exists (
    select 1 from vendor_orders where id = p_vendor_order and order_id = p_order
  ) then raise exception 'seller order does not belong to this order'; end if;
  if p_assignment is not null and not exists (
    select 1 from delivery_assignments da join vendor_orders vo on vo.id = da.vendor_order_id
    where da.id = p_assignment and vo.order_id = p_order
  ) then raise exception 'delivery assignment does not belong to this order'; end if;
  if coalesce(trim(p_subject), '') = '' or coalesce(trim(p_details), '') = '' then
    raise exception 'subject and details are required';
  end if;
  insert into complaints(order_id, vendor_order_id, assignment_id, submitted_by, subject, details)
  values (p_order, p_vendor_order, p_assignment, auth.uid(), trim(p_subject), trim(p_details))
  returning id into v_id;
  return v_id;
end $$;

-- RLS keeps delivery, payment, complaint and finance data private to its parties.
alter table rider_profiles enable row level security;
alter table delivery_assignments enable row level security;
alter table delivery_assignment_events enable row level security;
alter table payment_transactions enable row level security;
alter table payment_provider_config enable row level security;
alter table payment_webhook_events enable row level security;
alter table cod_collections enable row level security;
alter table cod_reconciliation_events enable row level security;
alter table financial_ledger enable row level security;
alter table revenue_fee_rules enable row level security;
alter table complaints enable row level security;
alter table user_notifications enable row level security;

create policy rider_profile_parties on rider_profiles for select using (
  user_id = auth.uid() or has_role('admin')
);
create policy assignment_parties on delivery_assignments for select using (
  (rider_id = auth.uid() and has_role('rider') and exists (
    select 1 from rider_profiles rp where rp.user_id = auth.uid() and rp.status = 'approved'
  )) or has_role('admin')
  or exists (select 1 from vendor_orders vo where vo.id = vendor_order_id and owns_vendor(vo.vendor_id))
  or exists (select 1 from vendor_orders vo join orders o on o.id = vo.order_id
    where vo.id = vendor_order_id and o.buyer_id = auth.uid())
);
create policy assignment_events_parties on delivery_assignment_events for select using (
  exists (select 1 from delivery_assignments da where da.id = assignment_id
    and ((da.rider_id = auth.uid() and has_role('rider')) or has_role('admin')
      or exists (select 1 from vendor_orders vo where vo.id = da.vendor_order_id and owns_vendor(vo.vendor_id))
      or exists (select 1 from delivery_assignments d2 join vendor_orders vo on vo.id = d2.vendor_order_id
        join orders o on o.id = vo.order_id where d2.id = da.id and o.buyer_id = auth.uid())))
);
create policy payments_parties on payment_transactions for select using (
  has_role('admin') or exists (select 1 from orders o where o.id = order_id and o.buyer_id = auth.uid())
);
create policy payment_provider_config_admin_read on payment_provider_config for select using (has_role('admin'));
create policy cod_parties on cod_collections for select using (
  has_role('admin') or exists (select 1 from vendor_orders vo where vo.id = vendor_order_id
    and owns_vendor(vo.vendor_id))
  or exists (select 1 from delivery_assignments da where da.vendor_order_id = cod_collections.vendor_order_id
    and da.rider_id = auth.uid() and has_role('rider'))
  or exists (select 1 from vendor_orders vo join orders o on o.id = vo.order_id
    where vo.id = vendor_order_id and o.buyer_id = auth.uid())
);
create policy cod_events_admin on cod_reconciliation_events for select using (has_role('admin'));
create policy ledger_parties on financial_ledger for select using (
  has_role('admin') or account_user_id = auth.uid()
);
create policy revenue_fees_admin on revenue_fee_rules for all using (has_role('admin')) with check (has_role('admin'));
create policy complaints_parties on complaints for select using (
  submitted_by = auth.uid() or has_role('admin')
  or (vendor_order_id is not null and exists (
    select 1 from vendor_orders vo where vo.id = vendor_order_id and owns_vendor(vo.vendor_id)))
  or (assignment_id is not null and exists (
    select 1 from delivery_assignments da where da.id = assignment_id and da.rider_id = auth.uid()))
);
create policy notifications_recipient on user_notifications for select using (
  recipient_id = auth.uid() or has_role('admin')
);
create policy rider_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'rider-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy rider_docs_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'rider-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy rider_docs_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'rider-docs' and public.has_role('admin'));
insert into storage.buckets(id, name, public) values ('rider-docs', 'rider-docs', false)
  on conflict (id) do nothing;

revoke all on function rider_apply, admin_set_rider_status, rider_set_availability,
  admin_assign_delivery, rider_update_delivery, rider_delivery_details, process_verified_payment, admin_save_delivery_zone,
  admin_set_payment_provider_enabled,
  admin_reconcile_cod, admin_update_complaint, admin_reconcile_ledger,
  mark_notification_read, submit_complaint from public;
grant execute on function rider_apply, rider_set_availability, rider_update_delivery,
  rider_delivery_details, submit_complaint to authenticated;
grant execute on function admin_set_rider_status, admin_assign_delivery, admin_save_delivery_zone,
  admin_reconcile_cod, admin_update_complaint, admin_reconcile_ledger,
  admin_set_payment_provider_enabled to authenticated;
grant execute on function mark_notification_read to authenticated;
grant execute on function process_verified_payment to service_role;
revoke all on function auto_assign_delivery, assign_delivery, add_delivery_notification from public, anon, authenticated;
revoke all on function guard_mobile_money_checkout from public, anon, authenticated;

-- Offer a rider automatically when a seller marks the order ready. Admins can
-- manually assign later if no approved, available rider covers that delivery zone.
create function auto_assign_ready_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'ready_for_pickup' and old.status is distinct from new.status then
    perform auto_assign_delivery(new.id);
  end if;
  return new;
end $$;
create trigger vendor_order_auto_assignment
  after update of status on vendor_orders for each row execute function auto_assign_ready_order();
revoke all on function auto_assign_ready_order from public, anon, authenticated;
