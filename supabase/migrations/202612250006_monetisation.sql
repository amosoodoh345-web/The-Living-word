-- Configurable Paystack checkout, membership, products, donations, affiliates and ads.
create table if not exists public.membership_plans (
  id uuid primary key default gen_random_uuid(), slug text not null unique,
  name text not null check(char_length(btrim(name)) between 1 and 100), description text not null default '',
  billing_interval text not null check(billing_interval in ('monthly','annual')),
  amount_kobo integer not null check(amount_kobo>0), currency text not null default 'NGN' check(currency in ('NGN','USD','GHS','KES','ZAR')),
  duration_days integer not null check(duration_days between 1 and 366), provider_plan_code text,
  benefits jsonb not null default '[]'::jsonb, active boolean not null default false,
  created_by uuid references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.digital_products (
  id uuid primary key default gen_random_uuid(), slug text not null unique,
  title text not null check(char_length(btrim(title)) between 1 and 160), description text not null default '',
  product_type text not null check(product_type in ('ebook','study_guide','course','seminar','download','other')),
  amount_kobo integer not null check(amount_kobo>0), currency text not null default 'NGN' check(currency in ('NGN','USD','GHS','KES','ZAR')),
  related_course_id uuid references public.learning_courses(id) on delete set null,
  storage_path text, preview text not null default '', included_in_premium boolean not null default false, active boolean not null default false,
  created_by uuid references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete restrict,
  reference text not null unique, provider text not null default 'paystack' check(provider='paystack'),
  checkout_type text not null check(checkout_type in ('subscription','product','donation')),
  plan_id uuid references public.membership_plans(id), product_id uuid references public.digital_products(id),
  amount_kobo integer not null check(amount_kobo>0), currency text not null,
  status text not null default 'pending' check(status in ('pending','success','failed','cancelled','refunded','reversed')),
  provider_transaction_id text, gateway_mode text check(gateway_mode in ('test','live')),
  metadata jsonb not null default '{}'::jsonb, failure_reason text, verified_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check((checkout_type='subscription' and plan_id is not null and product_id is null) or (checkout_type='product' and product_id is not null and plan_id is null) or (checkout_type='donation' and plan_id is null and product_id is null))
);
create index if not exists payment_transactions_owner_idx on public.payment_transactions(user_id,created_at desc);
create index if not exists payment_transactions_status_idx on public.payment_transactions(status,created_at desc);

create table if not exists public.payment_webhook_events (
  provider_event_id text primary key, event_type text not null, payload_hash text not null,
  status text not null default 'received' check(status in ('received','processed','ignored','failed')),
  processed_at timestamptz, error text, created_at timestamptz not null default now()
);

create table if not exists public.user_subscriptions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null references public.membership_plans(id), status text not null check(status in ('active','non_renewing','expired','past_due','cancelled')),
  started_at timestamptz not null default now(), current_period_end timestamptz not null,
  provider_customer_code text, provider_subscription_code text unique, last_transaction_id uuid references public.payment_transactions(id),
  cancel_at_period_end boolean not null default false, cancelled_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists user_subscriptions_one_live_idx on public.user_subscriptions(user_id) where status in ('active','non_renewing','past_due');

create table if not exists public.user_entitlements (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  entitlement_key text not null, product_id uuid references public.digital_products(id) on delete cascade,
  source text not null check(source in ('subscription','purchase','admin_grant')),
  transaction_id uuid references public.payment_transactions(id), expires_at timestamptz,
  created_at timestamptz not null default now(), unique(user_id,entitlement_key,product_id)
);
create index if not exists user_entitlements_owner_idx on public.user_entitlements(user_id,entitlement_key,expires_at);
create unique index if not exists user_entitlements_membership_unique on public.user_entitlements(user_id,entitlement_key) where product_id is null;

create table if not exists public.product_purchases (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.digital_products(id), transaction_id uuid not null unique references public.payment_transactions(id),
  purchased_at timestamptz not null default now(), unique(user_id,product_id,transaction_id)
);
create table if not exists public.donation_records (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete restrict,
  project text not null default 'General support' check(char_length(btrim(project)) between 1 and 120),
  transaction_id uuid not null unique references public.payment_transactions(id), created_at timestamptz not null default now()
);
create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(), transaction_id uuid not null references public.payment_transactions(id),
  amount_kobo integer not null check(amount_kobo>0), reason text not null default '',
  status text not null default 'pending' check(status in ('pending','processing','processed','failed')), provider_reference text,
  created_by uuid references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists refunds_provider_ref_idx on public.refunds(provider_reference) where provider_reference is not null;

create table if not exists public.payment_provider_secrets (
  subscription_id uuid primary key references public.user_subscriptions(id) on delete cascade,
  provider_email_token text not null, updated_at timestamptz not null default now()
);

create table if not exists public.affiliate_partners (
  id uuid primary key default gen_random_uuid(), name text not null, description text not null default '',
  product_url text not null, disclosure text not null default 'SHEKINA may receive a commission from this link.',
  active boolean not null default false, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.affiliate_clicks (
  id uuid primary key default gen_random_uuid(), partner_id uuid not null references public.affiliate_partners(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, clicked_at timestamptz not null default now(),
  click_date date generated always as ((clicked_at at time zone 'UTC')::date) stored
);
create unique index if not exists affiliate_click_once_daily_idx on public.affiliate_clicks(partner_id,user_id,click_date);
create table if not exists public.affiliate_commissions (
  id uuid primary key default gen_random_uuid(), partner_id uuid not null references public.affiliate_partners(id),
  external_reference text not null unique, amount_kobo integer not null check(amount_kobo>=0), currency text not null,
  status text not null check(status in ('pending','confirmed','paid','reversed')), occurred_at timestamptz not null default now(),
  recorded_by uuid references auth.users(id)
);

create table if not exists public.advertising_campaigns (
  id uuid primary key default gen_random_uuid(), sponsor text not null, title text not null, body text not null,
  placement text not null check(placement in ('home','marketplace','community')),
  destination_url text not null, starts_at timestamptz not null, ends_at timestamptz not null,
  active boolean not null default false, created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  check(ends_at>starts_at)
);
create table if not exists public.advertising_events (
  id uuid primary key default gen_random_uuid(), campaign_id uuid not null references public.advertising_campaigns(id) on delete cascade,
  event_type text not null check(event_type in ('impression','click')), user_id uuid not null references auth.users(id) on delete cascade,
  occurred_at timestamptz not null default now(), event_date date generated always as ((occurred_at at time zone 'UTC')::date) stored
);
create unique index if not exists advertising_event_once_daily_idx on public.advertising_events(campaign_id,event_type,user_id,event_date);

alter table public.membership_plans enable row level security;
alter table public.digital_products enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.payment_webhook_events enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.user_entitlements enable row level security;
alter table public.product_purchases enable row level security;
alter table public.donation_records enable row level security;
alter table public.refunds enable row level security;
alter table public.payment_provider_secrets enable row level security;
alter table public.affiliate_partners enable row level security;
alter table public.affiliate_clicks enable row level security;
alter table public.affiliate_commissions enable row level security;
alter table public.advertising_campaigns enable row level security;
alter table public.advertising_events enable row level security;

revoke all on public.membership_plans,public.digital_products,public.payment_transactions,public.payment_webhook_events,public.user_subscriptions,public.user_entitlements,public.product_purchases,public.donation_records,public.refunds,public.payment_provider_secrets,public.affiliate_partners,public.affiliate_clicks,public.affiliate_commissions,public.advertising_campaigns,public.advertising_events from anon,authenticated;
grant select on public.membership_plans,public.digital_products,public.affiliate_partners,public.advertising_campaigns to anon,authenticated;
grant select on public.payment_transactions,public.user_subscriptions,public.user_entitlements,public.product_purchases,public.donation_records to authenticated;
grant select,insert,update,delete on public.membership_plans,public.digital_products,public.affiliate_partners,public.affiliate_commissions,public.advertising_campaigns to authenticated;
grant select on public.affiliate_clicks,public.advertising_events,public.refunds to authenticated;
grant all on public.membership_plans,public.digital_products,public.payment_transactions,public.payment_webhook_events,public.user_subscriptions,public.user_entitlements,public.product_purchases,public.donation_records,public.refunds,public.payment_provider_secrets,public.affiliate_partners,public.affiliate_clicks,public.affiliate_commissions,public.advertising_campaigns,public.advertising_events to service_role;

create policy "Public read active membership plans" on public.membership_plans for select to anon,authenticated using(active);
create policy "Moderators read all membership plans" on public.membership_plans for select to authenticated using(public.is_moderator());
create policy "Admins manage membership plans" on public.membership_plans for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Public read active digital products" on public.digital_products for select to anon,authenticated using(active);
create policy "Moderators read all digital products" on public.digital_products for select to authenticated using(public.is_moderator());
create policy "Admins manage digital products" on public.digital_products for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Owners read their payment transactions" on public.payment_transactions for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Users read own subscriptions" on public.user_subscriptions for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Users read own entitlements" on public.user_entitlements for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Users read own purchases" on public.product_purchases for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Users read own donations" on public.donation_records for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Admins read refunds" on public.refunds for select to authenticated using(public.is_moderator());
create policy "Public read active affiliate partners" on public.affiliate_partners for select to anon,authenticated using(active);
create policy "Moderators read all affiliate partners" on public.affiliate_partners for select to authenticated using(public.is_moderator());
create policy "Admins manage affiliate partners" on public.affiliate_partners for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Admins read affiliate clicks" on public.affiliate_clicks for select to authenticated using(public.is_moderator());
create policy "Admins manage affiliate commissions" on public.affiliate_commissions for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Public read active campaigns" on public.advertising_campaigns for select to anon,authenticated using(active and now() between starts_at and ends_at);
create policy "Moderators read all campaigns" on public.advertising_campaigns for select to authenticated using(public.is_moderator());
create policy "Admins manage campaigns" on public.advertising_campaigns for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Admins read ad events" on public.advertising_events for select to authenticated using(public.is_moderator());

create or replace function public.get_financial_summary() returns table(currency text,status text,checkout_type text,transactions bigint,gross_kobo bigint) language plpgsql security definer set search_path='' as $$
begin
 if not public.is_moderator() then raise exception 'Administrator access required'; end if;
 return query select p.currency,p.status,p.checkout_type,count(*),coalesce(sum(p.amount_kobo),0) from public.payment_transactions p group by p.currency,p.status,p.checkout_type order by p.currency,p.status,p.checkout_type;
end $$;
revoke all on function public.get_financial_summary() from public,anon;
grant execute on function public.get_financial_summary() to authenticated;

create or replace function public.has_active_membership() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.user_subscriptions s where s.user_id=(select auth.uid()) and s.status in ('active','non_renewing','past_due') and s.current_period_end>now());
$$;
revoke all on function public.has_active_membership() from public,anon;
grant execute on function public.has_active_membership() to authenticated;

create or replace function public.fulfill_verified_payment(
  transaction_uuid uuid, verified_amount integer, verified_currency text, provider_id text,
  customer_code text default null, subscription_code text default null
) returns text language plpgsql security definer set search_path='' as $$
declare tx public.payment_transactions%rowtype; plan_row public.membership_plans%rowtype; product_row public.digital_products%rowtype; sub_row public.user_subscriptions%rowtype; until_at timestamptz;
begin
  select * into tx from public.payment_transactions where id=transaction_uuid for update;
  if not found then raise exception 'Transaction not found'; end if;
  if tx.status='success' then return 'already_fulfilled'; end if;
  if tx.status<>'pending' or tx.amount_kobo<>verified_amount or tx.currency<>verified_currency then raise exception 'Verified payment does not match pending transaction'; end if;
  update public.payment_transactions set status='success',provider_transaction_id=provider_id,verified_at=now(),updated_at=now() where id=tx.id;
  if tx.checkout_type='subscription' then
    select * into plan_row from public.membership_plans where id=tx.plan_id;
    if not found then raise exception 'Membership plan is no longer active'; end if;
    until_at:=now()+make_interval(days=>plan_row.duration_days);
    select * into sub_row from public.user_subscriptions where user_id=tx.user_id and status in ('active','non_renewing','past_due') order by created_at desc limit 1 for update;
    if found and (subscription_code is null or sub_row.provider_subscription_code is null or sub_row.provider_subscription_code=subscription_code) then
      update public.user_subscriptions set plan_id=plan_row.id,status='active',current_period_end=until_at,provider_customer_code=coalesce(customer_code,provider_customer_code),provider_subscription_code=coalesce(subscription_code,provider_subscription_code),last_transaction_id=tx.id,cancel_at_period_end=false,cancelled_at=null,updated_at=now() where id=sub_row.id;
    else
      if found then update public.user_subscriptions set status='expired',updated_at=now() where id=sub_row.id; end if;
      insert into public.user_subscriptions(user_id,plan_id,status,started_at,current_period_end,provider_customer_code,provider_subscription_code,last_transaction_id)
      values(tx.user_id,plan_row.id,'active',now(),until_at,customer_code,subscription_code,tx.id);
    end if;
    update public.user_entitlements set expires_at=until_at,source='subscription',transaction_id=tx.id where user_id=tx.user_id and entitlement_key='premium:all' and product_id is null;
    if not found then insert into public.user_entitlements(user_id,entitlement_key,source,transaction_id,expires_at) values(tx.user_id,'premium:all','subscription',tx.id,until_at); end if;
    insert into public.premium_entitlements(user_id,active,valid_until) values(tx.user_id,true,until_at) on conflict(user_id) do update set active=true,valid_until=excluded.valid_until;
    insert into public.community_entitlements(user_id,active,valid_until) values(tx.user_id,true,until_at) on conflict(user_id) do update set active=true,valid_until=excluded.valid_until,updated_at=now();
    insert into public.learning_entitlements(user_id,active,valid_until) values(tx.user_id,true,until_at) on conflict(user_id) do update set active=true,valid_until=excluded.valid_until,updated_at=now();
    return 'membership_activated';
  elsif tx.checkout_type='product' then
    select * into product_row from public.digital_products where id=tx.product_id;
    if not found then raise exception 'Digital product is no longer available'; end if;
    insert into public.product_purchases(user_id,product_id,transaction_id) values(tx.user_id,product_row.id,tx.id) on conflict(transaction_id) do nothing;
    insert into public.user_entitlements(user_id,entitlement_key,product_id,source,transaction_id) values(tx.user_id,'product:'||product_row.id::text,product_row.id,'purchase',tx.id) on conflict(user_id,entitlement_key,product_id) do nothing;
    if product_row.related_course_id is not null then
      insert into public.learning_access(user_id,course_id,access_type,valid_until) values(tx.user_id,product_row.related_course_id,'purchase',null) on conflict(user_id,course_id,access_type) do nothing;
    end if;
    return 'product_granted';
  else
    insert into public.donation_records(user_id,project,transaction_id) values(tx.user_id,coalesce(nullif(tx.metadata->>'project',''),'General support'),tx.id) on conflict(transaction_id) do nothing;
    return 'donation_recorded';
  end if;
end $$;
revoke all on function public.fulfill_verified_payment(uuid,integer,text,text,text,text) from public,anon,authenticated;
grant execute on function public.fulfill_verified_payment(uuid,integer,text,text,text,text) to service_role;

comment on table public.payment_provider_secrets is 'Service-role only Paystack cancellation tokens; never returned to client sessions.';
comment on table public.payment_webhook_events is 'Idempotency and audit records written by the verified Paystack webhook handler.';
