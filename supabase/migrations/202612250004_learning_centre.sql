-- Learning Centre. Course and media content is published only by approved
-- instructors/moderators. Paid access is provisioned by a trusted backend.
create table if not exists public.learning_instructors (
 user_id uuid primary key references auth.users(id) on delete cascade, display_name text not null check(char_length(btrim(display_name)) between 1 and 100),
 bio text not null default '' check(char_length(bio)<=3000), avatar_url text, expertise text[] not null default '{}', approved boolean not null default false, created_at timestamptz not null default now()
);
create table if not exists public.learning_courses (
 id uuid primary key default gen_random_uuid(), instructor_id uuid references public.learning_instructors(user_id) on delete set null,
 title text not null check(char_length(btrim(title)) between 1 and 180), description text not null default '', category text not null,
 difficulty text not null default 'beginner' check(difficulty in ('beginner','intermediate','advanced')), thumbnail_url text,
 premium boolean not null default false, status text not null default 'draft' check(status in ('draft','published','archived')),
 completion_percent integer not null default 100 check(completion_percent between 1 and 100), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.learning_modules (
 id uuid primary key default gen_random_uuid(), course_id uuid not null references public.learning_courses(id) on delete cascade,
 title text not null, description text not null default '', position integer not null default 0
);
create table if not exists public.learning_lessons (
 id uuid primary key default gen_random_uuid(), module_id uuid not null references public.learning_modules(id) on delete cascade,
 title text not null, description text not null default '', scripture text, content text not null default '', video_url text, audio_url text,
 material_url text, lesson_type text not null default 'reading' check(lesson_type in ('reading','video','audio','teaching')),
 duration_minutes integer, position integer not null default 0, published boolean not null default false
);
create table if not exists public.learning_enrollments (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 course_id uuid not null references public.learning_courses(id) on delete cascade, enrolled_at timestamptz not null default now(), unique(user_id,course_id)
);
create table if not exists public.learning_progress (
 user_id uuid not null references auth.users(id) on delete cascade, lesson_id uuid not null references public.learning_lessons(id) on delete cascade,
 completed boolean not null default false, completed_at timestamptz, updated_at timestamptz not null default now(), primary key(user_id,lesson_id)
);
create table if not exists public.learning_bookmarks (
 user_id uuid not null references auth.users(id) on delete cascade, lesson_id uuid not null references public.learning_lessons(id) on delete cascade,
 created_at timestamptz not null default now(), primary key(user_id,lesson_id)
);
create table if not exists public.learning_notes (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 lesson_id uuid not null references public.learning_lessons(id) on delete cascade, body text not null check(char_length(body)<=8000), updated_at timestamptz not null default now()
);
create unique index if not exists learning_notes_owner_lesson_idx on public.learning_notes(user_id,lesson_id);
create table if not exists public.learning_quizzes (
 id uuid primary key default gen_random_uuid(), lesson_id uuid not null references public.learning_lessons(id) on delete cascade,
 title text not null, pass_score integer not null default 70 check(pass_score between 1 and 100), published boolean not null default false
);
create table if not exists public.learning_questions (
 id uuid primary key default gen_random_uuid(), quiz_id uuid not null references public.learning_quizzes(id) on delete cascade,
 prompt text not null, choices jsonb not null check(jsonb_typeof(choices)='array' and jsonb_array_length(choices)>=2),
 correct_index integer not null check(correct_index>=0 and correct_index<jsonb_array_length(choices)), explanation text not null default '', position integer not null default 0
);
create table if not exists public.learning_attempts (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 quiz_id uuid not null references public.learning_quizzes(id) on delete cascade, score integer not null check(score between 0 and 100), passed boolean not null, submitted_at timestamptz not null default now()
);
create table if not exists public.learning_answers (
 attempt_id uuid not null references public.learning_attempts(id) on delete cascade, question_id uuid not null references public.learning_questions(id) on delete cascade,
 selected_index integer not null, correct boolean not null, primary key(attempt_id,question_id)
);
create table if not exists public.learning_certificates (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 course_id uuid not null references public.learning_courses(id) on delete cascade, issued_at timestamptz not null default now(), unique(user_id,course_id)
);
create table if not exists public.learning_access (
 user_id uuid not null references auth.users(id) on delete cascade, course_id uuid not null references public.learning_courses(id) on delete cascade,
 access_type text not null check(access_type in ('purchase','subscription','scholarship')), valid_until timestamptz, primary key(user_id,course_id,access_type)
);
create table if not exists public.learning_entitlements (
 user_id uuid primary key references auth.users(id) on delete cascade, active boolean not null default false, valid_until timestamptz, updated_at timestamptz not null default now()
);
create or replace function public.has_active_learning_premium() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.learning_entitlements e where e.user_id=(select auth.uid()) and e.active and (e.valid_until is null or e.valid_until>now()));
$$;
revoke all on function public.has_active_learning_premium() from public,anon;
grant execute on function public.has_active_learning_premium() to anon,authenticated;
create table if not exists public.learning_events (
 id uuid primary key default gen_random_uuid(), title text not null, description text not null default '', starts_at timestamptz not null,
 location text not null default '', online_url text, capacity integer, premium boolean not null default false, published boolean not null default false,
 created_by uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now()
);
create table if not exists public.learning_event_registrations (
 event_id uuid not null references public.learning_events(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
 attended boolean not null default false, registered_at timestamptz not null default now(), primary key(event_id,user_id)
);

create or replace function public.can_access_learning_course(course_uuid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.learning_courses c where c.id=course_uuid and (not c.premium or exists(select 1 from public.learning_access a where a.user_id=(select auth.uid()) and a.course_id=c.id and (a.valid_until is null or a.valid_until>now())) or exists(select 1 from public.learning_entitlements e where e.user_id=(select auth.uid()) and e.active and (e.valid_until is null or e.valid_until>now()))));
$$;
revoke all on function public.can_access_learning_course(uuid) from public,anon;
grant execute on function public.can_access_learning_course(uuid) to authenticated;

create or replace function public.submit_learning_quiz(quiz_uuid uuid, submitted jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare q record; answer jsonb; selected integer; total integer:=0; correct_count integer:=0; score_value integer; pass_value boolean; attempt_uuid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if not exists(select 1 from public.learning_quizzes q join public.learning_lessons l on l.id=q.lesson_id join public.learning_modules m on m.id=l.module_id join public.learning_enrollments e on e.course_id=m.course_id and e.user_id=auth.uid() where q.id=quiz_uuid and q.published) then raise exception 'Active course enrollment required'; end if;
 for q in select id,correct_index from public.learning_questions where quiz_id=quiz_uuid loop
  total:=total+1; answer:=submitted->q.id::text; selected:=case when answer is null then -1 else (answer#>>'{}')::integer end;
  if selected=q.correct_index then correct_count:=correct_count+1; end if;
 end loop;
 if total=0 then raise exception 'Quiz has no published questions'; end if;
 score_value:=floor(correct_count*100.0/total); select score_value >= pass_score into pass_value from public.learning_quizzes where id=quiz_uuid;
 insert into public.learning_attempts(user_id,quiz_id,score,passed) values(auth.uid(),quiz_uuid,score_value,pass_value) returning id into attempt_uuid;
 insert into public.learning_answers(attempt_id,question_id,selected_index,correct) select attempt_uuid,q.id,coalesce((submitted->>q.id::text)::integer,-1),coalesce((submitted->>q.id::text)::integer,-1)=q.correct_index from public.learning_questions q where q.quiz_id=quiz_uuid;
 return jsonb_build_object('attempt_id',attempt_uuid,'score',score_value,'passed',pass_value);
end $$;
revoke all on function public.submit_learning_quiz(uuid,jsonb) from public,anon;
grant execute on function public.submit_learning_quiz(uuid,jsonb) to authenticated;

create or replace function public.issue_learning_certificate(course_uuid uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare certificate_uuid uuid; required_lessons integer; completed_lessons integer;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if not exists(select 1 from public.learning_enrollments where user_id=auth.uid() and course_id=course_uuid) then raise exception 'Course enrollment required'; end if;
 select count(*) into required_lessons from public.learning_lessons l join public.learning_modules m on m.id=l.module_id where m.course_id=course_uuid and l.published;
 select count(*) into completed_lessons from public.learning_progress p join public.learning_lessons l on l.id=p.lesson_id join public.learning_modules m on m.id=l.module_id where p.user_id=auth.uid() and p.completed and m.course_id=course_uuid and l.published;
 if required_lessons=0 or completed_lessons<required_lessons then raise exception 'Complete every published lesson first'; end if;
 if exists(select 1 from public.learning_quizzes q join public.learning_lessons l on l.id=q.lesson_id join public.learning_modules m on m.id=l.module_id where m.course_id=course_uuid and q.published and not exists(select 1 from public.learning_attempts a where a.quiz_id=q.id and a.user_id=auth.uid() and a.passed)) then raise exception 'Pass every published quiz first'; end if;
 insert into public.learning_certificates(user_id,course_id) values(auth.uid(),course_uuid) on conflict(user_id,course_id) do update set issued_at=excluded.issued_at returning id into certificate_uuid;
 return certificate_uuid;
end $$;
revoke all on function public.issue_learning_certificate(uuid) from public,anon;
grant execute on function public.issue_learning_certificate(uuid) to authenticated;

do $$ declare t text; begin foreach t in array array['learning_instructors','learning_courses','learning_modules','learning_lessons','learning_enrollments','learning_progress','learning_bookmarks','learning_notes','learning_quizzes','learning_questions','learning_attempts','learning_answers','learning_certificates','learning_access','learning_entitlements','learning_events','learning_event_registrations'] loop execute format('alter table public.%I enable row level security',t); execute format('revoke all on public.%I from anon,authenticated',t); end loop; end $$;
grant select on public.learning_courses,public.learning_modules,public.learning_lessons to anon,authenticated;
grant insert,delete on public.learning_instructors to authenticated;
grant update(display_name,bio,avatar_url,expertise) on public.learning_instructors to authenticated;
grant insert,update,delete on public.learning_courses,public.learning_modules,public.learning_lessons,public.learning_enrollments,public.learning_progress,public.learning_bookmarks,public.learning_notes,public.learning_quizzes to authenticated;
grant select on public.learning_instructors,public.learning_enrollments,public.learning_progress,public.learning_bookmarks,public.learning_notes,public.learning_quizzes,public.learning_attempts,public.learning_answers,public.learning_certificates,public.learning_events,public.learning_event_registrations to authenticated;
grant select(id,quiz_id,prompt,choices,explanation,position) on public.learning_questions to authenticated;
grant insert,delete,update on public.learning_event_registrations to authenticated;
grant insert,update,delete on public.learning_events,public.learning_questions to authenticated;

create policy "Read published free courses" on public.learning_courses for select to anon using(status='published' and not premium);
create policy "Enrolled users and entitled users read courses" on public.learning_courses for select to authenticated using(status='published' and public.can_access_learning_course(id) or instructor_id=auth.uid() or public.is_moderator());
create policy "Approved instructors create courses" on public.learning_courses for insert to authenticated with check(instructor_id=auth.uid() and exists(select 1 from public.learning_instructors i where i.user_id=auth.uid() and i.approved) and status='draft');
create policy "Instructors manage own courses" on public.learning_courses for update to authenticated using(instructor_id=auth.uid() or public.is_moderator()) with check(instructor_id=auth.uid() or public.is_moderator());
create policy "Moderators delete courses" on public.learning_courses for delete to authenticated using(public.is_moderator());
create policy "Course modules visible to course readers" on public.learning_modules for select to anon,authenticated using(exists(select 1 from public.learning_courses c where c.id=course_id and c.status='published' and (not c.premium or (auth.uid() is not null and public.can_access_learning_course(c.id)))));
create policy "Instructors manage own modules" on public.learning_modules for all to authenticated using(exists(select 1 from public.learning_courses c where c.id=course_id and (c.instructor_id=auth.uid() or public.is_moderator()))) with check(exists(select 1 from public.learning_courses c where c.id=course_id and (c.instructor_id=auth.uid() or public.is_moderator())));
create policy "Published lessons visible to course readers" on public.learning_lessons for select to anon,authenticated using(published and exists(select 1 from public.learning_modules m join public.learning_courses c on c.id=m.course_id where m.id=module_id and c.status='published' and (not c.premium or (auth.uid() is not null and public.can_access_learning_course(c.id)))));
create policy "Instructors manage own lessons" on public.learning_lessons for all to authenticated using(exists(select 1 from public.learning_modules m join public.learning_courses c on c.id=m.course_id where m.id=module_id and (c.instructor_id=auth.uid() or public.is_moderator()))) with check(exists(select 1 from public.learning_modules m join public.learning_courses c on c.id=m.course_id where m.id=module_id and (c.instructor_id=auth.uid() or public.is_moderator())));
create policy "Users read instructors teaching published courses" on public.learning_instructors for select to anon,authenticated using(approved and exists(select 1 from public.learning_courses c where c.instructor_id=user_id and c.status='published'));
create policy "Instructors read own profile" on public.learning_instructors for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Users request instructor status" on public.learning_instructors for insert to authenticated with check(user_id=auth.uid() and not approved);
create policy "Instructors edit profile without changing approval" on public.learning_instructors for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create or replace function public.approve_learning_instructor(instructor_uuid uuid) returns void language plpgsql security definer set search_path='' as $$
begin if not public.is_moderator() then raise exception 'Moderator access required'; end if; update public.learning_instructors set approved=true where user_id=instructor_uuid; end $$;
revoke all on function public.approve_learning_instructor(uuid) from public,anon;
grant execute on function public.approve_learning_instructor(uuid) to authenticated;
create policy "Owners read enrollments" on public.learning_enrollments for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Enroll in eligible courses" on public.learning_enrollments for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.learning_courses c where c.id=course_id and c.status='published' and public.can_access_learning_course(c.id)));
create policy "Owners leave courses" on public.learning_enrollments for delete to authenticated using(user_id=auth.uid());
create policy "Owners manage own progress" on public.learning_progress for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select 1 from public.learning_lessons l join public.learning_modules m on m.id=l.module_id join public.learning_enrollments e on e.course_id=m.course_id where l.id=lesson_id and e.user_id=auth.uid()));
create policy "Owners manage bookmarks" on public.learning_bookmarks for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Owners manage notes" on public.learning_notes for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Published quizzes visible to eligible students" on public.learning_quizzes for select to authenticated using(published and exists(select 1 from public.learning_lessons l join public.learning_modules m on m.id=l.module_id join public.learning_enrollments e on e.course_id=m.course_id where l.id=lesson_id and e.user_id=auth.uid()));
create policy "Instructors manage quizzes" on public.learning_quizzes for all to authenticated using(exists(select 1 from public.learning_lessons l join public.learning_modules m on m.id=l.module_id join public.learning_courses c on c.id=m.course_id where l.id=lesson_id and (c.instructor_id=auth.uid() or public.is_moderator()))) with check(exists(select 1 from public.learning_lessons l join public.learning_modules m on m.id=l.module_id join public.learning_courses c on c.id=m.course_id where l.id=lesson_id and (c.instructor_id=auth.uid() or public.is_moderator())));
create policy "Students read quiz prompts and choices" on public.learning_questions for select to authenticated using(exists(select 1 from public.learning_quizzes q join public.learning_lessons l on l.id=q.lesson_id join public.learning_modules m on m.id=l.module_id join public.learning_enrollments e on e.course_id=m.course_id where q.id=quiz_id and q.published and e.user_id=auth.uid()));
create policy "Instructors manage quiz questions" on public.learning_questions for all to authenticated using(exists(select 1 from public.learning_quizzes q join public.learning_lessons l on l.id=q.lesson_id join public.learning_modules m on m.id=l.module_id join public.learning_courses c on c.id=m.course_id where q.id=quiz_id and (c.instructor_id=auth.uid() or public.is_moderator()))) with check(exists(select 1 from public.learning_quizzes q join public.learning_lessons l on l.id=q.lesson_id join public.learning_modules m on m.id=l.module_id join public.learning_courses c on c.id=m.course_id where q.id=quiz_id and (c.instructor_id=auth.uid() or public.is_moderator())));
create policy "Owners read quiz attempts" on public.learning_attempts for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Owners read submitted answers" on public.learning_answers for select to authenticated using(exists(select 1 from public.learning_attempts a where a.id=attempt_id and a.user_id=auth.uid()) or public.is_moderator());
create policy "Owners read earned certificates" on public.learning_certificates for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Read published learning events" on public.learning_events for select to anon,authenticated using(published and (not premium or (auth.uid() is not null and public.has_active_learning_premium())));
create policy "Moderators manage learning events" on public.learning_events for all to authenticated using(public.is_moderator()) with check(public.is_moderator());
create policy "Students register for eligible events" on public.learning_event_registrations for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.learning_events e where e.id=event_id and e.published and (not e.premium or public.has_active_learning_premium())));
create policy "Owners read event registrations" on public.learning_event_registrations for select to authenticated using(user_id=auth.uid() or public.is_moderator());
create policy "Students cancel event registration" on public.learning_event_registrations for delete to authenticated using(user_id=auth.uid());

