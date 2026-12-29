# Notification dispatcher deployment

1. Apply `supabase/migrations/202612250005_notifications.sql` after the existing Prayer, Community and Learning migrations.
2. Deploy `dispatch-notifications` with the Supabase CLI. The function is invoked by a trusted scheduler once per minute; configure that scheduler to send `POST /functions/v1/dispatch-notifications` with `x-cron-secret`.
3. Set server secrets `NOTIFICATION_CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (for example `mailto:admin@example.org`). Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions.
4. Set the matching browser build variable `VITE_WEB_PUSH_PUBLIC_KEY` to the VAPID public key, then rebuild and deploy the web app over HTTPS.

The function rejects calls without the cron secret. It uses the service role only inside the Edge Function, applies each user's notification preferences and quiet hours, resolves local schedule times with IANA time zones, and deduplicates deliveries by local date. Keep the cron secret and VAPID private key out of frontend variables and source control.

Without the scheduler, saved schedules remain visible but do not deliver while the app is closed. Without VAPID keys, in-app notifications can still be created, but web push is unavailable. Email delivery is not configured.
