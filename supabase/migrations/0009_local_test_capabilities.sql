-- Identifies local-only test personas so the UI never presents simulated
-- seller or rider approval as real verification.
alter table vendors
  add column is_local_test boolean not null default false;

alter table rider_profiles
  add column is_local_test boolean not null default false;
