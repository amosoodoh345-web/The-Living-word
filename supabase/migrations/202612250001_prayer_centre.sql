-- SHEKINA Prayer Centre. Premium entitlements are provisioned by trusted backend
-- code or a service-role operator; no client write policy exists for entitlements.

create table if not exists public.personal_prayers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  category text not null default 'Spiritual growth',
  is_answered boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists personal_prayers_owner_updated_idx on public.personal_prayers(user_id, updated_at desc);
alter table public.personal_prayers enable row level security;
revoke all on public.personal_prayers from anon, authenticated;
grant select, insert, update, delete on public.personal_prayers to authenticated;
create policy "Owners manage their personal prayers" on public.personal_prayers for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.prayer_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  category text not null default 'Spiritual growth',
  visibility text not null default 'public' check (visibility in ('public','private')),
  status text not null default 'pending' check (status in ('pending','approved','answered','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists prayer_requests_wall_idx on public.prayer_requests(created_at desc) where visibility = 'public' and status in ('approved','answered');
create index if not exists prayer_requests_owner_idx on public.prayer_requests(user_id, created_at desc);
alter table public.prayer_requests enable row level security;
revoke all on public.prayer_requests from anon, authenticated;
grant select on public.prayer_requests to authenticated;
grant insert (user_id,title,body,category,visibility,status) on public.prayer_requests to authenticated;
grant update (title,body,category,visibility,status,updated_at) on public.prayer_requests to authenticated;
grant delete on public.prayer_requests to authenticated;
create policy "Owners read their requests" on public.prayer_requests for select to authenticated using (auth.uid() = user_id);
create policy "Community reads approved public requests" on public.prayer_requests for select to authenticated using (visibility = 'public' and status in ('approved','answered'));
create policy "Moderators read every request" on public.prayer_requests for select to authenticated using (public.is_moderator());
create policy "Members submit their own pending requests" on public.prayer_requests for insert to authenticated with check (auth.uid() = user_id and status = 'pending');
create policy "Owners edit their pending requests" on public.prayer_requests for update to authenticated
  using (auth.uid() = user_id and status in ('pending','approved')) with check (auth.uid() = user_id and status in ('pending','answered'));
create policy "Moderators manage requests" on public.prayer_requests for update to authenticated using (public.is_moderator()) with check (public.is_moderator());
create policy "Owners remove their pending requests" on public.prayer_requests for delete to authenticated using (auth.uid() = user_id and status = 'pending');
create policy "Moderators remove requests" on public.prayer_requests for delete to authenticated using (public.is_moderator());

create table if not exists public.prayer_interactions (
  id uuid primary key default gen_random_uuid(),
  prayer_request_id uuid not null references public.prayer_requests(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(prayer_request_id,user_id)
);
alter table public.prayer_interactions enable row level security;
revoke all on public.prayer_interactions from anon, authenticated;
grant select, insert, delete on public.prayer_interactions to authenticated;
create policy "Members see prayer counts on visible requests" on public.prayer_interactions for select to authenticated using (
  exists(select 1 from public.prayer_requests r where r.id = prayer_request_id and (r.user_id = auth.uid() or (r.visibility = 'public' and r.status in ('approved','answered'))))
);
create policy "Members pray for visible requests" on public.prayer_interactions for insert to authenticated with check (
  auth.uid() = user_id and exists(select 1 from public.prayer_requests r where r.id = prayer_request_id and r.user_id <> auth.uid() and r.visibility = 'public' and r.status in ('approved','answered'))
);
create policy "Members remove their prayer interaction" on public.prayer_interactions for delete to authenticated using (auth.uid() = user_id);

create table if not exists public.prayer_request_reports (
  id uuid primary key default gen_random_uuid(),
  prayer_request_id uuid not null references public.prayer_requests(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  status text not null default 'open' check (status in ('open','resolved')),
  created_at timestamptz not null default now(),
  unique(prayer_request_id,reporter_id)
);
alter table public.prayer_request_reports enable row level security;
revoke all on public.prayer_request_reports from anon, authenticated;
grant select, insert, update on public.prayer_request_reports to authenticated;
create policy "Members report visible public prayers" on public.prayer_request_reports for insert to authenticated with check (
  reporter_id = auth.uid() and exists(select 1 from public.prayer_requests r where r.id = prayer_request_id and r.visibility = 'public' and r.status in ('approved','answered'))
);
create policy "Reporters read their reports" on public.prayer_request_reports for select to authenticated using (reporter_id = auth.uid());
create policy "Moderators review reports" on public.prayer_request_reports for select to authenticated using (public.is_moderator());
create policy "Moderators resolve reports" on public.prayer_request_reports for update to authenticated using (public.is_moderator()) with check (public.is_moderator());

create table if not exists public.prayer_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'Time to pray' check (char_length(btrim(label)) between 1 and 120),
  day_of_week smallint not null check (day_of_week between 0 and 6),
  local_time time not null,
  timezone text not null default 'Africa/Lagos',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists prayer_reminders_owner_idx on public.prayer_reminders(user_id,day_of_week,local_time);
alter table public.prayer_reminders enable row level security;
revoke all on public.prayer_reminders from anon, authenticated;
grant select, insert, update, delete on public.prayer_reminders to authenticated;
create policy "Owners manage prayer reminders" on public.prayer_reminders for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.answered_prayers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  visibility text not null default 'private' check (visibility in ('private','public')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists answered_prayers_public_idx on public.answered_prayers(created_at desc) where visibility = 'public' and status = 'approved';
alter table public.answered_prayers enable row level security;
revoke all on public.answered_prayers from anon, authenticated;
grant select, insert, update, delete on public.answered_prayers to authenticated;
create policy "Owners read their testimonies" on public.answered_prayers for select to authenticated using (auth.uid() = user_id);
create policy "Community reads approved public testimonies" on public.answered_prayers for select to authenticated using (visibility = 'public' and status = 'approved');
create policy "Moderators read testimonies" on public.answered_prayers for select to authenticated using (public.is_moderator());
create policy "Owners submit testimonies for review" on public.answered_prayers for insert to authenticated with check (auth.uid() = user_id and status = 'pending');
create policy "Owners edit their pending testimonies" on public.answered_prayers for update to authenticated using (auth.uid() = user_id and status = 'pending') with check (auth.uid() = user_id and status = 'pending');
create policy "Moderators moderate testimonies" on public.answered_prayers for update to authenticated using (public.is_moderator()) with check (public.is_moderator());
create policy "Owners remove pending testimonies" on public.answered_prayers for delete to authenticated using (auth.uid() = user_id and status = 'pending');

create table if not exists public.premium_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active boolean not null default false,
  valid_until timestamptz,
  source text not null default 'admin',
  updated_at timestamptz not null default now()
);
alter table public.premium_entitlements enable row level security;
revoke all on public.premium_entitlements from anon, authenticated;
create or replace function public.has_active_prayer_premium()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.premium_entitlements e where e.user_id = (select auth.uid()) and e.active and (e.valid_until is null or e.valid_until > now()));
$$;
revoke all on function public.has_active_prayer_premium() from public, anon;
grant execute on function public.has_active_prayer_premium() to authenticated;

create table if not exists public.premium_prayer_content (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  summary text not null default '',
  content_type text not null check (content_type in ('programme','course','challenge','material','audio')),
  content jsonb not null default '{}'::jsonb,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.premium_prayer_content enable row level security;
revoke all on public.premium_prayer_content from anon, authenticated;
grant select on public.premium_prayer_content to authenticated;
grant insert, update, delete on public.premium_prayer_content to authenticated;
create policy "Premium members read published content" on public.premium_prayer_content for select to authenticated using (published and public.has_active_prayer_premium());
create policy "Moderators manage premium content" on public.premium_prayer_content for all to authenticated using (public.is_moderator()) with check (public.is_moderator());

-- No anonymous reads for community prayer requests: members authenticate before
-- browsing or interacting, and all private rows remain owner-only.
