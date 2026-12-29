-- Community data. No email, auth metadata, or private profile field is exposed.
create table if not exists public.community_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null default 'Member' check(char_length(btrim(display_name)) between 1 and 80),
 bio text not null default '' check(char_length(bio)<=500), avatar_url text,
 interests text[] not null default '{}', favourite_verse text not null default '' check(char_length(favourite_verse)<=180),
 is_public boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.community_groups (
 id uuid primary key default gen_random_uuid(), name text not null unique, description text not null default '', premium boolean not null default false,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
insert into public.community_groups(name,description) values
 ('Bible Study','Read Scripture together and share thoughtful discussion.'),('Youth Fellowship','A place for young people to grow in faith and friendship.'),('Prayer Groups','Encourage one another through prayer.'),('Worship Teams','Connect around music, service, and worship.'),('Christian Entrepreneurs','Faith, work, and ethical enterprise.'),('Marriage and Family','Support for family life and relationships.'),('New Believers','A welcoming place to learn the foundations of faith.'),('Church Communities','Connect with local Christian communities.') on conflict(name) do nothing;
create table if not exists public.community_group_members (
 group_id uuid not null references public.community_groups(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
 role text not null default 'member' check(role in ('member','admin')), joined_at timestamptz not null default now(), primary key(group_id,user_id)
);
create table if not exists public.community_posts (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 group_id uuid references public.community_groups(id) on delete set null, post_type text not null default 'text' check(post_type in ('text','verse','testimony','worship')),
 body text not null check(char_length(btrim(body)) between 1 and 5000), visibility text not null default 'public' check(visibility in ('public','private')),
 status text not null default 'pending' check(status in ('pending','approved','rejected')), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists community_posts_feed_idx on public.community_posts(created_at desc) where visibility='public' and status='approved';
create table if not exists public.community_comments (
 id uuid primary key default gen_random_uuid(), post_id uuid not null references public.community_posts(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, body text not null check(char_length(btrim(body)) between 1 and 2000),
 status text not null default 'approved' check(status in ('pending','approved','rejected')), created_at timestamptz not null default now()
);
create table if not exists public.community_reactions (
 post_id uuid not null references public.community_posts(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
 reaction text not null default 'amen' check(reaction in ('amen','love','pray')), created_at timestamptz not null default now(), primary key(post_id,user_id,reaction)
);
create table if not exists public.community_blocks (
 blocker_id uuid not null references auth.users(id) on delete cascade, blocked_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(), primary key(blocker_id,blocked_id), check(blocker_id<>blocked_id)
);
create table if not exists public.community_conversations (
 id uuid primary key default gen_random_uuid(), participant_one uuid not null references auth.users(id) on delete cascade,
 participant_two uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(participant_one<>participant_two), unique(participant_one,participant_two)
);
create table if not exists public.community_messages (
 id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.community_conversations(id) on delete cascade,
 sender_id uuid not null references auth.users(id) on delete cascade, body text not null check(char_length(btrim(body)) between 1 and 4000),
 read_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.community_events (
 id uuid primary key default gen_random_uuid(), organizer_id uuid not null references auth.users(id) on delete cascade,
 group_id uuid references public.community_groups(id) on delete set null, title text not null check(char_length(btrim(title)) between 1 and 160),
 description text not null check(char_length(btrim(description)) between 1 and 4000), starts_at timestamptz not null,
 location text not null default '', online_url text, status text not null default 'pending' check(status in ('pending','published','rejected')),
 created_at timestamptz not null default now()
);
create table if not exists public.community_event_attendees (
 event_id uuid not null references public.community_events(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(), primary key(event_id,user_id)
);
create table if not exists public.community_reports (
 id uuid primary key default gen_random_uuid(), reporter_id uuid not null references auth.users(id) on delete cascade,
 target_type text not null check(target_type in ('post','comment','user','message','event')), target_id uuid not null,
 reason text not null check(char_length(btrim(reason)) between 1 and 1000), status text not null default 'open' check(status in ('open','resolved','dismissed')), created_at timestamptz not null default now()
);
create table if not exists public.community_entitlements (
 user_id uuid primary key references auth.users(id) on delete cascade, active boolean not null default false, valid_until timestamptz, updated_at timestamptz not null default now()
);
create or replace function public.has_community_premium() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.community_entitlements e where e.user_id=(select auth.uid()) and e.active and (e.valid_until is null or e.valid_until>now()));
$$;
revoke all on function public.has_community_premium() from public,anon;
grant execute on function public.has_community_premium() to anon,authenticated;
create or replace function public.is_community_group_admin(group_uuid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.community_group_members m where m.group_id=group_uuid and m.user_id=(select auth.uid()) and m.role='admin');
$$;
revoke all on function public.is_community_group_admin(uuid) from public,anon;
grant execute on function public.is_community_group_admin(uuid) to authenticated;

do $$ declare t text; begin foreach t in array array['community_profiles','community_groups','community_group_members','community_posts','community_comments','community_reactions','community_blocks','community_conversations','community_messages','community_events','community_event_attendees','community_reports','community_entitlements'] loop execute format('alter table public.%I enable row level security',t); execute format('revoke all on public.%I from anon,authenticated',t); end loop; end $$;
grant select on public.community_profiles,public.community_groups,public.community_posts,public.community_comments,public.community_reactions,public.community_events to anon,authenticated;
grant insert,update,delete on public.community_profiles,public.community_group_members,public.community_posts,public.community_comments,public.community_reactions,public.community_blocks,public.community_conversations,public.community_events,public.community_event_attendees,public.community_reports to authenticated;
grant select,insert,delete on public.community_group_members,public.community_posts,public.community_comments,public.community_reactions,public.community_blocks,public.community_conversations,public.community_messages,public.community_event_attendees,public.community_reports to authenticated;
grant update(read_at) on public.community_messages to authenticated;

create policy "Public profiles only" on public.community_profiles for select to anon,authenticated using(is_public or user_id=auth.uid());
create policy "Owners manage profile" on public.community_profiles for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Public groups visible when eligible" on public.community_groups for select to anon,authenticated using(not premium or (auth.uid() is not null and public.has_community_premium()));
create policy "Moderators manage groups" on public.community_groups for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Members read eligible group roster" on public.community_group_members for select to authenticated using(user_id=auth.uid() or (not exists(select 1 from public.community_groups g where g.id=group_id and g.premium) or public.has_community_premium()) or public.is_community_group_admin(group_id) or public.is_moderator());
create policy "Members join eligible groups" on public.community_group_members for insert to authenticated with check(user_id=auth.uid() and role='member' and exists(select 1 from public.community_groups g where g.id=group_id and (not g.premium or public.has_community_premium())));
create policy "Members leave groups or admins manage roster" on public.community_group_members for delete to authenticated using(user_id=auth.uid() or public.is_community_group_admin(group_id) or public.is_moderator());
create policy "Moderators manage group roster" on public.community_group_members for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Group admins update roster roles" on public.community_group_members for update to authenticated using(public.is_community_group_admin(group_id)) with check(public.is_community_group_admin(group_id));
create policy "Read approved public posts" on public.community_posts for select to anon,authenticated using(visibility='public' and status='approved');
create policy "Owners read own posts" on public.community_posts for select to authenticated using(user_id=auth.uid());
create policy "Moderators read all posts" on public.community_posts for select to authenticated using(public.is_moderator());
create policy "Group admins review group posts" on public.community_posts for select to authenticated using(group_id is not null and public.is_community_group_admin(group_id));
create policy "Members submit posts for review" on public.community_posts for insert to authenticated with check(user_id=auth.uid() and status='pending' and (group_id is null or exists(select 1 from public.community_group_members m where m.group_id=community_posts.group_id and m.user_id=auth.uid())));
create policy "Owners edit own pending posts" on public.community_posts for update to authenticated using(user_id=auth.uid() and status='pending') with check(user_id=auth.uid() and status='pending');
create policy "Moderators moderate posts" on public.community_posts for update to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Group admins moderate group posts" on public.community_posts for update to authenticated using(group_id is not null and public.is_community_group_admin(group_id)) with check(group_id is not null and public.is_community_group_admin(group_id));
create policy "Owners delete own posts" on public.community_posts for delete to authenticated using(user_id=auth.uid());
create policy "Moderators delete posts" on public.community_posts for delete to authenticated using(public.is_moderator());
create policy "Group admins delete group posts" on public.community_posts for delete to authenticated using(group_id is not null and public.is_community_group_admin(group_id));
create policy "Read comments on readable posts" on public.community_comments for select to anon,authenticated using(status='approved' and exists(select 1 from public.community_posts p where p.id=post_id and p.visibility='public' and p.status='approved'));
create policy "Authors read own comments" on public.community_comments for select to authenticated using(user_id=auth.uid());
create policy "Moderators read comments" on public.community_comments for select to authenticated using(public.is_moderator());
create policy "Members comment on approved posts" on public.community_comments for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.community_posts p where p.id=post_id and p.visibility='public' and p.status='approved'));
create policy "Owners delete comments" on public.community_comments for delete to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Read reactions on public posts" on public.community_reactions for select to anon,authenticated using(exists(select 1 from public.community_posts p where p.id=post_id and p.visibility='public' and p.status='approved'));
create policy "Members react to public posts" on public.community_reactions for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.community_posts p where p.id=post_id and p.visibility='public' and p.status='approved'));
create policy "Members remove own reactions" on public.community_reactions for delete to authenticated using(user_id=auth.uid());
create policy "Owners manage blocks" on public.community_blocks for all to authenticated using(blocker_id=auth.uid()) with check(blocker_id=auth.uid());
create policy "Participants read conversations" on public.community_conversations for select to authenticated using(auth.uid() in (participant_one,participant_two));
create policy "Members start conversations" on public.community_conversations for insert to authenticated with check(auth.uid() in (participant_one,participant_two) and not exists(select 1 from public.community_blocks b where (b.blocker_id=participant_one and b.blocked_id=participant_two) or (b.blocker_id=participant_two and b.blocked_id=participant_one)));
create policy "Participants read messages" on public.community_messages for select to authenticated using(exists(select 1 from public.community_conversations c where c.id=conversation_id and auth.uid() in (c.participant_one,c.participant_two)));
create policy "Unblocked participants send messages" on public.community_messages for insert to authenticated with check(sender_id=auth.uid() and exists(select 1 from public.community_conversations c where c.id=conversation_id and auth.uid() in (c.participant_one,c.participant_two) and not exists(select 1 from public.community_blocks b where (b.blocker_id=c.participant_one and b.blocked_id=c.participant_two) or (b.blocker_id=c.participant_two and b.blocked_id=c.participant_one))));
create policy "Participants mark messages read" on public.community_messages for update to authenticated using(exists(select 1 from public.community_conversations c where c.id=conversation_id and auth.uid() in (c.participant_one,c.participant_two))) with check(exists(select 1 from public.community_conversations c where c.id=conversation_id and auth.uid() in (c.participant_one,c.participant_two)));
create policy "Read published events" on public.community_events for select to anon,authenticated using(status='published');
create policy "Organizers read own events" on public.community_events for select to authenticated using(organizer_id=auth.uid());
create policy "Moderators read all events" on public.community_events for select to authenticated using(public.is_moderator());
create policy "Members submit events for review" on public.community_events for insert to authenticated with check(organizer_id=auth.uid() and status='pending');
create policy "Organizers edit pending events" on public.community_events for update to authenticated using(organizer_id=auth.uid() and status='pending') with check(organizer_id=auth.uid() and status='pending');
create policy "Moderators publish events" on public.community_events for update to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Members register for public events" on public.community_event_attendees for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.community_events e where e.id=event_id and e.status='published'));
create policy "Members leave or view own registration" on public.community_event_attendees for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Members cancel registration" on public.community_event_attendees for delete to authenticated using(user_id=auth.uid());
create policy "Members file reports" on public.community_reports for insert to authenticated with check(reporter_id=auth.uid());
create policy "Members read own reports" on public.community_reports for select to authenticated using(reporter_id=auth.uid());
create policy "Moderators review reports" on public.community_reports for all to authenticated using(public.is_moderator()) with check(public.is_moderator());

-- Per-account write throttles reduce duplicate submissions and spam.
create or replace function public.community_write_throttle() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid; recent_count integer; limit_count integer; window_size interval;
begin
 if tg_table_name='community_messages' then actor:=new.sender_id; limit_count:=30; window_size:=interval '1 minute';
 elsif tg_table_name='community_comments' then actor:=new.user_id; limit_count:=12; window_size:=interval '5 minutes';
 else actor:=new.user_id; limit_count:=5; window_size:=interval '10 minutes'; end if;
 if tg_table_name='community_messages' then select count(*) into recent_count from public.community_messages where sender_id=actor and created_at>now()-window_size;
 elsif tg_table_name='community_comments' then select count(*) into recent_count from public.community_comments where user_id=actor and created_at>now()-window_size;
 else select count(*) into recent_count from public.community_posts where user_id=actor and created_at>now()-window_size; end if;
 if recent_count>=limit_count then raise exception 'Please wait a little before posting again.' using errcode='P0001'; end if;
 return new;
end $$;
revoke all on function public.community_write_throttle() from public,anon,authenticated;
drop trigger if exists community_posts_throttle on public.community_posts;
create trigger community_posts_throttle before insert on public.community_posts for each row execute function public.community_write_throttle();
drop trigger if exists community_comments_throttle on public.community_comments;
create trigger community_comments_throttle before insert on public.community_comments for each row execute function public.community_write_throttle();
drop trigger if exists community_messages_throttle on public.community_messages;
create trigger community_messages_throttle before insert on public.community_messages for each row execute function public.community_write_throttle();
