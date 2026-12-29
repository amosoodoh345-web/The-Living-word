-- Central administrator roles, safe analytics, audit and moderation records.
create table if not exists public.admin_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check(role in ('super_administrator','administrator','moderator','content_manager','instructor','support_agent','regular_member')),
  active boolean not null default true,
  assigned_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table if not exists public.admin_permissions (
  role text not null check(role in ('super_administrator','administrator','moderator','content_manager','instructor','support_agent','regular_member')),
  permission text not null,
  primary key(role,permission)
);
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check(char_length(action) between 1 and 100),
  target_type text not null check(char_length(target_type) between 1 and 80),
  target_id text,
  before_data jsonb not null default '{}'::jsonb,
  after_data jsonb not null default '{}'::jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_created_idx on public.admin_audit_logs(created_at desc);
create index if not exists admin_audit_actor_idx on public.admin_audit_logs(actor_id,created_at desc);
create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete restrict,
  action text not null check(action in ('resolve','dismiss','remove','restore','warn','escalate')),
  target_type text not null,
  target_id text not null,
  report_source text,
  note text not null default '' check(char_length(note)<=1000),
  created_at timestamptz not null default now()
);
create index if not exists moderation_actions_target_idx on public.moderation_actions(target_type,target_id,created_at desc);

insert into public.admin_permissions(role,permission) values
 ('super_administrator','platform.view'),('super_administrator','analytics.view'),('super_administrator','users.view'),('super_administrator','users.suspend'),('super_administrator','roles.manage'),('super_administrator','content.manage'),('super_administrator','moderation.review'),('super_administrator','announcements.manage'),('super_administrator','settings.manage'),('super_administrator','finance.view'),('super_administrator','ai.manage'),('super_administrator','audit.view'),
 ('administrator','platform.view'),('administrator','analytics.view'),('administrator','users.view'),('administrator','users.suspend'),('administrator','content.manage'),('administrator','moderation.review'),('administrator','announcements.manage'),('administrator','settings.manage'),('administrator','finance.view'),('administrator','ai.manage'),('administrator','audit.view'),
 ('moderator','platform.view'),('moderator','analytics.view'),('moderator','moderation.review'),('moderator','content.manage'),('moderator','announcements.manage'),('moderator','ai.manage'),
 ('content_manager','platform.view'),('content_manager','content.manage'),('content_manager','analytics.view'),('content_manager','ai.manage'),
 ('instructor','platform.view'),('instructor','content.manage'),
 ('support_agent','platform.view'),('support_agent','users.view')
on conflict(role,permission) do nothing;

-- Existing moderators retain their existing access as administrators.
insert into public.admin_roles(user_id,role,active)
select user_id,'administrator',true from public.moderators
on conflict(user_id) do nothing;

create or replace function public.has_admin_permission(permission_name text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
   select 1 from public.admin_roles r join public.admin_permissions p on p.role=r.role
   where r.user_id=(select auth.uid()) and r.active and p.permission=permission_name
 );
$$;
revoke all on function public.has_admin_permission(text) from public,anon;
grant execute on function public.has_admin_permission(text) to authenticated,service_role;

create or replace function public.current_admin_role()
returns text language sql stable security definer set search_path='' as $$
 select r.role from public.admin_roles r where r.user_id=(select auth.uid()) and r.active limit 1;
$$;
revoke all on function public.current_admin_role() from public,anon;
grant execute on function public.current_admin_role() to authenticated,service_role;

create or replace function public.admin_search_users(search_text text default '',page_number integer default 1,page_size integer default 25)
returns table(user_id uuid,email text,display_name text,created_at timestamptz,last_sign_in_at timestamptz,banned_until timestamptz,role text,membership_status text,total_count bigint)
language sql stable security definer set search_path='' as $$
 with filtered as (
   select u.id,u.email,coalesce(nullif(cp.display_name,''),nullif(u.raw_user_meta_data->>'preferred_name',''),'Member') as display_name,
          u.created_at,u.last_sign_in_at,u.banned_until,coalesce(ar.role,'regular_member') as role,
          coalesce(sub.status,'none') as membership_status
   from auth.users u
   left join public.community_profiles cp on cp.user_id=u.id
   left join public.admin_roles ar on ar.user_id=u.id and ar.active
   left join lateral (select s.status from public.user_subscriptions s where s.user_id=u.id order by s.created_at desc limit 1) sub on true
   where coalesce(search_text,'')='' or u.email ilike '%'||left(search_text,120)||'%' or u.id::text like left(search_text,36)||'%'
 ), counted as (select count(*)::bigint as total_count from filtered)
 select f.id,f.email,f.display_name,f.created_at,f.last_sign_in_at,f.banned_until,f.role,f.membership_status,c.total_count
 from filtered f cross join counted c
 order by f.created_at desc
 limit greatest(1,least(coalesce(page_size,25),50)) offset greatest(0,coalesce(page_number,1)-1)*greatest(1,least(coalesce(page_size,25),50));
