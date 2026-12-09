-- Secure server-side functions. Clients call these via supabase.rpc(); direct writes to
-- orders, vendor_orders, order_items and user_roles are blocked by RLS.

-- ---------- Roles ----------
create function grant_buyer_role() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into user_roles(user_id, role) values (auth.uid(), 'buyer') on conflict do nothing;
end $$;

-- Admin approves/rejects/suspends a shop. Approval grants the vendor role.
create function admin_set_vendor_status(p_vendor bigint, p_status verification_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  if not has_role('admin') then raise exception 'forbidden'; end if;
  if p_status not in ('approved','rejected','suspended') then raise exception 'invalid status'; end if;
  if p_status = 'rejected' and coalesce(trim(p_reason), '') = '' then
    raise exception 'a rejection reason is required';
  end if;
  update vendors set status = p_status,
    rejection_reason = case when p_status = 'rejected' then p_reason else null end
  where id = p_vendor returning owner_id into v_owner;
  if v_owner is null then raise exception 'vendor not found'; end if;
  if p_status = 'approved' then
    insert into user_roles(user_id, role) values (v_owner, 'vendor') on conflict do nothing;
  end if;
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'vendor_status_changed', 'vendor', p_vendor::text,
          jsonb_build_object('status', p_status, 'reason', p_reason));
end $$;

-- ---------- Pricing helpers ----------
-- Precedence: vendor override > category rule > global. Latest effective_from <= now wins.
create function resolve_commission_bps(p_vendor bigint, p_category bigint) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select rate_bps from commission_rules where scope = 'vendor' and vendor_id = p_vendor
       and effective_from <= now() order by effective_from desc, id desc limit 1),
    (select rate_bps from commission_rules where scope = 'category' and category_id = p_category
       and effective_from <= now() order by effective_from desc, id desc limit 1),
    (select rate_bps from commission_rules where scope = 'global'
       and effective_from <= now() order by effective_from desc, id desc limit 1),
    1000) -- fallback 10% if admin has not configured anything
$$;

-- Active zone covering a location or any of its ancestors (e.g. a district-wide zone).
create function zone_for_location(p_location bigint) returns bigint
language sql stable security definer set search_path = public as $$
  with recursive chain as (
    select id, parent_id, 0 as depth from locations where id = p_location
    union all
    select l.id, l.parent_id, c.depth + 1 from locations l join chain c on l.id = c.parent_id
  )
  select z.id from delivery_zones z
  join delivery_zone_locations zl on zl.zone_id = z.id
  join chain c on c.id = zl.location_id
  where z.status = 'active'
  order by c.depth asc limit 1
$$;

