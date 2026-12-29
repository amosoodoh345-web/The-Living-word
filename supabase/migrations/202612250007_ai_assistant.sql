-- Private conversations and saved AI materials. Provider credentials remain in Edge Function secrets.
create table if not exists public.ai_runtime_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default true,
  model text not null default 'gpt-6-luna' check (char_length(model) between 3 and 120),
  free_daily_limit integer not null default 10 check (free_daily_limit between 0 and 500),
  premium_daily_limit integer not null default 60 check (premium_daily_limit between 0 and 2000),
  max_prompt_chars integer not null default 4000 check (max_prompt_chars between 100 and 12000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.ai_runtime_settings(singleton) values(true) on conflict(singleton) do nothing;

create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_lesson_id uuid references public.learning_lessons(id) on delete set null,
  title text not null default 'New conversation' check (char_length(title) between 1 and 160),
  mode text not null default 'question' check (mode in ('question','verse','study','devotional','prayer','learning')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_conversations_owner_updated_idx on public.ai_conversations(user_id,updated_at desc);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_conversation_created_idx on public.ai_messages(conversation_id,created_at);

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  mode text not null check (mode in ('question','verse','study','devotional','prayer','learning')),
  model text not null,
  tier text not null check (tier in ('free','premium')),
  status text not null default 'processing' check (status in ('processing','succeeded','failed')),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  error_code text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists ai_usage_owner_created_idx on public.ai_usage(user_id,created_at desc);
create index if not exists ai_usage_admin_created_idx on public.ai_usage(created_at desc,status);

create table if not exists public.ai_user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider_consent boolean not null default false,
  consented boolean not null default false,
  response_style text not null default 'simple' check (response_style in ('simple','detailed')),
  preferred_mode text not null default 'question' check (preferred_mode in ('question','verse','study','devotional','prayer','learning')),
  updated_at timestamptz not null default now()
);
create table if not exists public.ai_saved_studies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180),
  topic text not null default '',
  content text not null check (char_length(content) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index if not exists ai_saved_studies_owner_created_idx on public.ai_saved_studies(user_id,created_at desc);
create table if not exists public.ai_saved_devotionals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180),
  theme text not null default '',
  content text not null check (char_length(content) between 1 and 20000),
  created_at timestamptz not null default now()
);
create index if not exists ai_saved_devotionals_owner_created_idx on public.ai_saved_devotionals(user_id,created_at desc);
create table if not exists public.ai_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.ai_messages(id) on delete cascade,
  rating smallint not null check (rating in (-1,1)),
  note text not null default '' check (char_length(note)<=1000),
  review_status text not null default 'open' check(review_status in ('open','resolved')),
  created_at timestamptz not null default now(),
  unique(user_id,message_id)
);
create table if not exists public.ai_knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  title text not null check(char_length(btrim(title)) between 1 and 160),
  source_type text not null check(source_type in ('scripture_context','doctrine_note','approved_reference','safety_guidance')),
  content text not null check(char_length(btrim(content)) between 1 and 6000),
  active boolean not null default false,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_knowledge_sources_active_idx on public.ai_knowledge_sources(active,updated_at desc);

alter table public.ai_runtime_settings enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_usage enable row level security;
alter table public.ai_user_preferences enable row level security;
alter table public.ai_saved_studies enable row level security;
alter table public.ai_saved_devotionals enable row level security;
alter table public.ai_feedback enable row level security;
alter table public.ai_knowledge_sources enable row level security;
revoke all on public.ai_runtime_settings,public.ai_conversations,public.ai_messages,public.ai_usage,public.ai_user_preferences,public.ai_saved_studies,public.ai_saved_devotionals,public.ai_feedback,public.ai_knowledge_sources from anon,authenticated;
grant select on public.ai_runtime_settings to authenticated;
grant select,insert,update,delete on public.ai_conversations to authenticated;
grant select on public.ai_messages to authenticated;
grant select on public.ai_usage to authenticated;
grant select,insert,update,delete on public.ai_user_preferences,public.ai_saved_studies,public.ai_saved_devotionals to authenticated;
grant insert,select,update on public.ai_feedback to authenticated;
grant select,insert,update,delete on public.ai_knowledge_sources to authenticated;
grant all on public.ai_runtime_settings,public.ai_conversations,public.ai_messages,public.ai_usage,public.ai_user_preferences,public.ai_saved_studies,public.ai_saved_devotionals,public.ai_feedback,public.ai_knowledge_sources to service_role;

