-- Private bucket for verification documents (IDs, licences). Not public: files are reachable only
-- by their owner and admins, and admins view them through short-lived signed URLs.
insert into storage.buckets (id, name, public) values ('vendor-docs', 'vendor-docs', false)
on conflict (id) do nothing;

-- Owners may upload/read inside their own folder: <user id>/<file>
create policy vendor_docs_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'vendor-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy vendor_docs_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'vendor-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy vendor_docs_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'vendor-docs' and public.has_role('admin'));
