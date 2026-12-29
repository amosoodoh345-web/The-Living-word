-- PROPOSED ONLY. Do not apply until the live schema is baselined and staging passes.
-- Purpose: restore the intended least-privilege role mapping, report moderation
-- policies, and preserve the legacy moderator table during the transition.
-- This file deliberately does not bootstrap the owner or create user records.

begin;

-- The historical Admin Platform migration promoted every legacy moderator to
-- administrator. That is broader than the approved Stage 8 decision. This
-- corrects only rows that still match the migration-generated shape
-- (administrator role, no assigned_by), while keeping the legacy membership.
-- Review the affected UUIDs in a secure operator workflow before deployment;
-- do not print or export user records in deployment logs.
update public.admin_roles ar
set role = 'moderator', active = true, updated_at = now()
where ar.role = 'administrator'
  and ar.assigned_by is null
  and exists (select 1 from public.moderators m where m.user_id = ar.user_id);

-- Keep the permission table's moderator mapping least privilege. Upsert avoids
-- duplicate-key failure and intentionally does not broaden any other role.
insert into public.admin_permissions(role, permission) values
  ('moderator', 'platform.view'),
  ('moderator', 'analytics.view'),
  ('moderator', 'moderation.review'),
  ('moderator', 'content.manage'),
  ('moderator', 'announcements.manage'),
  ('moderator', 'ai.manage')
on conflict (role, permission) do nothing;

-- Report review is required by AdminDashboard and the Admin Platform Edge
-- Function. Use policy names scoped to this proposal. These policies preserve
-- reporter-owned reads and add moderator review/resolution only.
create policy "Moderators can review all testimony reports"
  on public.testimony_reports for select to authenticated
  using (public.is_moderator());

create policy "Moderators can resolve testimony reports"
  on public.testimony_reports for update to authenticated
  using (public.is_moderator())
  with check (public.is_moderator());

grant select (status, resolved_by, resolved_at)
  on public.testimony_reports to authenticated;
grant update (status, resolved_by, resolved_at)
  on public.testimony_reports to authenticated;

commit;