create policy "AI settings visible to signed in users" on public.ai_runtime_settings for select to authenticated using(true);
create policy "Moderators manage AI settings" on public.ai_runtime_settings for update to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Owners manage AI conversations" on public.ai_conversations for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners read conversation messages" on public.ai_messages for select to authenticated using(exists(select 1 from public.ai_conversations c where c.id=conversation_id and c.user_id=auth.uid()));
create policy "Owners read own AI usage" on public.ai_usage for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Moderators read aggregate AI usage" on public.ai_usage for select to authenticated using(public.is_moderator());
create policy "Owners manage AI preferences" on public.ai_user_preferences for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners manage saved AI studies" on public.ai_saved_studies for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners manage saved AI devotionals" on public.ai_saved_devotionals for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners manage own AI feedback" on public.ai_feedback for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select 1 from public.ai_messages m join public.ai_conversations c on c.id=m.conversation_id where m.id=message_id and c.user_id=auth.uid()));
create policy "Moderators review AI feedback" on public.ai_feedback for select to authenticated using(public.is_moderator());
create policy "Moderators update AI feedback status" on public.ai_feedback for update to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Moderators manage approved AI sources" on public.ai_knowledge_sources for all to authenticated using(public.is_moderator()) with check(public.is_moderator());

create or replace function public.claim_ai_usage(p_user_id uuid,p_conversation_id uuid,p_mode text)
returns table(allowed boolean,remaining integer,daily_limit integer,tier text,usage_id uuid,model text,max_prompt_chars integer)
language plpgsql security definer set search_path='' as $$
declare cfg public.ai_runtime_settings%rowtype; is_premium boolean; used_count integer; new_usage uuid;
begin
  if p_mode not in ('question','verse','study','devotional','prayer','learning') then raise exception 'Invalid AI mode'; end if;
  select * into cfg from public.ai_runtime_settings where singleton=true;
  if not found or not cfg.enabled then return query select false,0,0,'free'::text,null::uuid,coalesce(cfg.model,'gpt-6-luna'),coalesce(cfg.max_prompt_chars,4000); return; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,0));
  select exists(select 1 from public.user_entitlements e where e.user_id=p_user_id and e.entitlement_key='premium:all' and (e.expires_at is null or e.expires_at>now()))
    or exists(select 1 from public.premium_entitlements e where e.user_id=p_user_id and e.active and (e.valid_until is null or e.valid_until>now()))
    or exists(select 1 from public.learning_entitlements e where e.user_id=p_user_id and e.active and (e.valid_until is null or e.valid_until>now()))
  into is_premium;
  daily_limit:=case when is_premium then cfg.premium_daily_limit else cfg.free_daily_limit end;
  tier:=case when is_premium then 'premium' else 'free' end;
  select count(*)::integer into used_count from public.ai_usage u where u.user_id=p_user_id and u.created_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
  if used_count>=daily_limit then return query select false,0,daily_limit,tier,null::uuid,cfg.model,cfg.max_prompt_chars; return; end if;
  insert into public.ai_usage(user_id,conversation_id,mode,model,tier,status) values(p_user_id,p_conversation_id,p_mode,cfg.model,tier,'processing') returning id into new_usage;
  return query select true,greatest(0,daily_limit-used_count-1),daily_limit,tier,new_usage,cfg.model,cfg.max_prompt_chars;
end $$;
revoke all on function public.claim_ai_usage(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_ai_usage(uuid,uuid,text) to service_role;

create or replace function public.finish_ai_usage(p_usage_id uuid,p_status text,p_input_tokens integer default 0,p_output_tokens integer default 0,p_error_code text default null)
returns void language sql security definer set search_path='' as $$
  update public.ai_usage set status=case when p_status='succeeded' then 'succeeded' else 'failed' end,input_tokens=greatest(0,coalesce(p_input_tokens,0)),output_tokens=greatest(0,coalesce(p_output_tokens,0)),error_code=left(p_error_code,80),finished_at=now() where id=p_usage_id;
$$;
revoke all on function public.finish_ai_usage(uuid,text,integer,integer,text) from public,anon,authenticated;
grant execute on function public.finish_ai_usage(uuid,text,integer,integer,text) to service_role;
