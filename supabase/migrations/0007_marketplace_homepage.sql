insert into categories(name, slug) values
  ('Groceries', 'groceries'),
  ('Electronics', 'electronics'),
  ('Fashion', 'fashion'),
  ('Home & Living', 'home-living'),
  ('Health & Beauty', 'health-beauty'),
  ('Phones & Accessories', 'phones-accessories'),
  ('Shoes & Bags', 'shoes-bags'),
  ('Books & Stationery', 'books-stationery'),
  ('Agriculture', 'agriculture'),
  ('Health & Wellness', 'health-wellness'),
  ('Furniture', 'furniture'),
  ('Other Products', 'other-products')
on conflict (slug) do nothing;

create table wishlist_items (
  user_id uuid not null references profiles(id) on delete cascade,
  product_id bigint not null references products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

alter table wishlist_items enable row level security;
create policy wishlist_read_own on wishlist_items for select
  using (user_id = auth.uid());
create policy wishlist_add_own on wishlist_items for insert
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from products p
      join vendors v on v.id = p.vendor_id
      where p.id = product_id and p.status = 'active' and v.status = 'approved'
    )
  );
create policy wishlist_remove_own on wishlist_items for delete
  using (user_id = auth.uid());

grant select, insert, delete on wishlist_items to authenticated;
