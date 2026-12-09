-- Row-level security. Default deny: every table has RLS on; only listed policies grant access.

alter table locations enable row level security;
alter table profiles enable row level security;
alter table user_roles enable row level security;
alter table delivery_zones enable row level security;
alter table delivery_zone_locations enable row level security;
alter table addresses enable row level security;
alter table vendors enable row level security;
alter table vendor_documents enable row level security;
alter table categories enable row level security;
alter table products enable row level security;
alter table product_variants enable row level security;
alter table cart_items enable row level security;
alter table commission_rules enable row level security;
alter table orders enable row level security;
alter table vendor_orders enable row level security;
alter table order_items enable row level security;
alter table audit_log enable row level security;

create function owns_vendor(v bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from vendors where id = v and owner_id = auth.uid());
$$;

-- Public reference data
create policy locations_read on locations for select using (true);
create policy categories_read on categories for select using (true);
create policy zones_read on delivery_zones for select using (true);
create policy zone_locs_read on delivery_zone_locations for select using (true);
create policy locations_admin on locations for all using (has_role('admin')) with check (has_role('admin'));
create policy categories_admin on categories for all using (has_role('admin')) with check (has_role('admin'));
create policy zones_admin on delivery_zones for all using (has_role('admin')) with check (has_role('admin'));
create policy zone_locs_admin on delivery_zone_locations for all using (has_role('admin')) with check (has_role('admin'));

-- Profiles: own row, or admin
create policy profiles_self on profiles for select using (id = auth.uid() or has_role('admin'));
create policy profiles_insert on profiles for insert with check (id = auth.uid());
create policy profiles_update on profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Roles: users read their own. Writes happen only through server functions (no insert policy).
-- Self-service signup grants 'buyer' via grant_buyer_role(); vendor/rider/admin are granted by admin approval.
create policy roles_read on user_roles for select using (user_id = auth.uid() or has_role('admin'));

create policy addresses_own on addresses for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Vendors: public sees approved shops; owner sees and edits own; admin sees all.
-- Owners cannot change status/is_featured/rejection_reason (enforced by trigger below).
create policy vendors_public on vendors for select using (status = 'approved');
create policy vendors_owner_read on vendors for select using (owner_id = auth.uid());
create policy vendors_owner_insert on vendors for insert
  with check (owner_id = auth.uid() and status in ('draft','pending'));
create policy vendors_owner_update on vendors for update
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy vendors_admin on vendors for all using (has_role('admin')) with check (has_role('admin'));

create function vendors_guard_owner_fields() returns trigger language plpgsql as $$
begin
  if has_role('admin') or auth.uid() is null then return new; end if;
  if new.is_featured is distinct from old.is_featured
     or new.rejection_reason is distinct from old.rejection_reason then
    raise exception 'not allowed to change restricted vendor fields';
  end if;
  -- Owners may only move draft/rejected -> pending (submit for review).
  if new.status is distinct from old.status
     and not (old.status in ('draft','rejected') and new.status = 'pending') then
    raise exception 'invalid vendor status change';
  end if;
  return new;
end $$;
create trigger vendors_guard before update on vendors
  for each row execute function vendors_guard_owner_fields();

create policy vdocs_owner on vendor_documents for all
  using (owns_vendor(vendor_id)) with check (owns_vendor(vendor_id));
create policy vdocs_admin on vendor_documents for select using (has_role('admin'));

-- Products: public sees active products of approved shops; owner manages own.
create policy products_public on products for select using (
  status = 'active' and exists (select 1 from vendors v where v.id = vendor_id and v.status = 'approved'));
create policy products_owner on products for all
  using (owns_vendor(vendor_id)) with check (owns_vendor(vendor_id));
create policy products_admin on products for all using (has_role('admin')) with check (has_role('admin'));

create policy variants_public on product_variants for select using (
  exists (select 1 from products p join vendors v on v.id = p.vendor_id
          where p.id = product_id and p.status = 'active' and v.status = 'approved'));
create policy variants_owner on product_variants for all
  using (exists (select 1 from products p where p.id = product_id and owns_vendor(p.vendor_id)))
  with check (exists (select 1 from products p where p.id = product_id and owns_vendor(p.vendor_id)));
create policy variants_admin on product_variants for all using (has_role('admin')) with check (has_role('admin'));

create policy cart_own on cart_items for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Revenue config: admin only to read/write via UI. Buyers/vendors see computed charges via functions.
create policy commission_admin on commission_rules for all using (has_role('admin')) with check (has_role('admin'));

-- Orders: buyer sees own master order; no direct writes (place_order() is the only writer).
create policy orders_buyer on orders for select using (buyer_id = auth.uid());
create policy orders_admin on orders for select using (has_role('admin'));

-- Vendor orders: buyer sees theirs, each vendor sees ONLY their own, admin sees all.
create policy vorders_buyer on vendor_orders for select using (
  exists (select 1 from orders o where o.id = order_id and o.buyer_id = auth.uid()));
create policy vorders_vendor on vendor_orders for select using (owns_vendor(vendor_id));
create policy vorders_admin on vendor_orders for select using (has_role('admin'));

create policy oitems_buyer on order_items for select using (
  exists (select 1 from vendor_orders vo join orders o on o.id = vo.order_id
          where vo.id = vendor_order_id and o.buyer_id = auth.uid()));
create policy oitems_vendor on order_items for select using (
  exists (select 1 from vendor_orders vo where vo.id = vendor_order_id and owns_vendor(vo.vendor_id)));
create policy oitems_admin on order_items for select using (has_role('admin'));

create policy audit_admin on audit_log for select using (has_role('admin'));
