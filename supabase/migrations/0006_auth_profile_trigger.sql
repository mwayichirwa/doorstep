-- Create a buyer profile and base role atomically, including when email
-- confirmation is enabled and no authenticated client session is returned.
create function handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_name text; v_phone text;
begin
  v_name := nullif(left(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), 120), '');
  v_phone := nullif(left(trim(coalesce(new.raw_user_meta_data->>'phone', '')), 32), '');
  insert into profiles(id, full_name, phone)
  values (new.id, coalesce(v_name, 'DOORSTEP buyer'), v_phone)
  on conflict (id) do nothing;
  insert into user_roles(user_id, role) values (new.id, 'buyer')
  on conflict do nothing;
  return new;
end $$;

revoke all on function handle_new_auth_user from public, anon, authenticated;
create trigger auth_user_profile_setup
  after insert on auth.users for each row execute function handle_new_auth_user();