-- Existing, authored seven-session seminar is the only initial course. No
-- instructor, learner, completion, quiz result, certificate, or event is seeded.
insert into public.learning_courses(id,title,description,category,difficulty,status,premium,completion_percent)
values('00000000-0000-0000-0000-000000000501','Life in the Spirit Seminar','Seven existing Scripture-led sessions with reflection prompts and original teaching notes. This outline needs pastoral review before parish formation use.','Christian Discipleship','beginner','published',false,100)
on conflict(id) do nothing;
insert into public.learning_modules(id,course_id,title,position) values
('00000000-0000-0000-0000-000000000601','00000000-0000-0000-0000-000000000501','Life in the Spirit Seminar',1) on conflict(id) do nothing;
insert into public.learning_lessons(id,module_id,title,scripture,description,lesson_type,position,published) values
('00000000-0000-0000-0000-000000000701','00000000-0000-0000-0000-000000000601','God''s Love','1 John 4:7-12','Consider the Christian belief that God loves first and invites a response of faith and love.','reading',1,true),
('00000000-0000-0000-0000-000000000702','00000000-0000-0000-0000-000000000601','Salvation','Ephesians 2:4-10','Read about grace, faith, and the good works Christians are invited to practice.','reading',2,true),
('00000000-0000-0000-0000-000000000703','00000000-0000-0000-0000-000000000601','New Life','Romans 6:3-11','Reflect on baptism and the call to live in Christ.','reading',3,true),
('00000000-0000-0000-0000-000000000704','00000000-0000-0000-0000-000000000601','Receiving God''s Gifts (Charisms)','1 Corinthians 12:4-11','Notice the variety of gifts and their connection to service and the common good.','reading',4,true),
('00000000-0000-0000-0000-000000000705','00000000-0000-0000-0000-000000000601','Baptism in the Holy Spirit','Acts 1:4-8','Study the disciples’ prayerful waiting and their mission to witness.','reading',5,true),
('00000000-0000-0000-0000-000000000706','00000000-0000-0000-0000-000000000601','Growth','Galatians 5:16-25','Reflect on spiritual growth through the fruit of the Spirit.','reading',6,true),
('00000000-0000-0000-0000-000000000707','00000000-0000-0000-0000-000000000601','Transformation','Romans 12:1-2','Consider renewal of the mind and the daily practice of discerning what is good.','reading',7,true)
on conflict(id) do nothing;
