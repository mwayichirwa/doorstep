-- DOORSTEP Stage 1: core schema. All money is integer MWK (kwacha, no decimals).
-- Commission rates are integer basis points (100 bps = 1%).

create extension if not exists pgcrypto;

-- ---------- Enums ----------
create type app_role as enum ('buyer', 'vendor', 'rider', 'admin');
create type verification_status as enum ('draft', 'pending', 'approved', 'rejected', 'suspended');
create type location_kind as enum ('region', 'district', 'city', 'trading_centre', 'campus', 'neighbourhood');
create type zone_status as enum ('active', 'suspended');
create type product_status as enum ('draft', 'active', 'out_of_stock', 'archived');
create type payment_method as enum ('cod', 'airtel_money', 'tnm_mpamba');
create type master_order_status as enum ('pending_payment', 'placed', 'partially_fulfilled', 'completed', 'cancelled');
create type vendor_order_status as enum (
  'awaiting_vendor', 'accepted', 'rejected', 'preparing', 'ready_for_pickup',
  'picked_up', 'delivered', 'confirmed', 'cancelled');
create type commission_scope as enum ('global', 'category', 'vendor');

-- ---------- Locations ----------
create table locations (
  id bigint generated always as identity primary key,
  parent_id bigint references locations(id),
  kind location_kind not null,
  name text not null,
  unique (parent_id, name)
);
create index on locations(parent_id);

-- ---------- Identity ----------
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone text unique,
  location_id bigint references locations(id),
  created_at timestamptz not null default now()
);

-- A user may hold several roles.
create table user_roles (
  user_id uuid not null references profiles(id) on delete cascade,
  role app_role not null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create function has_role(r app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_roles where user_id = auth.uid() and role = r);
$$;

-- ---------- Delivery zones ----------
create table delivery_zones (
  id bigint generated always as identity primary key,
  name text not null unique,
  status zone_status not null default 'suspended',
  delivery_fee_mwk integer not null check (delivery_fee_mwk >= 0),
  extra_pickup_fee_mwk integer not null default 0 check (extra_pickup_fee_mwk >= 0)
);
-- Which locations a zone covers.
create table delivery_zone_locations (
  zone_id bigint not null references delivery_zones(id) on delete cascade,
  location_id bigint not null references locations(id),
  primary key (zone_id, location_id)
);

create table addresses (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  label text,
  location_id bigint not null references locations(id),
  line text not null,
  phone text not null,
  created_at timestamptz not null default now()
);

-- ---------- Vendors ----------
create table vendors (
  id bigint generated always as identity primary key,
  owner_id uuid not null references profiles(id),
  shop_name text not null,
  slug text not null unique,
  description text,
  location_id bigint references locations(id),
  status verification_status not null default 'draft',
  rejection_reason text,
  is_featured boolean not null default false,
  created_at timestamptz not null default now()
);
create index on vendors(owner_id);

-- Verification documents live in a private storage bucket; only the path is stored.
create table vendor_documents (
  id bigint generated always as identity primary key,
  vendor_id bigint not null references vendors(id) on delete cascade,
  doc_type text not null,
  storage_path text not null,
  uploaded_at timestamptz not null default now()
);

-- ---------- Catalogue ----------
create table categories (
  id bigint generated always as identity primary key,
  parent_id bigint references categories(id),
  name text not null,
  slug text not null unique
);

create table products (
  id bigint generated always as identity primary key,
  vendor_id bigint not null references vendors(id),
  category_id bigint references categories(id),
  name text not null,
  description text,
  price_mwk integer not null check (price_mwk > 0),
  image_urls text[] not null default '{}',
  status product_status not null default 'draft',
  is_featured boolean not null default false,
  search tsvector generated always as
    (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(description,''))) stored,
  created_at timestamptz not null default now()
);
create index on products using gin (search);
create index on products(vendor_id);
create index on products(category_id);
create index on products(price_mwk);

create table product_variants (
  id bigint generated always as identity primary key,
  product_id bigint not null references products(id) on delete cascade,
  name text not null,
  price_mwk integer check (price_mwk is null or price_mwk > 0), -- null = use product price
  stock integer not null default 0 check (stock >= 0),
  unique (product_id, name)
);

-- ---------- Cart ----------
create table cart_items (
  user_id uuid not null references profiles(id) on delete cascade,
  variant_id bigint not null references product_variants(id) on delete cascade,
  quantity integer not null check (quantity > 0 and quantity <= 100),
  primary key (user_id, variant_id)
);

-- ---------- Revenue configuration (versioned; applies to future orders only) ----------
create table commission_rules (
  id bigint generated always as identity primary key,
  scope commission_scope not null,
  category_id bigint references categories(id),
  vendor_id bigint references vendors(id),
  rate_bps integer not null check (rate_bps between 0 and 10000),
  effective_from timestamptz not null default now(),
  created_by uuid references profiles(id),
  check ((scope = 'global' and category_id is null and vendor_id is null)
      or (scope = 'category' and category_id is not null and vendor_id is null)
      or (scope = 'vendor' and vendor_id is not null and category_id is null))
);
create index on commission_rules(scope, effective_from desc);

-- ---------- Orders ----------
create table orders (
  id bigint generated always as identity primary key,
  reference text not null unique default ('DS-' || upper(encode(gen_random_bytes(5), 'hex'))),
  buyer_id uuid not null references profiles(id),
  address_id bigint not null references addresses(id),
  zone_id bigint not null references delivery_zones(id),
  payment_method payment_method not null,
  status master_order_status not null,
  products_total_mwk integer not null check (products_total_mwk >= 0),
  delivery_fee_mwk integer not null check (delivery_fee_mwk >= 0),
  grand_total_mwk integer not null check (grand_total_mwk >= 0),
  created_at timestamptz not null default now(),
  check (grand_total_mwk = products_total_mwk + delivery_fee_mwk)
);
create index on orders(buyer_id);

create table vendor_orders (
  id bigint generated always as identity primary key,
  order_id bigint not null references orders(id),
  vendor_id bigint not null references vendors(id),
  status vendor_order_status not null default 'awaiting_vendor',
  subtotal_mwk integer not null check (subtotal_mwk >= 0),
  commission_rate_bps integer not null check (commission_rate_bps between 0 and 10000),
  commission_mwk integer not null check (commission_mwk >= 0),
  net_vendor_mwk integer not null check (net_vendor_mwk >= 0),
  rejection_reason text,
  updated_at timestamptz not null default now(),
  unique (order_id, vendor_id),
  check (net_vendor_mwk = subtotal_mwk - commission_mwk)
);
create index on vendor_orders(vendor_id);

-- Snapshot of name and price at purchase time.
create table order_items (
  id bigint generated always as identity primary key,
  vendor_order_id bigint not null references vendor_orders(id),
  variant_id bigint references product_variants(id),
  product_name text not null,
  variant_name text not null,
  unit_price_mwk integer not null check (unit_price_mwk > 0),
  quantity integer not null check (quantity > 0),
  line_total_mwk integer not null check (line_total_mwk = unit_price_mwk * quantity)
);

-- ---------- Audit log (append-only) ----------
create table audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create function audit_log_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_no_update before update or delete on audit_log
  for each row execute function audit_log_immutable();
