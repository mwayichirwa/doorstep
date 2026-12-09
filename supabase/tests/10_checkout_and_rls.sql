-- Runs against a fresh database after migrations. Any failed assert aborts with an error.
\set ON_ERROR_STOP on

create function t_assert(cond boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'ASSERT FAILED: %', msg; end if; end $$;

create function t_as(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u::text, false);
  perform set_config('request.jwt.claim.role', 'authenticated', false);
end $$;

-- Fixture (as superuser)
insert into auth.users(id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1','{"full_name":"Buyer","phone":"+265991000001"}'),  -- buyer
  ('00000000-0000-0000-0000-0000000000a1','{"full_name":"Owner A","phone":"+265991000002"}'),  -- vendor A owner
  ('00000000-0000-0000-0000-0000000000a2','{"full_name":"Owner B","phone":"+265991000003"}'),  -- vendor B owner
  ('00000000-0000-0000-0000-0000000000ad','{"full_name":"Admin","phone":"+265991000004"}'),  -- admin
  ('00000000-0000-0000-0000-0000000000a3','{"full_name":"Rider","phone":"+265991000005"}');  -- rider
insert into user_roles(user_id, role) values ('00000000-0000-0000-0000-0000000000ad','admin');

insert into locations(id, parent_id, kind, name) overriding system value values
  (1,null,'region','Central'),(2,1,'district','Lilongwe'),(3,2,'city','Lilongwe City'),
  (4,null,'region','Northern'),(5,4,'district','Mzimba'),(6,5,'city','Mzuzu');
insert into delivery_zones(id,name,status,delivery_fee_mwk,extra_pickup_fee_mwk) overriding system value values
  (1,'Lilongwe district','active',3000,1000),(2,'Mzimba','suspended',5000,0);
insert into delivery_zone_locations values (1,2),(2,5);  -- zone 1 covers the whole Lilongwe district
insert into categories(id,name,slug) overriding system value values (1,'Food','food'),(2,'Phones','phones');

insert into vendors(id,owner_id,shop_name,slug,status) overriding system value values
  (1,'00000000-0000-0000-0000-0000000000a1','Shop A','shop-a','approved'),
  (2,'00000000-0000-0000-0000-0000000000a2','Shop B','shop-b','approved'),
  (4,'00000000-0000-0000-0000-0000000000a1','Shop A2','shop-a2','pending');
insert into products(id,vendor_id,category_id,name,price_mwk,status) overriding system value values
  (1,1,1,'Rice 5kg',10000,'active'),(2,2,2,'Phone case',2500,'active');
insert into product_variants(id,product_id,name,stock) overriding system value values
  (1,1,'default',10),(2,2,'default',3);

-- Commission: global 10%, category Phones 15%, vendor B override 5% (override must win)
insert into commission_rules(scope,rate_bps) values ('global',1000);
insert into commission_rules(scope,category_id,rate_bps) values ('category',2,1500);
insert into commission_rules(scope,vendor_id,rate_bps) values ('vendor',2,500);

insert into addresses(id,user_id,location_id,line,phone) overriding system value values
  (1,'00000000-0000-0000-0000-0000000000b1',3,'Area 3','+265991000001'),  -- Lilongwe City: deliverable
  (2,'00000000-0000-0000-0000-0000000000b1',6,'Mzuzu CBD','+265991000001'); -- Mzuzu: zone suspended
select setval(pg_get_serial_sequence('addresses', 'id'), (select max(id) from addresses));

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function checkout_preview(bigint), place_order(bigint, payment_method),
  vendor_update_order(bigint, vendor_order_status, text), admin_set_vendor_status(bigint, verification_status, text),
  rider_apply(bigint, text, text), admin_set_rider_status(uuid, verification_status, text),
  admin_set_payment_provider_enabled(payment_method, boolean),
  rider_set_availability(boolean), rider_update_delivery(bigint, delivery_assignment_status, integer),
  rider_delivery_details(bigint), buyer_confirm_receipt(bigint), admin_assign_delivery(bigint, uuid),
  admin_save_delivery_zone(bigint, text, zone_status, integer, integer, integer, bigint[]),
  admin_reconcile_cod(bigint, cod_status, text), admin_update_complaint(bigint, complaint_status, text),
  admin_reconcile_ledger(bigint, text, text), mark_notification_read(bigint),
  submit_complaint(bigint, bigint, bigint, text, text)
  to authenticated;

-- ===== Buyer flow =====
select t_assert((select count(*) from location_descendants(2)) = 2,
  'location filters include the selected district and its city');
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000b1');

insert into cart_items values ('00000000-0000-0000-0000-0000000000b1',1,2),
                              ('00000000-0000-0000-0000-0000000000b1',2,1);

select t_assert((checkout_preview(2)->>'deliverable')::boolean = false, 'suspended zone is not deliverable');
select t_assert((checkout_preview(1)->>'delivery_fee_mwk')::int = 4000, 'fee = 3000 + 1000 for 2nd vendor');
select t_assert((checkout_preview(1)->>'grand_total_mwk')::int = 26500, 'grand total 20000+2500+4000');

do $$ begin
  begin perform place_order(1, 'airtel_money'); raise exception 'unconfigured mobile checkout was allowed';
  exception when others then
    if sqlerrm = 'unconfigured mobile checkout was allowed' then raise; end if;
    if sqlerrm not like 'mobile-money checkout is not configured%' then raise; end if;
  end;
end $$;
reset role;
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000ad');
select admin_set_payment_provider_enabled('airtel_money', true);
reset role;
select t_assert((select checkout_enabled from payment_provider_config where method = 'airtel_money'),
  'administrator can enable provider checkout through the audited function');
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000b1');

do $$ begin
  begin perform place_order(2, 'cod'); raise exception 'should have failed';
  exception when others then
    if sqlerrm not like 'delivery not available%' then raise; end if; end;
end $$;

select place_order(1, 'airtel_money') as order_id \gset

reset role;
select t_assert((select status from orders where id = :order_id) = 'pending_payment',
  'mobile money order must not start as paid/placed');
select t_assert((select grand_total_mwk from orders where id = :order_id) = 26500, 'order total');
select t_assert((select subtotal_mwk from vendor_orders where vendor_id = 1) = 20000, 'vendor A subtotal');
select t_assert((select commission_mwk from vendor_orders where vendor_id = 1) = 2000, 'vendor A 10% global');
select t_assert((select net_vendor_mwk from vendor_orders where vendor_id = 1) = 18000, 'vendor A net');
select t_assert((select commission_rate_bps from vendor_orders where vendor_id = 2) = 500, 'vendor override beats category');
select t_assert((select commission_mwk from vendor_orders where vendor_id = 2) = 125, 'vendor B 5% of 2500');
select t_assert((select stock from product_variants where id = 1) = 8, 'stock decremented');
select t_assert((select count(*) from cart_items) = 0, 'cart cleared');
select t_assert((select count(*) from vendor_orders where order_id = :order_id) = 2, 'one fulfilment order per vendor');
select t_assert((select sum(delivery_fee_mwk) from vendor_orders where order_id = :order_id) = 4000,
  'seller delivery fee allocations equal the master order delivery fee');
select t_assert((select status from payment_transactions where order_id = :order_id) = 'pending',
  'mobile money transaction starts pending');
select t_assert((select gateway_reference from payment_transactions where order_id = :order_id)
  = (select reference from orders where id = :order_id), 'order reference is the payment transaction reference');

-- ===== RLS isolation =====
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000a1');
select t_assert((select count(*) from vendor_orders) = 1, 'vendor A sees only own fulfilment order');
select t_assert((select count(*) from order_items) = 1, 'vendor A sees only own items');
select t_assert((select count(*) from orders) = 0, 'vendor cannot read master order');

select t_as('00000000-0000-0000-0000-0000000000b1');
select t_assert((select count(*) from vendor_orders) = 2, 'buyer sees both fulfilment orders');
select t_assert((select count(*) from commission_rules) = 0, 'buyer cannot read commission config');
select t_assert((select count(*) from payment_provider_config) = 0, 'buyer cannot read provider configuration');

-- A vendor cannot fulfil a mobile-money order before server-side verification.
select t_as('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  begin
    perform vendor_update_order((select id from vendor_orders where vendor_id = 1), 'accepted');
    raise exception 'unverified mobile payment was accepted';
  exception when others then
    if sqlerrm = 'unverified mobile payment was accepted' then raise; end if;
  end;
end $$;

-- Only a service-role invocation may verify a signed/normalized payment event.
reset role;
set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
select process_verified_payment('airtel_money', 'evt-1',
  (select reference from orders where id = :order_id), 'airtel-ref-1', 'succeeded', 26500, 200);
select t_assert((select status from payment_transactions where order_id = :order_id) = 'succeeded',
  'verified provider event marks the payment successful');
select t_assert((select status from orders where id = :order_id) = 'placed',
  'verified provider event enables vendor fulfilment');
select t_assert((select count(*) from financial_ledger where order_id = :order_id
  and entry_type = 'payment_processing_fee' and amount_mwk = 200) = 1,
  'payment processing charges are recorded separately');
select t_assert(process_verified_payment('airtel_money', 'evt-1',
  (select reference from orders where id = :order_id), 'airtel-ref-1', 'succeeded', 26500, 200) = false,
  'duplicate provider events are idempotent');
reset role;

-- Direct writes to orders are blocked
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  begin update orders set status = 'completed';
    if found then raise exception 'buyer updated an order'; end if;
  exception when insufficient_privilege then null; end;
end $$;
select t_assert((select status from orders limit 1) = 'pending_payment', 'order status unchanged by buyer');

-- Vendor B cannot touch vendor A's order
select t_as('00000000-0000-0000-0000-0000000000a2');
do $$ declare id1 bigint; begin
  select vo.id into id1 from vendor_orders vo where vo.vendor_id = 1;  -- invisible under RLS
  if id1 is not null then raise exception 'vendor B can see vendor A order'; end if;
  begin perform vendor_update_order((select min(id) from vendor_orders where false), 'accepted');
  exception when others then null; end;
end $$;

-- Owner cannot self-approve
select t_as('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  begin update vendors set status = 'approved' where id = 4; raise exception 'self-approve allowed';
  exception when others then if sqlerrm = 'self-approve allowed' then raise; end if; end;
end $$;

-- ===== Vendor transitions and stock return on rejection =====
select vendor_update_order((select id from vendor_orders where vendor_id = 1), 'accepted');
do $$ begin
  begin perform vendor_update_order((select id from vendor_orders where vendor_id = 1), 'delivered');
    raise exception 'illegal transition allowed';
  exception when others then if sqlerrm = 'illegal transition allowed' then raise; end if; end;
end $$;

select t_as('00000000-0000-0000-0000-0000000000a2');
do $$ begin
  begin perform vendor_update_order((select id from vendor_orders where vendor_id = 2), 'rejected');
    raise exception 'rejection without reason allowed';
  exception when others then if sqlerrm = 'rejection without reason allowed' then raise; end if; end;
end $$;
select vendor_update_order((select id from vendor_orders where vendor_id = 2), 'rejected', 'Out of stock');
reset role;
select t_assert((select stock from product_variants where id = 2) = 3, 'rejected order returns stock');

-- ===== Rider approval, automatic assignment and delivery tracking =====
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000a3');
select rider_apply(3, '00000000-0000-0000-0000-0000000000a3/id.pdf', 'Bicycle MW-123');
reset role;
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000ad');
select admin_set_rider_status('00000000-0000-0000-0000-0000000000a3', 'approved');
reset role;
select t_assert(exists(select 1 from user_roles where user_id='00000000-0000-0000-0000-0000000000a3' and role='rider'),
  'rider approval grants the rider role');
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000a3');
select rider_set_availability(true);
reset role;
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000a1');
select vendor_update_order((select id from vendor_orders where vendor_id = 1), 'preparing');
select vendor_update_order((select id from vendor_orders where vendor_id = 1), 'ready_for_pickup');
reset role;
select t_assert((select status from delivery_assignments
  where vendor_order_id = (select id from vendor_orders where vendor_id = 1)) = 'offered',
  'ready seller orders are automatically offered to an available rider');
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000a3');
select rider_update_delivery((select id from delivery_assignments limit 1), 'accepted');
select rider_update_delivery((select id from delivery_assignments limit 1), 'picked_up');
select rider_update_delivery((select id from delivery_assignments limit 1), 'in_transit');
select rider_update_delivery((select id from delivery_assignments limit 1), 'delivered');
reset role;
select t_assert(exists(select 1 from user_notifications where recipient_id='00000000-0000-0000-0000-0000000000b1'
  and title = 'Delivery update'), 'customer receives delivery progress notifications');
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000b1');
select buyer_confirm_receipt((select id from vendor_orders where vendor_id = 1));
reset role;
select t_assert((select status from orders where id = :order_id) = 'completed',
  'master order completes after customer confirms the delivered seller order');

-- ===== Cash-on-delivery collection and remittance =====
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000b1');
insert into cart_items values ('00000000-0000-0000-0000-0000000000b1', 1, 1);
select place_order(1, 'cod') as cod_order_id \gset
reset role;
select t_assert((select count(*) from payment_transactions where order_id = :cod_order_id) = 0,
  'cash-on-delivery uses its own collection record');
select t_assert((select amount_due_mwk from cod_collections
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)) = 13000,
  'COD due amount includes product subtotal and allocated delivery fee');
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000a1');
select vendor_update_order((select id from vendor_orders where order_id = :cod_order_id), 'accepted');
select vendor_update_order((select id from vendor_orders where order_id = :cod_order_id), 'preparing');
select vendor_update_order((select id from vendor_orders where order_id = :cod_order_id), 'ready_for_pickup');
reset role;
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000a3');
select rider_update_delivery((select id from delivery_assignments
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)), 'accepted');
select rider_update_delivery((select id from delivery_assignments
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)), 'picked_up');
select rider_update_delivery((select id from delivery_assignments
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)), 'in_transit');
select rider_update_delivery((select id from delivery_assignments
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)), 'delivered', 13000);
reset role;
select t_assert((select status from cod_collections
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)) = 'collected',
  'rider collection is recorded against the assigned seller order');
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000ad');
select admin_reconcile_cod((select id from cod_collections
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)), 'remitted', 'Rider remittance');
select admin_reconcile_cod((select id from cod_collections
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)), 'reconciled', 'Cash verified');
reset role;
select t_assert((select status from cod_collections
  where vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)) = 'reconciled',
  'administrator can reconcile remitted COD');
