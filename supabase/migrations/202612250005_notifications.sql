-- Notification centre, user-owned schedules, push subscriptions and admin announcements.
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null default false,
  daily_reminders boolean not null default true,
  prayer_reminders boolean not null default true,
  bible_notifications boolean not null default true,
  worship_notifications boolean not null default true,
  learning_notifications boolean not null default true,
  community_notifications boolean not null default true,
  email_notifications boolean not null default false,
  quiet_hours_enabled boolean not null default false,
  quiet_start time not null default '22:00',
  quiet_end time not null default '07:00',
  timezone text not null default 'Africa/Lagos',
  pause_nonessential boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check(category in ('account','prayer','bible','devotional','worship','learning','community','announcement')),
  title text not null check(char_length(title) between 1 and 160),
  body text not null default '' check(char_length(body) <= 2000),
  target text not null default '#/notifications',
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id,dedupe_key)
);
create index if not exists user_notifications_owner_created_idx on public.user_notifications(user_id,created_at desc);
create index if not exists user_notifications_unread_idx on public.user_notifications(user_id) where read_at is null;

create table if not exists public.user_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check(category in ('bible','prayer','devotional','worship','study','fasting','reflection','learning','seminar')),
  label text not null check(char_length(btrim(label)) between 1 and 120),
  message text not null default '' check(char_length(message) <= 500),
  day_of_week smallint not null check(day_of_week between 0 and 6),
  local_time time not null,
  timezone text not null default 'Africa/Lagos',
  enabled boolean not null default true,
  last_delivered_local_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists user_reminders_due_idx on public.user_reminders(enabled,day_of_week,local_time);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  channel text not null check(channel in ('in_app','push','email')),
  status text not null check(status in ('queued','sent','failed','skipped')),
  detail text,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id,event_key,channel)
);

create table if not exists public.admin_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check(char_length(btrim(title)) between 1 and 160),
  body text not null check(char_length(btrim(body)) between 1 and 3000),
  target text not null default '#/home',
  audience text not null default 'all' check(audience in ('all','members')),
  status text not null default 'draft' check(status in ('draft','scheduled','published','cancelled')),
  scheduled_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  published_at timestamptz
);

alter table public.notification_preferences enable row level security;
alter table public.user_notifications enable row level security;
alter table public.user_reminders enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_delivery_logs enable row level security;
alter table public.admin_announcements enable row level security;

revoke all on public.notification_preferences,public.user_notifications,public.user_reminders,public.push_subscriptions,public.notification_delivery_logs,public.admin_announcements from anon,authenticated;
grant select,insert,update on public.notification_preferences to authenticated;
grant select,update(read_at),delete on public.user_notifications to authenticated;
grant select,insert,update,delete on public.user_reminders,public.push_subscriptions to authenticated;
grant select on public.notification_delivery_logs to authenticated;
grant select,insert,update,delete on public.admin_announcements to authenticated;
grant all on public.notification_preferences,public.user_notifications,public.user_reminders,public.push_subscriptions,public.notification_delivery_logs,public.admin_announcements to service_role;

create policy "Owners manage notification preferences" on public.notification_preferences for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners read notifications" on public.user_notifications for select to authenticated using(user_id=auth.uid());
create policy "Owners update notifications" on public.user_notifications for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners delete notifications" on public.user_notifications for delete to authenticated using(user_id=auth.uid());
create policy "Owners manage reminders" on public.user_reminders for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners manage push subscriptions" on public.push_subscriptions for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners read delivery history" on public.notification_delivery_logs for select to authenticated using(user_id=auth.uid());
create policy "Moderators manage announcements" on public.admin_announcements for all to authenticated using(public.is_moderator()) with check(public.is_moderator() and created_by=auth.uid());

-- Notify a post author when an approved reply arrives; never notify the author about their own reply.
create or replace function public.notify_community_comment() returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid; post_type text; post_visibility text;
begin
  if new.status<>'approved' then return new; end if;
  select p.user_id,p.post_type,p.visibility into recipient,post_type,post_visibility from public.community_posts p where p.id=new.post_id and p.status='approved';
  if recipient is not null and recipient<>new.user_id and post_visibility='public'
    and not exists(select 1 from public.notification_preferences x where x.user_id=recipient and (not x.community_notifications or x.pause_nonessential)) then
    insert into public.user_notifications(user_id,category,title,body,target,dedupe_key)
    values(recipient,'community','New reply to your post',left(new.body,500),'#/community','community-comment:'||new.id::text) on conflict(user_id,dedupe_key) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists community_comment_notification on public.community_comments;
create trigger community_comment_notification after insert on public.community_comments for each row execute function public.notify_community_comment();

-- Notify learners already enrolled when a lesson becomes available.
create or replace function public.notify_enrolled_learners_of_lesson() returns trigger language plpgsql security definer set search_path='' as $$
declare course_uuid uuid;
begin
  if new.published and (tg_op='INSERT' or not coalesce(old.published,false)) then
    select m.course_id into course_uuid from public.learning_modules m where m.id=new.module_id;
    insert into public.user_notifications(user_id,category,title,body,target,dedupe_key)
    select e.user_id,'learning','A new lesson is available',new.title,'#/learning','learning-lesson:'||new.id::text||':'||e.user_id::text
    from public.learning_enrollments e where e.course_id=course_uuid and e.user_id<>(select c.instructor_id from public.learning_courses c where c.id=course_uuid)
      and not exists(select 1 from public.notification_preferences x where x.user_id=e.user_id and (not x.learning_notifications or x.pause_nonessential))
    on conflict(user_id,dedupe_key) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists learning_lesson_notification on public.learning_lessons;
create trigger learning_lesson_notification after insert or update of published on public.learning_lessons for each row execute function public.notify_enrolled_learners_of_lesson();

create or replace function public.get_notification_delivery_stats() returns table(channel text,status text,total bigint) language plpgsql security definer set search_path='' as $$
begin
  if not public.is_moderator() then raise exception 'Moderator access required'; end if;
  return query select d.channel,d.status,count(*) from public.notification_delivery_logs d group by d.channel,d.status order by d.channel,d.status;
end $$;
revoke all on function public.get_notification_delivery_stats() from public,anon;
grant execute on function public.get_notification_delivery_stats() to authenticated;

comment on table public.push_subscriptions is 'Private Web Push endpoints. Push private keys are never stored in this table.';
comment on table public.notification_delivery_logs is 'Delivery audit log; writes are reserved for service-role Edge Functions.';