-- ---------- Checkout preview (what the buyer sees before confirming) ----------
create function checkout_preview(p_address bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_loc bigint; v_zone bigint; z delivery_zones; v_vendors int; v_products int; v_fee int;
begin
  select location_id into v_loc from addresses where id = p_address and user_id = auth.uid();
  if v_loc is null then raise exception 'address not found'; end if;

  select coalesce(sum(coalesce(pv.price_mwk, p.price_mwk) * ci.quantity), 0)::int,
         count(distinct p.vendor_id)::int
    into v_products, v_vendors
  from cart_items ci
  join product_variants pv on pv.id = ci.variant_id
  join products p on p.id = pv.product_id
  where ci.user_id = auth.uid();

  v_zone := zone_for_location(v_loc);
  if v_zone is null then
    return jsonb_build_object('deliverable', false, 'products_total_mwk', v_products,
      'message', 'Delivery is not yet available to this address. Your cart is saved.');
  end if;
  select * into z from delivery_zones where id = v_zone;
  v_fee := z.delivery_fee_mwk + z.extra_pickup_fee_mwk * greatest(v_vendors - 1, 0);
  return jsonb_build_object('deliverable', true, 'zone', z.name, 'vendors', v_vendors,
    'products_total_mwk', v_products, 'delivery_fee_mwk', v_fee,
    'grand_total_mwk', v_products + v_fee);
end $$;

-- ---------- Place order ----------
-- Reads the caller's cart server-side; never trusts client-supplied prices.
-- Mobile money orders start 'pending_payment' (confirmed only by verified gateway callback, Stage 2).
-- COD orders go straight to 'placed'.
create function place_order(p_address bigint, p_method payment_method) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_loc bigint; v_zone bigint; z delivery_zones;
  v_order bigint; v_vendors int; v_products int := 0; v_fee int;
  r record; v_vo bigint; v_comm_bps int; v_comm int; v_sub int; v_price int;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from cart_items where user_id = v_uid) then raise exception 'cart is empty'; end if;

  select location_id into v_loc from addresses where id = p_address and user_id = v_uid;
  if v_loc is null then raise exception 'address not found'; end if;
  v_zone := zone_for_location(v_loc);
  if v_zone is null then raise exception 'delivery not available to this address'; end if;
  select * into z from delivery_zones where id = v_zone;

  -- Lock variant rows to prevent overselling, then validate everything.
  for r in
    select ci.variant_id, ci.quantity, pv.stock, p.status pstatus, v.status vstatus
    from cart_items ci
    join product_variants pv on pv.id = ci.variant_id
    join products p on p.id = pv.product_id
    join vendors v on v.id = p.vendor_id
    where ci.user_id = v_uid
    order by ci.variant_id
    for update of pv
  loop
    if r.pstatus <> 'active' or r.vstatus <> 'approved' then
      raise exception 'an item in your cart is no longer available';
    end if;
    if r.stock < r.quantity then
      raise exception 'insufficient stock for an item in your cart';
    end if;
  end loop;

  select count(distinct p.vendor_id) into v_vendors
  from cart_items ci join product_variants pv on pv.id = ci.variant_id
  join products p on p.id = pv.product_id where ci.user_id = v_uid;
  v_fee := z.delivery_fee_mwk + z.extra_pickup_fee_mwk * greatest(v_vendors - 1, 0);

  insert into orders(buyer_id, address_id, zone_id, payment_method, status,
                     products_total_mwk, delivery_fee_mwk, grand_total_mwk)
  values (v_uid, p_address, v_zone, p_method,
          case when p_method = 'cod' then 'placed' else 'pending_payment' end::master_order_status,
          0, v_fee, v_fee)
  returning id into v_order;

  -- One fulfilment order per vendor, each with independent commission.
  for r in
    select p.vendor_id, min(p.category_id) as category_id
    from cart_items ci join product_variants pv on pv.id = ci.variant_id
    join products p on p.id = pv.product_id where ci.user_id = v_uid
    group by p.vendor_id order by p.vendor_id
  loop
    insert into vendor_orders(order_id, vendor_id, subtotal_mwk, commission_rate_bps, commission_mwk, net_vendor_mwk)
    values (v_order, r.vendor_id, 0, 0, 0, 0) returning id into v_vo;

    v_sub := 0;
    declare it record; begin
      for it in
        select pv.id vid, pv.name vname, p.name pname, p.category_id cat,
               coalesce(pv.price_mwk, p.price_mwk) price, ci.quantity qty
        from cart_items ci join product_variants pv on pv.id = ci.variant_id
        join products p on p.id = pv.product_id
        where ci.user_id = v_uid and p.vendor_id = r.vendor_id
      loop
        insert into order_items(vendor_order_id, variant_id, product_name, variant_name,
                                unit_price_mwk, quantity, line_total_mwk)
        values (v_vo, it.vid, it.pname, it.vname, it.price, it.qty, it.price * it.qty);
        update product_variants set stock = stock - it.qty where id = it.vid;
        v_sub := v_sub + it.price * it.qty;
      end loop;
    end;

    -- Commission rate resolved per vendor; category rule applies when all items share one category.
    v_comm_bps := resolve_commission_bps(r.vendor_id, r.category_id);
    v_comm := (v_sub::bigint * v_comm_bps / 10000)::int;  -- floor; remainder stays with the vendor
    update vendor_orders set subtotal_mwk = v_sub, commission_rate_bps = v_comm_bps,
      commission_mwk = v_comm, net_vendor_mwk = v_sub - v_comm where id = v_vo;
    v_products := v_products + v_sub;
  end loop;

  update orders set products_total_mwk = v_products, grand_total_mwk = v_products + v_fee where id = v_order;
  delete from cart_items where user_id = v_uid;

  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (v_uid, 'order_placed', 'order', v_order::text,
          jsonb_build_object('method', p_method, 'total', v_products + v_fee));
  return v_order;
end $$;

-- ---------- Vendor order transitions ----------
create function vendor_update_order(p_vendor_order bigint, p_status vendor_order_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare vo vendor_orders; allowed boolean;
begin
  select * into vo from vendor_orders where id = p_vendor_order for update;
  if vo.id is null or not owns_vendor(vo.vendor_id) then raise exception 'forbidden'; end if;
  allowed := (vo.status, p_status) in (
    ('awaiting_vendor','accepted'), ('awaiting_vendor','rejected'),
    ('accepted','preparing'), ('preparing','ready_for_pickup'));
  if not allowed then raise exception 'invalid transition % -> %', vo.status, p_status; end if;
  if p_status = 'rejected' then
    if coalesce(trim(p_reason), '') = '' then raise exception 'a rejection reason is required'; end if;
    -- Return stock. Refund of any captured payment is handled by the Stage 2 refund workflow.
    update product_variants pv set stock = pv.stock + oi.quantity
      from order_items oi where oi.vendor_order_id = vo.id and oi.variant_id = pv.id;
  end if;
  update vendor_orders set status = p_status,
    rejection_reason = case when p_status = 'rejected' then p_reason else rejection_reason end,
    updated_at = now() where id = vo.id;
  insert into audit_log(actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'vendor_order_status', 'vendor_order', vo.id::text,
          jsonb_build_object('from', vo.status, 'to', p_status));
end $$;

-- Buyer confirms receipt (delivered -> confirmed).
create function buyer_confirm_receipt(p_vendor_order bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  update vendor_orders vo set status = 'confirmed', updated_at = now()
  from orders o
  where vo.id = p_vendor_order and o.id = vo.order_id and o.buyer_id = auth.uid()
    and vo.status = 'delivered';
  if not found then raise exception 'cannot confirm this order'; end if;
  insert into audit_log(actor_id, action, entity, entity_id)
  values (auth.uid(), 'buyer_confirmed_receipt', 'vendor_order', p_vendor_order::text);
end $$;

-- Lock down: only authenticated users may call these.
revoke all on function place_order, checkout_preview, vendor_update_order, buyer_confirm_receipt,
  grant_buyer_role, admin_set_vendor_status, resolve_commission_bps, zone_for_location from public;
grant execute on function place_order, checkout_preview, vendor_update_order, buyer_confirm_receipt,
  grant_buyer_role, admin_set_vendor_status to authenticated;