select t_assert(exists(select 1 from cod_reconciliation_events e join cod_collections c on c.id = e.collection_id
  where c.vendor_order_id = (select id from vendor_orders where order_id = :cod_order_id)),
  'COD reconciliation history is append-only and retained');

-- ===== Admin approval grants vendor role, audit written, audit immutable =====
insert into vendors(id,owner_id,shop_name,slug,status) overriding system value values
  (3,'00000000-0000-0000-0000-0000000000b1','Buyer Shop','buyer-shop','pending');
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000ad');
select admin_set_vendor_status(3, 'approved');
reset role;
select t_assert(exists(select 1 from user_roles where user_id='00000000-0000-0000-0000-0000000000b1' and role='vendor'),
  'approval grants vendor role');
select t_assert((select count(*) from audit_log where action='vendor_status_changed') = 1, 'audit entry written');
do $$ begin
  begin delete from audit_log; raise exception 'audit delete allowed';
  exception when others then if sqlerrm = 'audit delete allowed' then raise; end if; end;
end $$;

-- ===== Account location management preserves order address snapshots =====
set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000b1');
select save_delivery_address(1, 'Updated Home', 'home', 3, 'Updated Area 3', '+265991000001', null, true)
  as replacement_address_id \gset
reset role;
select t_assert((select line from addresses where id = 1) = 'Area 3',
  'editing an address used by orders preserves its historical delivery details');
select t_assert(not (select is_active from addresses where id = 1),
  'editing an order-linked address archives the old row');
select t_assert((select is_default from addresses where id = :replacement_address_id),
  'the replacement address becomes the default');
select t_assert(exists(select 1 from orders where address_id = 1),
  'historical orders retain their original address reference');

set role authenticated;
select t_as('00000000-0000-0000-0000-0000000000b1');
update addresses set line = 'Direct update should be denied' where id = :replacement_address_id;
select archive_delivery_address(:replacement_address_id);
reset role;
select t_assert((select line from addresses where id = :replacement_address_id) = 'Updated Area 3',
  'addresses cannot be edited directly outside the Account RPC');
select t_assert((select id from addresses where user_id = '00000000-0000-0000-0000-0000000000b1'
  and is_active and is_default) = 2,
  'archiving the default selects another active saved address');

select 'ALL DB TESTS PASSED' as result;
