# Proposed LIFEOS transition artifacts

Everything in this directory is review material. It is not part of the ordered
historical migration directory and must not be applied to production as-is.

## `202612290011_admin_transition_safety.sql`

Proposes least-privilege moderator role reconciliation and testimony-report
moderation policies. It assumes the full local migration chain has been
baselined and that `admin_roles`, `admin_permissions`, `moderators`,
`testimony_reports`, and `is_moderator()` already exist. It does not create or
promote the project owner.

Before staging use, reconcile policy names and role assignments against a
complete schema snapshot. The role update targets administrator rows with no
`assigned_by` that also exist in `moderators`; verify that this identifies only
the earlier bulk migration assignments. Preserve any explicitly approved
administrator exceptions. The policy creates are intentionally not rerunnable
without checking their names first.

The owner bootstrap remains a separate, operator-reviewed action after identity
verification. Never expose service-role credentials to the frontend. Never
grant ordinary authenticated users direct writes to `admin_roles`.

## Required validation before any deployment

1. Establish a supported baseline for the live database; the live migration
   history was empty during the prior audits.
2. Verify prerequisites from migrations 1–13 and the required feature schemas.
3. Review generated DDL and current table/policy/grant definitions in staging.
4. Test with synthetic owner, moderator, ordinary, and signed-out accounts.
5. Verify Admin Platform Edge Function secrets are configured server-side and
   its deployed source matches `supabase/functions/admin-platform/index.ts`.
6. Record a verified backup and tested operator lockout-recovery procedure.

No part of this proposal has been applied to Supabase.
