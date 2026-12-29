# SHEKINA platform administration setup

Apply migrations through `202612260008_admin_platform.sql` before opening the Platform Centre, then deploy the `admin-platform` Edge Function. Existing rows in `public.moderators` are migrated as Administrators so the current moderation access is retained.

No account is automatically made Super Administrator. After deployment, assign the initial owner from the Supabase SQL Editor using the account UUID shown in Authentication > Users:

```sql
insert into public.admin_roles (user_id, role, active)
values ('REPLACE_WITH_OWNER_AUTH_USER_UUID', 'super_administrator', true)
on conflict (user_id) do update
set role = excluded.role, active = true, updated_at = now();
```

The UUID must belong to the intended owner account. Role assignments after bootstrap are made in the Platform Centre and checked by the Edge Function. Do not put the service-role key in the browser.

The admin function uses the existing `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` Edge Function secrets. Payment refunds also need the existing Paystack secrets and `refund-payment` function deployed. Push delivery and announcement delivery continue to require the existing notification dispatcher configuration.

Platform revenue only includes records marked successful and verified by the payment integration. Advertising revenue is omitted because the current schema has no verified advertising billing ledger. The dashboard’s user activity measure means an account signed in during the selected range; it does not infer activity from page views.

Content links open the existing SHEKINA section tools. Those tools retain their current section-specific authorization policies; the central role assignment does not override an existing RLS policy. A Supabase project must apply the migrations before these operations are available. This repository change does not deploy migrations or functions to a remote project.
