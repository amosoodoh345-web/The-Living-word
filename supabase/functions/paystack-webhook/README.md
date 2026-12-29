# Paystack configuration

- Apply migrations through `202612250006_monetisation.sql` after the Prayer, Community and Learning migrations.
- Add `PAYSTACK_SECRET_KEY` using a **test** secret first (`sk_test_...`). Live transactions remain disabled unless `PAYSTACK_LIVE_ENABLED=true` is explicitly set after merchant approval and production review.
- Set `APP_SITE_URL` to the deployed SHEKINA origin. Supabase Edge Functions provide `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
- Configure Paystack's test webhook URL as `https://<project-ref>.supabase.co/functions/v1/paystack-webhook` and subscribe to `charge.success`, `charge.failed`, subscription events, invoice events, and refund events. Keep `PAYSTACK_WEBHOOK_SECRETS` (one or more comma-separated webhook signing secrets beginning `whsec_`) in Edge Function secrets. During key migration, preserve old `x-paystack-signature` validation using the Paystack secret key.
- Create each recurring plan in the Paystack test dashboard, then enter its plan code and the matching NGN price/duration in SHEKINA's moderator Membership panel. A plan without a provider plan code cannot be sold.
- For secure digital delivery, create a **private** Supabase Storage bucket named `paid-products`. Upload authorised files through a trusted admin workflow and put only the bucket-relative path in the product record. The `download-product` function checks the signed-in user's purchase or membership and returns a 60-second signed URL.

Checkout amounts are read from active server-side plan/product rows (donations are range checked on the server). The webhook handler verifies Paystack's raw-body signature and timestamp, then independently calls Paystack's transaction verify endpoint before granting access. The browser callback also calls the verifier; it cannot grant entitlement itself. Transaction references are unique, webhook events are idempotent, and payment/entitlement fulfillment runs in a server-only SQL function.

Paystack documents backend initialization, server verification and subscription events here: [Transactions API](https://paystack.com/docs/api/transaction/), [Verify Payments](https://paystack.com/docs/payments/verify-payments/), [Webhooks](https://paystack.com/docs/payments/webhooks/), [Subscriptions](https://paystack.com/docs/payments/subscriptions/).
