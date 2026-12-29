-- Keep paid files private. Purchasers receive short-lived signed URLs from the
-- download-product Edge Function after it verifies their entitlement.
do $$
begin
  if exists (
    select 1
    from storage.buckets
    where id = 'paid-products'
      and public
  ) then
    raise exception 'The paid-products bucket is public. Review it manually before applying this migration.';
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'paid-products',
    'paid-products',
    false,
    104857600,
    array[
      'application/pdf',
      'application/epub+zip',
      'application/zip',
      'audio/aac',
      'audio/mp4',
      'audio/mpeg',
      'audio/ogg',
      'audio/wav',
      'image/jpeg',
      'image/png'
    ]::text[]
  )
  on conflict (id) do nothing;
end;
$$;

create policy "Content managers manage paid product files"
on storage.objects
for all
to authenticated
using (
  bucket_id = 'paid-products'
  and public.has_admin_permission('content.manage')
)
with check (
  bucket_id = 'paid-products'
  and public.has_admin_permission('content.manage')
);
