alter table vendors
  add column contact_phone text
  check (contact_phone is null or contact_phone ~ '^\+265[0-9]{9}$');
