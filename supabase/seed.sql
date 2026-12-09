-- Starter data. Run after migrations (supabase db reset applies this automatically).
-- Locations are a starting set; admins extend the hierarchy from the admin area.
insert into locations(id, parent_id, kind, name) overriding system value values
  (1, null, 'region', 'Central'), (2, null, 'region', 'Northern'), (3, null, 'region', 'Southern'),
  (10, 1, 'district', 'Lilongwe'), (11, 2, 'district', 'Mzimba'), (12, 3, 'district', 'Blantyre'), (13, 3, 'district', 'Zomba'),
  (20, 10, 'city', 'Lilongwe City'), (21, 11, 'city', 'Mzuzu'), (22, 12, 'city', 'Blantyre City'), (23, 13, 'city', 'Zomba City'),
  (30, 20, 'neighbourhood', 'Area 3'), (31, 20, 'neighbourhood', 'Area 47'),
  (32, 20, 'campus', 'LUANAR Bunda Campus'), (33, 22, 'neighbourhood', 'Limbe');

-- Every district is represented from launch. Towns, campuses, trading centres
-- and neighbourhoods are ordinary child locations and can be extended by admins.
insert into locations(id, parent_id, kind, name) overriding system value values
  (40, 1, 'district', 'Dedza'), (41, 1, 'district', 'Dowa'), (42, 1, 'district', 'Kasungu'),
  (43, 1, 'district', 'Mchinji'), (44, 1, 'district', 'Nkhotakota'), (45, 1, 'district', 'Ntcheu'),
  (46, 1, 'district', 'Ntchisi'), (47, 1, 'district', 'Salima'),
  (48, 2, 'district', 'Chitipa'), (49, 2, 'district', 'Karonga'), (50, 2, 'district', 'Likoma'),
  (51, 2, 'district', 'Nkhata Bay'), (52, 2, 'district', 'Rumphi'),
  (53, 3, 'district', 'Balaka'), (54, 3, 'district', 'Chikwawa'), (55, 3, 'district', 'Chiradzulu'),
  (56, 3, 'district', 'Machinga'), (57, 3, 'district', 'Mangochi'), (58, 3, 'district', 'Mulanje'),
  (59, 3, 'district', 'Mwanza'), (60, 3, 'district', 'Neno'), (61, 3, 'district', 'Nsanje'),
  (62, 3, 'district', 'Thyolo'), (63, 3, 'district', 'Phalombe');

insert into locations(id, parent_id, kind, name) overriding system value values
  (100, 40, 'city', 'Dedza Town'), (101, 41, 'city', 'Dowa Town'), (102, 42, 'city', 'Kasungu Town'),
  (103, 43, 'city', 'Mchinji Town'), (104, 44, 'city', 'Nkhotakota Town'), (105, 45, 'city', 'Ntcheu Town'),
  (106, 46, 'city', 'Ntchisi Town'), (107, 47, 'city', 'Salima Town'),
  (108, 48, 'city', 'Chitipa Town'), (109, 49, 'city', 'Karonga Town'), (110, 50, 'city', 'Likoma Island'),
  (111, 51, 'city', 'Nkhata Bay Town'), (112, 52, 'city', 'Rumphi Town'),
  (113, 53, 'city', 'Balaka Town'), (114, 54, 'city', 'Chikwawa Town'), (115, 55, 'city', 'Chiradzulu Town'),
  (116, 56, 'city', 'Liwonde'), (117, 57, 'city', 'Mangochi Town'), (118, 58, 'city', 'Mulanje Town'),
  (119, 59, 'city', 'Mwanza Town'), (120, 60, 'city', 'Neno Town'), (121, 61, 'city', 'Nsanje Town'),
  (122, 62, 'city', 'Thyolo Town'), (123, 63, 'city', 'Phalombe Town'),
  (200, 10, 'trading_centre', 'Mitundu Trading Centre'), (201, 10, 'trading_centre', 'Namitete Trading Centre'),
  (202, 42, 'trading_centre', 'Jenda Trading Centre'), (203, 47, 'trading_centre', 'Chipoka Trading Centre'),
  (204, 49, 'trading_centre', 'Chitimba Trading Centre'), (205, 11, 'trading_centre', 'Euthini Trading Centre'),
  (206, 12, 'trading_centre', 'Lunzu Trading Centre'), (207, 54, 'trading_centre', 'Ngabu Trading Centre'),
  (208, 57, 'trading_centre', 'Monkey Bay Trading Centre'), (209, 58, 'trading_centre', 'Thuchila Trading Centre'),
  (300, 23, 'campus', 'University of Malawi - Chancellor College'), (301, 22, 'campus', 'Malawi University of Business and Applied Sciences'),
  (302, 21, 'campus', 'Mzuzu University'), (303, 122, 'campus', 'Malawi University of Science and Technology'),
  (304, 20, 'campus', 'Kamuzu University of Health Sciences - Lilongwe'), (305, 22, 'campus', 'Kamuzu University of Health Sciences - Blantyre'),
  (400, 20, 'neighbourhood', 'Area 1'), (401, 20, 'neighbourhood', 'Area 18'),
  (402, 22, 'neighbourhood', 'Namiwawa'), (403, 22, 'neighbourhood', 'Chilomoni'),
  (404, 23, 'neighbourhood', 'Chinamwali');
select setval(pg_get_serial_sequence('locations','id'), (select max(id) from locations));

insert into categories(name, slug) values
  ('Groceries', 'groceries'), ('Electronics', 'electronics'), ('Fashion', 'fashion'),
  ('Home & Living', 'home-living'), ('Health & Beauty', 'health-beauty')
on conflict (slug) do nothing;

-- Zones start suspended; an admin activates them. Fees are in MWK and editable by admins.
insert into delivery_zones(id, name, status, delivery_fee_mwk, extra_pickup_fee_mwk) overriding system value values
  (1, 'Lilongwe', 'suspended', 3000, 1000), (2, 'Blantyre', 'suspended', 3000, 1000);
select setval(pg_get_serial_sequence('delivery_zones','id'), 100);
insert into delivery_zone_locations values (1, 10), (2, 12);

-- Default global commission of 10% (1000 bps). Admins add category/vendor rules; rules are versioned.
insert into commission_rules(scope, rate_bps) values ('global', 1000);
