-- Worship Centre catalogue and private listening data. Audio URLs are populated
-- only by authorised moderators with rights to stream the referenced recording.
create table if not exists public.worship_artists (
 id uuid primary key default gen_random_uuid(), name text not null check(char_length(btrim(name)) between 1 and 160), bio text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.worship_albums (
 id uuid primary key default gen_random_uuid(), artist_id uuid references public.worship_artists(id) on delete set null, title text not null check(char_length(btrim(title)) between 1 and 180), artwork_url text, created_at timestamptz not null default now()
);
create table if not exists public.worship_songs (
 id uuid primary key default gen_random_uuid(), artist_id uuid references public.worship_artists(id) on delete set null, album_id uuid references public.worship_albums(id) on delete set null,
 title text not null check(char_length(btrim(title)) between 1 and 180), category text not null default 'Contemporary Worship', language text not null default 'English', duration_seconds integer check(duration_seconds >= 0),
 artwork_url text, audio_url text, lyrics text, lyrics_licensed boolean not null default false, premium boolean not null default false, offline_allowed boolean not null default false, published boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists worship_songs_published_idx on public.worship_songs(category,title) where published;
create table if not exists public.worship_collections (
 id uuid primary key default gen_random_uuid(), title text not null, description text not null default '', artwork_url text, premium boolean not null default false, published boolean not null default false, created_at timestamptz not null default now()
);
create table if not exists public.worship_collection_songs (
 collection_id uuid not null references public.worship_collections(id) on delete cascade, song_id uuid not null references public.worship_songs(id) on delete cascade, position integer not null default 0, primary key(collection_id,song_id)
);
create table if not exists public.worship_entitlements (
 user_id uuid primary key references auth.users(id) on delete cascade, active boolean not null default false, valid_until timestamptz, updated_at timestamptz not null default now()
);
create or replace function public.has_active_worship_premium() returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.worship_entitlements e where e.user_id=(select auth.uid()) and e.active and (e.valid_until is null or e.valid_until>now()));
$$;
revoke all on function public.has_active_worship_premium() from public,anon;
grant execute on function public.has_active_worship_premium() to anon,authenticated;

create table if not exists public.worship_playlists (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, name text not null check(char_length(btrim(name)) between 1 and 100), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.worship_playlist_songs (
 playlist_id uuid not null references public.worship_playlists(id) on delete cascade, song_id uuid not null references public.worship_songs(id) on delete cascade, position integer not null default 0, added_at timestamptz not null default now(), primary key(playlist_id,song_id)
);
create table if not exists public.worship_favourites (
 user_id uuid not null references auth.users(id) on delete cascade, song_id uuid not null references public.worship_songs(id) on delete cascade, created_at timestamptz not null default now(), primary key(user_id,song_id)
);
create table if not exists public.worship_history (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, song_id uuid not null references public.worship_songs(id) on delete cascade, played_at timestamptz not null default now()
);
create index if not exists worship_history_user_idx on public.worship_history(user_id,played_at desc);
create table if not exists public.worship_downloads (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, song_id uuid not null references public.worship_songs(id) on delete cascade, status text not null default 'requested' check(status in ('requested','ready','removed')), created_at timestamptz not null default now(), unique(user_id,song_id)
);
create table if not exists public.worship_submissions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, title text not null, artist text not null default '', note text not null default '', status text not null default 'pending' check(status in ('pending','approved','rejected')), created_at timestamptz not null default now()
);
create table if not exists public.worship_reports (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, song_id uuid not null references public.worship_songs(id) on delete cascade, reason text not null check(char_length(btrim(reason)) between 1 and 500), status text not null default 'open' check(status in ('open','resolved')), created_at timestamptz not null default now()
);

do $$ declare t text; begin
 foreach t in array array['worship_artists','worship_albums','worship_songs','worship_collections','worship_collection_songs','worship_playlists','worship_playlist_songs','worship_favourites','worship_history','worship_downloads','worship_submissions','worship_reports','worship_entitlements'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon, authenticated',t);
 end loop;
end $$;
grant select on public.worship_artists,public.worship_albums to anon,authenticated;
grant select on public.worship_songs,public.worship_collections,public.worship_collection_songs to anon;
grant insert,update,delete on public.worship_artists,public.worship_albums to authenticated;
grant select,insert,update,delete on public.worship_songs,public.worship_collections,public.worship_collection_songs to authenticated;
grant select,insert,update,delete on public.worship_playlists,public.worship_playlist_songs,public.worship_favourites,public.worship_history,public.worship_downloads to authenticated;
grant select,insert,update,delete on public.worship_submissions,public.worship_reports to authenticated;

create policy "Read free published worship songs" on public.worship_songs for select to anon using(published and not premium);
create policy "Read published licensed worship songs" on public.worship_songs for select to authenticated using (published and (not premium or public.has_active_worship_premium()));
create policy "Moderators manage worship songs" on public.worship_songs for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Read artists on published songs" on public.worship_artists for select to anon,authenticated using(exists(select 1 from public.worship_songs s where s.artist_id=id and s.published and (not s.premium or (auth.uid() is not null and public.has_active_worship_premium()))));
create policy "Read albums on published songs" on public.worship_albums for select to anon,authenticated using(exists(select 1 from public.worship_songs s where s.album_id=id and s.published and (not s.premium or (auth.uid() is not null and public.has_active_worship_premium()))));
create policy "Moderators manage artists" on public.worship_artists for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Moderators manage albums" on public.worship_albums for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Read available worship collections" on public.worship_collections for select to anon,authenticated using(published and (not premium or (auth.uid() is not null and public.has_active_worship_premium())));
create policy "Moderators manage collections" on public.worship_collections for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Read songs from available collections" on public.worship_collection_songs for select to anon,authenticated using(exists(select 1 from public.worship_collections c where c.id=collection_id and c.published and (not c.premium or (auth.uid() is not null and public.has_active_worship_premium()))));
create policy "Moderators manage collection songs" on public.worship_collection_songs for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Owners manage playlists" on public.worship_playlists for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners manage playlist songs" on public.worship_playlist_songs for all to authenticated using(exists(select 1 from public.worship_playlists p where p.id=playlist_id and p.user_id=auth.uid())) with check(exists(select 1 from public.worship_playlists p where p.id=playlist_id and p.user_id=auth.uid()) and exists(select 1 from public.worship_songs s where s.id=song_id and s.published and (not s.premium or public.has_active_worship_premium())));
create policy "Owners manage favourites" on public.worship_favourites for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select 1 from public.worship_songs s where s.id=song_id and s.published and (not s.premium or public.has_active_worship_premium())));
create policy "Owners read and add listening history" on public.worship_history for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select 1 from public.worship_songs s where s.id=song_id and s.published and (not s.premium or public.has_active_worship_premium())));
create policy "Owners manage download requests" on public.worship_downloads for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select 1 from public.worship_songs s where s.id=song_id and s.published and s.offline_allowed and (not s.premium or public.has_active_worship_premium())));
create policy "Owners submit worship recommendations" on public.worship_submissions for insert to authenticated with check(user_id=auth.uid() and status='pending');
create policy "Owners read own recommendations" on public.worship_submissions for select to authenticated using(user_id=auth.uid());
create policy "Moderators manage recommendations" on public.worship_submissions for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Owners report songs" on public.worship_reports for insert to authenticated with check(user_id=auth.uid());
create policy "Owners read own song reports" on public.worship_reports for select to authenticated using(user_id=auth.uid());
create policy "Moderators manage song reports" on public.worship_reports for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
-- worship_entitlements deliberately has no client policy or grant: trusted backend only.
