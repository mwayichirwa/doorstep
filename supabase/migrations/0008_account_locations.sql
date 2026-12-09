-- Saved delivery addresses are managed in Account. Address versions are archived
-- rather than changed in place, preserving addresses already used in orders.
alter table addresses
  add column address_type text not null default 'home',
  add column instructions text,
  add column is_default boolean not null default false,
  add column is_active boolean not null default true,
  add constraint addresses_type_check check (address_type in ('home', 'work', 'other')),
  add constraint addresses_instructions_length check (instructions is null or char_length(instructions) <= 250);
alter table profiles add column avatar_path text;

with ranked_addresses as (
  select id, row_number() over (partition by user_id order by id) as rank
  from addresses
)
update addresses a
set is_default = (r.rank = 1)
from ranked_addresses r
where r.id = a.id;

create unique index addresses_one_active_default_per_user
  on addresses(user_id)
  where is_active and is_default;
create index addresses_user_active_created
  on addresses(user_id, is_active, created_at desc);

drop policy addresses_own on addresses;
create policy addresses_read_own on addresses for select using (user_id = auth.uid());

create function save_delivery_address(
  p_address bigint,
  p_label text,
  p_address_type text,
  p_location bigint,
  p_line text,
  p_phone text,
  p_instructions text,
  p_make_default boolean
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_old addresses%rowtype;
  v_address_id bigint := p_address;
  v_make_default boolean := coalesce(p_make_default, false);
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if coalesce(char_length(trim(p_label)), 0) not between 1 and 40 then
    raise exception 'address name must be between 1 and 40 characters';
  end if;
  if p_address_type is null or p_address_type not in ('home', 'work', 'other') then
    raise exception 'invalid address type';
  end if;
  if not exists (
    select 1 from locations
    where id = p_location
      and kind in ('district', 'city', 'trading_centre', 'campus', 'neighbourhood')
  ) then raise exception 'choose a supported delivery location'; end if;
  if coalesce(char_length(trim(p_line)), 0) not between 5 and 200 then
    raise exception 'address details must be between 5 and 200 characters';
  end if;
  if coalesce(char_length(trim(p_phone)), 0) not between 7 and 25 then
    raise exception 'enter a valid delivery phone number';
  end if;
  if p_instructions is not null and char_length(trim(p_instructions)) > 250 then
    raise exception 'delivery instructions must be 250 characters or fewer';
  end if;

  if p_address is not null then
    select * into v_old
    from addresses
    where id = p_address and user_id = v_uid and is_active
    for update;
    if not found then raise exception 'saved address not found'; end if;
    v_make_default := v_make_default or v_old.is_default;

    update addresses set is_active = false, is_default = false where id = p_address;
    v_address_id := null;
  end if;

  if not v_make_default and not exists (
    select 1 from addresses
    where user_id = v_uid and is_active and is_default
      and id is distinct from v_address_id
  ) then
    v_make_default := true;
  end if;

  if v_make_default then
    update addresses set is_default = false
    where user_id = v_uid and id is distinct from v_address_id and is_default;
  end if;

  if v_address_id is null then
    insert into addresses(user_id, label, address_type, location_id, line, phone, instructions, is_default)
    values (v_uid, trim(p_label), p_address_type, p_location, trim(p_line), trim(p_phone),
            nullif(trim(p_instructions), ''), v_make_default)
    returning id into v_address_id;
  else
    update addresses
    set label = trim(p_label),
        address_type = p_address_type,
        location_id = p_location,
        line = trim(p_line),
        phone = trim(p_phone),
        instructions = nullif(trim(p_instructions), ''),
        is_default = v_make_default
    where id = v_address_id and user_id = v_uid and is_active;
  end if;

  return v_address_id;
end $$;

create function archive_delivery_address(p_address bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_was_default boolean;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select is_default into v_was_default
  from addresses
  where id = p_address and user_id = v_uid and is_active
  for update;
  if not found then raise exception 'saved address not found'; end if;

  update addresses set is_active = false, is_default = false where id = p_address;
  if v_was_default then
    update addresses
    set is_default = true
    where id = (
      select id from addresses
      where user_id = v_uid and is_active
      order by created_at desc, id desc
      limit 1
    );
  end if;
end $$;

create or replace function checkout_preview(p_address bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_loc bigint;
  v_zone bigint;
  z delivery_zones;
  v_vendors int;
  v_products int;
  v_fee int;
begin
  select location_id into v_loc
  from addresses
  where id = p_address
    and user_id = auth.uid()
    and is_active;
  if v_loc is null then raise exception 'saved address not found'; end if;

  select coalesce(sum(coalesce(pv.price_mwk, p.price_mwk) * ci.quantity), 0)::int,
         count(distinct p.vendor_id)::int
  into v_products, v_vendors
  from cart_items ci
  join product_variants pv on pv.id = ci.variant_id
  join products p on p.id = pv.product_id
  where ci.user_id = auth.uid();

  v_zone := zone_for_location(v_loc);
  if v_zone is null then
    return jsonb_build_object(
      'deliverable', false,
      'products_total_mwk', v_products,
      'message', 'Delivery is not yet available to this address. Your cart is saved.'
    );
  end if;
  select * into z from delivery_zones where id = v_zone;
  v_fee := z.delivery_fee_mwk + z.extra_pickup_fee_mwk * greatest(v_vendors - 1, 0);
  return jsonb_build_object(
    'deliverable', true,
    'zone', z.name,
    'vendors', v_vendors,
    'products_total_mwk', v_products,
    'delivery_fee_mwk', v_fee,
    'grand_total_mwk', v_products + v_fee
  );
end $$;

create function require_default_delivery_address() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_location bigint;
begin
  if new.buyer_id is distinct from auth.uid() then
    raise exception 'choose your active default delivery address in Account';
  end if;
  select location_id into v_location
  from addresses
  where id = new.address_id
    and user_id = new.buyer_id
    and is_active
    and is_default
  for share;
  if not found then
    raise exception 'choose your active default delivery address in Account';
  end if;
  if zone_for_location(v_location) is distinct from new.zone_id then
    raise exception 'delivery location changed during checkout; review your order again';
  end if;
  return new;
end $$;

create trigger orders_require_default_address
before insert or update of address_id, buyer_id on orders
for each row execute function require_default_delivery_address();

revoke all on function save_delivery_address(bigint, text, text, bigint, text, text, text, boolean) from public;
revoke all on function archive_delivery_address(bigint) from public;
revoke all on function checkout_preview(bigint) from public;
revoke all on function require_default_delivery_address() from public;
grant execute on function save_delivery_address(bigint, text, text, bigint, text, text, text, boolean) to authenticated;
grant execute on function archive_delivery_address(bigint) to authenticated;
grant execute on function checkout_preview(bigint) to authenticated;

insert into storage.buckets (id, name, public)
values ('profile-photos', 'profile-photos', false)
on conflict (id) do nothing;

create policy profile_photos_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy profile_photos_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy profile_photos_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);