$$;
revoke all on function public.admin_search_users(text,integer,integer) from public,anon,authenticated;
grant execute on function public.admin_search_users(text,integer,integer) to service_role;

create or replace function public.admin_platform_summary(from_at timestamptz,to_at timestamptz)
returns jsonb language sql stable security definer set search_path='' as $$
 with period as (select greatest(coalesce(from_at,now()-interval '30 days'),now()-interval '5 years') as starts_at,least(coalesce(to_at,now()),now()) as ends_at),
 registrations as (
   select date_trunc('day',u.created_at)::date as day,count(*)::integer as total from auth.users u,period p where u.created_at>=p.starts_at and u.created_at<p.ends_at group by 1 order by 1
 )
 select jsonb_build_object(
   'range_from',(select starts_at from period),'range_to',(select ends_at from period),
   'total_users',(select count(*) from auth.users),
   'new_users',(select count(*) from auth.users u,period p where u.created_at>=p.starts_at and u.created_at<p.ends_at),
   'active_users',(select count(*) from auth.users u,period p where u.last_sign_in_at>=p.starts_at and u.last_sign_in_at<p.ends_at),
   'courses_total',(select count(*) from public.learning_courses),
   'courses_published',(select count(*) from public.learning_courses where status='published'),
   'published_lessons',(select count(*) from public.learning_lessons where published),
   'prayer_requests',(select count(*) from public.prayer_requests r,period p where r.created_at>=p.starts_at and r.created_at<p.ends_at),
   'open_prayer_reports',(select count(*) from public.prayer_request_reports where status='open'),
   'community_posts',(select count(*) from public.community_posts c,period p where c.created_at>=p.starts_at and c.created_at<p.ends_at),
   'community_comments',(select count(*) from public.community_comments c,period p where c.created_at>=p.starts_at and c.created_at<p.ends_at),
   'worship_songs',(select count(*) from public.worship_songs where published),
   'worship_plays',(select count(*) from public.worship_history h,period p where h.played_at>=p.starts_at and h.played_at<p.ends_at),
   'course_enrolments',(select count(*) from public.learning_enrollments e,period p where e.enrolled_at>=p.starts_at and e.enrolled_at<p.ends_at),
   'completed_lessons',(select count(*) from public.learning_progress l,period p where l.completed and l.completed_at>=p.starts_at and l.completed_at<p.ends_at),
   'active_subscriptions',(select count(*) from public.user_subscriptions where status in ('active','non_renewing') and current_period_end>now()),
   'subscription_changes',(select count(*) from public.user_subscriptions s,period p where s.created_at>=p.starts_at and s.created_at<p.ends_at),
   'verified_revenue_kobo',(select coalesce(sum(t.amount_kobo),0) from public.payment_transactions t,period p where t.status='success' and t.verified_at>=p.starts_at and t.verified_at<p.ends_at),
   'subscription_revenue_kobo',(select coalesce(sum(t.amount_kobo),0) from public.payment_transactions t,period p where t.status='success' and t.checkout_type='subscription' and t.verified_at>=p.starts_at and t.verified_at<p.ends_at),
   'product_revenue_kobo',(select coalesce(sum(t.amount_kobo),0) from public.payment_transactions t,period p where t.status='success' and t.checkout_type='product' and t.verified_at>=p.starts_at and t.verified_at<p.ends_at),
   'donations_kobo',(select coalesce(sum(t.amount_kobo),0) from public.payment_transactions t,period p where t.status='success' and t.checkout_type='donation' and t.verified_at>=p.starts_at and t.verified_at<p.ends_at),
   'processed_refunds_kobo',(select coalesce(sum(r.amount_kobo),0) from public.refunds r join public.payment_transactions t on t.id=r.transaction_id,period p where r.status='processed' and r.updated_at>=p.starts_at and r.updated_at<p.ends_at),
   'failed_payments',(select count(*) from public.payment_transactions t,period p where t.status='failed' and t.created_at>=p.starts_at and t.created_at<p.ends_at),
   'ai_requests',(select count(*) from public.ai_usage a,period p where a.created_at>=p.starts_at and a.created_at<p.ends_at),
   'ai_failed',(select count(*) from public.ai_usage a,period p where a.status='failed' and a.created_at>=p.starts_at and a.created_at<p.ends_at),
   'ai_tokens',(select coalesce(sum(a.input_tokens+a.output_tokens),0) from public.ai_usage a,period p where a.created_at>=p.starts_at and a.created_at<p.ends_at),
   'registration_trend',coalesce((select jsonb_agg(jsonb_build_object('date',r.day,'count',r.total) order by r.day) from registrations r),'[]'::jsonb)
 );
