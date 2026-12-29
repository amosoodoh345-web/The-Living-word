-- Add auditable music rights, genre discovery, and moderator-managed public audio.
create table if not exists public.worship_genres (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 80),
  description text not null default '',
  created_at timestamptz not null default now()
);

alter table public.worship_songs
  add column if not exists genre_id uuid references public.worship_genres(id) on delete set null,
  add column if not exists rights_basis text not null default 'permission',
  add column if not exists rights_source_url text,
  add column if not exists rights_attribution text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'worship_songs_rights_basis_check'
      and conrelid = 'public.worship_songs'::regclass
  ) then
    alter table public.worship_songs
      add constraint worship_songs_rights_basis_check
      check (rights_basis in ('permission','public_domain','cc0','cc_by','cc_by_sa','other'));
  end if;
end $$;

create index if not exists worship_songs_genre_idx on public.worship_songs(genre_id) where published;
alter table public.worship_genres enable row level security;
revoke all on public.worship_genres from anon, authenticated;
grant select on public.worship_genres to anon, authenticated;
grant insert, update, delete on public.worship_genres to authenticated;

drop policy if exists "Read genres with published songs" on public.worship_genres;
create policy "Read genres with published songs" on public.worship_genres
  for select to anon, authenticated
  using (exists (
    select 1 from public.worship_songs s
    where s.genre_id = worship_genres.id and s.published
      and (not s.premium or (auth.uid() is not null and public.has_active_worship_premium()))
  ));
drop policy if exists "Moderators manage worship genres" on public.worship_genres;
create policy "Moderators manage worship genres" on public.worship_genres
  for all to authenticated
  using (public.is_moderator())
  with check (public.is_moderator());

insert into public.worship_genres (name, description) values
  ('Traditional Hymn', 'Historic Christian hymn recordings'),
  ('Contemporary Worship', 'Contemporary praise and worship recordings'),
  ('Gospel', 'Gospel recordings with verified streaming rights'),
  ('Choir', 'Choral Christian music'),
  ('Instrumental', 'Instrumental Christian music')
on conflict (name) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'worship-audio',
  'worship-audio',
  true,
  52428800,
  array['audio/mpeg','audio/ogg','audio/wav','audio/mp4','audio/webm']
)
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from storage.buckets b
    where b.id = 'worship-audio'
      and b.public = true
      and b.file_size_limit = 52428800
      and b.allowed_mime_types @> array['audio/mpeg','audio/ogg','audio/wav','audio/mp4','audio/webm']::text[]
  ) then
    raise exception 'The worship-audio bucket already exists with incompatible settings; review it manually before applying this migration.';
  end if;
end $$;

drop policy if exists "Public can read licensed worship audio" on storage.objects;
create policy "Public can read licensed worship audio" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'worship-audio');
drop policy if exists "Moderators upload licensed worship audio" on storage.objects;
create policy "Moderators upload licensed worship audio" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'worship-audio' and public.is_moderator());
drop policy if exists "Moderators update licensed worship audio" on storage.objects;
create policy "Moderators update licensed worship audio" on storage.objects
  for update to authenticated
  using (bucket_id = 'worship-audio' and public.is_moderator())
  with check (bucket_id = 'worship-audio' and public.is_moderator());
drop policy if exists "Moderators remove licensed worship audio" on storage.objects;
create policy "Moderators remove licensed worship audio" on storage.objects
  for delete to authenticated
  using (bucket_id = 'worship-audio' and public.is_moderator());

insert into public.worship_artists (id, name, bio)
values (
  'f7e00000-0000-4000-8000-000000000001',
  'Bruce Giddens and Julien Neel',
  'Recording credits from the CC0 Vintage Hymn Harmony archive item.'
)
on conflict (id) do nothing;

insert into public.worship_albums (id, artist_id, title)
values (
  'f7e00000-0000-4000-8000-000000000002',
  'f7e00000-0000-4000-8000-000000000001',
  'Vintage Hymn Harmony'
)
on conflict (id) do nothing;

insert into public.worship_songs (
  id, artist_id, album_id, genre_id, title, category, language, duration_seconds,
  audio_url, rights_basis, rights_source_url, rights_attribution, published, premium
)
values (
  'f7e00000-0000-4000-8000-000000000003',
  'f7e00000-0000-4000-8000-000000000001',
  'f7e00000-0000-4000-8000-000000000002',
  (select id from public.worship_genres where name = 'Traditional Hymn'),
  'On the Lamb Our Souls Are Resting',
  'Traditional Hymns',
  'English',
  95,
  '/music/cc0-on-the-lamb-our-souls-are-resting.ogg',
  'cc0',
  'https://archive.org/details/VintageHymnHarmony',
  'Bruce Giddens and Julien Neel · CC0 1.0',
  true,
  false
)
on conflict (id) do nothing;

insert into public.worship_collections (id, title, description, premium, published)
values (
  'f7e00000-0000-4000-8000-000000000004',
  'Vintage Hymn Harmony',
  'A real CC0 Christian hymn recording, with creator and rights source credited.',
  false,
  true
)
on conflict (id) do nothing;

insert into public.worship_collection_songs (collection_id, song_id, position)
values (
  'f7e00000-0000-4000-8000-000000000004',
  'f7e00000-0000-4000-8000-000000000003',
  1
)
on conflict (collection_id, song_id) do nothing;
