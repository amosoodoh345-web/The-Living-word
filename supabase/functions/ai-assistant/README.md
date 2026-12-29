# SHEKINA AI Edge Function

SHEKINA AI uses OpenAI's server-side Responses API. The browser calls only this Supabase Edge Function; the provider key is never included in a Vite environment variable or returned to the browser.

## Supabase Edge Function secrets

- `OPENAI_API_KEY`: OpenAI API key (required; store only as a Supabase Edge Function secret).
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: Supabase function runtime values. Keep the service-role key server-side.
- Model and daily free/premium limits are stored in the moderator-only `ai_runtime_settings` row and can be changed in the SHEKINA AI settings screen.

Deploy the `202612250007_ai_assistant.sql` migration before deploying this function. The function requires the existing Stage 5 learning schema and Stage 8 entitlement tables to enforce private lesson access and premium quotas. It authenticates each caller, validates saved conversation ownership, atomically claims a daily usage slot, uses only moderator-activated knowledge sources, and writes messages and token usage with the service role. Direct browser inserts/updates to conversation messages and usage are denied by RLS.

The default model is `gpt-6-luna`. Set a model ID available to the OpenAI project in the moderator settings. No private prompt or response is sent to an admin dashboard; admins see aggregate request status and token counts only. OpenAI response storage is disabled in the API request; SHEKINA keeps the user-requested conversation in its own RLS-protected tables.