$$;
revoke all on function public.admin_platform_summary(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.admin_platform_summary(timestamptz,timestamptz) to service_role;

alter table public.admin_settings add column if not exists logo_url text not null default '';
alter table public.admin_settings add column if not exists app_icon_url text not null default '';
alter table public.admin_settings add column if not exists contact_email text not null default '';
alter table public.admin_settings add column if not exists support_url text not null default '';
alter table public.admin_settings add column if not exists privacy_url text not null default '';
alter table public.admin_settings add column if not exists terms_url text not null default '';
alter table public.admin_settings add column if not exists maintenance_mode boolean not null default false;
alter table public.admin_settings add column if not exists feature_flags jsonb not null default '{"prayer":true,"worship":true,"community":true,"learning":true,"ai":true,"offline":true,"notifications":true}'::jsonb;
alter table public.admin_settings add column if not exists updated_by uuid references auth.users(id) on delete set null;
alter table public.admin_settings drop constraint if exists admin_settings_feature_flags_object_check;
alter table public.admin_settings add constraint admin_settings_feature_flags_object_check check(jsonb_typeof(feature_flags)='object');
update public.admin_settings set feature_flags='{"prayer":true,"worship":true,"community":true,"learning":true,"ai":true,"offline":true,"notifications":true}'::jsonb where feature_flags='{}'::jsonb;

create or replace function public.public_platform_settings()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('app_name',s.app_name,'logo_url',s.logo_url,'app_icon_url',s.app_icon_url,'contact_email',s.contact_email,'support_url',s.support_url,'privacy_url',s.privacy_url,'terms_url',s.terms_url,'maintenance_mode',s.maintenance_mode,'feature_flags',s.feature_flags)
 from public.admin_settings s where s.id=1;
$$;
revoke all on function public.public_platform_settings() from public;
grant execute on function public.public_platform_settings() to anon,authenticated,service_role;

alter table public.admin_roles enable row level security;
alter table public.admin_permissions enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.moderation_actions enable row level security;
revoke all on public.admin_roles,public.admin_permissions,public.admin_audit_logs,public.moderation_actions from anon,authenticated;
grant select on public.admin_roles to authenticated;
grant select on public.admin_audit_logs,public.moderation_actions to authenticated;
grant all on public.admin_roles,public.admin_permissions,public.admin_audit_logs,public.moderation_actions to service_role;
grant select,update on public.admin_settings to authenticated;

create policy "Members can read their own admin role" on public.admin_roles for select to authenticated using(user_id=auth.uid() or public.has_admin_permission('roles.manage'));
create policy "Authorised administrators read permission definitions" on public.admin_permissions for select to authenticated using(public.has_admin_permission('roles.manage'));
create policy "Authorised admins read audit logs" on public.admin_audit_logs for select to authenticated using(public.has_admin_permission('audit.view'));
create policy "Authorised moderators read moderation history" on public.moderation_actions for select to authenticated using(public.has_admin_permission('moderation.review'));
create policy "Platform administrators read settings" on public.admin_settings for select to authenticated using(public.has_admin_permission('settings.manage'));
create policy "Platform administrators update settings" on public.admin_settings for update to authenticated using(public.has_admin_permission('settings.manage')) with check(public.has_admin_permission('settings.manage'));

-- Split financial access from general moderator/content access.
drop policy if exists "Admins manage membership plans" on public.membership_plans;
create policy "Content managers manage membership plans" on public.membership_plans for all to authenticated using(public.has_admin_permission('content.manage')) with check(public.has_admin_permission('content.manage'));
drop policy if exists "Moderators read all digital products" on public.digital_products;
create policy "Content managers read all digital products" on public.digital_products for select to authenticated using(public.has_admin_permission('content.manage'));
drop policy if exists "Admins manage digital products" on public.digital_products;
create policy "Content managers manage digital products" on public.digital_products for all to authenticated using(public.has_admin_permission('content.manage')) with check(public.has_admin_permission('content.manage'));
drop policy if exists "Owners read their payment transactions" on public.payment_transactions;
create policy "Owners and finance staff read transactions" on public.payment_transactions for select to authenticated using(user_id=auth.uid() or public.has_admin_permission('finance.view'));
drop policy if exists "Users read own subscriptions" on public.user_subscriptions;
create policy "Owners and finance staff read subscriptions" on public.user_subscriptions for select to authenticated using(user_id=auth.uid() or public.has_admin_permission('finance.view'));
drop policy if exists "Users read own entitlements" on public.user_entitlements;
create policy "Owners and finance staff read entitlements" on public.user_entitlements for select to authenticated using(user_id=auth.uid() or public.has_admin_permission('finance.view'));
drop policy if exists "Users read own purchases" on public.product_purchases;
create policy "Owners and finance staff read purchases" on public.product_purchases for select to authenticated using(user_id=auth.uid() or public.has_admin_permission('finance.view'));
drop policy if exists "Users read own donations" on public.donation_records;
create policy "Owners and finance staff read donations" on public.donation_records for select to authenticated using(user_id=auth.uid() or public.has_admin_permission('finance.view'));
drop policy if exists "Admins read refunds" on public.refunds;
create policy "Finance staff read refunds" on public.refunds for select to authenticated using(public.has_admin_permission('finance.view'));
drop policy if exists "Moderators read all affiliate partners" on public.affiliate_partners;
create policy "Content managers read all affiliate partners" on public.affiliate_partners for select to authenticated using(public.has_admin_permission('content.manage'));
drop policy if exists "Admins manage affiliate partners" on public.affiliate_partners;
create policy "Content managers manage affiliate partners" on public.affiliate_partners for all to authenticated using(public.has_admin_permission('content.manage')) with check(public.has_admin_permission('content.manage'));
drop policy if exists "Admins read affiliate clicks" on public.affiliate_clicks;
create policy "Finance staff read affiliate clicks" on public.affiliate_clicks for select to authenticated using(public.has_admin_permission('finance.view'));
drop policy if exists "Admins manage affiliate commissions" on public.affiliate_commissions;
create policy "Finance staff manage affiliate commissions" on public.affiliate_commissions for all to authenticated using(public.has_admin_permission('finance.view')) with check(public.has_admin_permission('finance.view'));
drop policy if exists "Moderators read all campaigns" on public.advertising_campaigns;
create policy "Content managers read all campaigns" on public.advertising_campaigns for select to authenticated using(public.has_admin_permission('content.manage'));
drop policy if exists "Admins manage campaigns" on public.advertising_campaigns;
create policy "Content managers manage campaigns" on public.advertising_campaigns for all to authenticated using(public.has_admin_permission('content.manage')) with check(public.has_admin_permission('content.manage'));
drop policy if exists "Admins read ad events" on public.advertising_events;
create policy "Finance and analytics staff read ad events" on public.advertising_events for select to authenticated using(public.has_admin_permission('finance.view') or public.has_admin_permission('analytics.view'));

create or replace function public.get_financial_summary() returns table(currency text,status text,checkout_type text,transactions bigint,gross_kobo bigint) language plpgsql security definer set search_path='' as $$
begin
 if not public.has_admin_permission('finance.view') then raise exception 'Finance permission required'; end if;
 return query select p.currency,p.status,p.checkout_type,count(*),coalesce(sum(p.amount_kobo),0) from public.payment_transactions p group by p.currency,p.status,p.checkout_type order by p.currency,p.status,p.checkout_type;
end $$;
revoke all on function public.get_financial_summary() from public,anon;
grant execute on function public.get_financial_summary() to authenticated,service_role;
