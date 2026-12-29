-- Account-owned personal data. Device data is imported only after the user
-- chooses to do so in Profile; RLS restricts each row to its account owner.
create table if not exists public.user_personal_libraries (
  user_id uuid primary key references auth.users(id) on delete cascade,
  library jsonb not null default '{"favourites":[],"history":[],"journal":[],"seminarProgress":{},"testimonyDrafts":[],"reminders":[],"growthActivity":{},"prayerFocus":null}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint user_personal_libraries_library_object check (jsonb_typeof(library) = 'object')
);

alter table public.user_personal_libraries enable row level security;
revoke all on public.user_personal_libraries from anon, authenticated;
grant select, insert, update, delete on public.user_personal_libraries to authenticated;

create policy "Owners read their personal library"
on public.user_personal_libraries for select to authenticated
using (user_id = (select auth.uid()));

create policy "Owners create their personal library"
on public.user_personal_libraries for insert to authenticated
with check (user_id = (select auth.uid()));

create policy "Owners update their personal library"
on public.user_personal_libraries for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

create policy "Owners delete their personal library"
on public.user_personal_libraries for delete to authenticated
using (user_id = (select auth.uid()));
