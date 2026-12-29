import { authenticatedUser, json, options, paystackRequest, serverClient } from '../_shared/paystack.ts';

Deno.serve(async (request) => {
  const optionResponse = options(request); if (optionResponse) return optionResponse;
  if (request.method !== 'POST') return json(405, { error: 'POST required.' });
  const auth = await authenticatedUser(request); if (!auth.user) return json(401, { error: auth.error });
  let input: any; try { input = await request.json(); } catch { return json(400, { error: 'Invalid request.' }); }
  const db = serverClient();
  const { data: subscription } = await db.from('user_subscriptions').select('id,status,current_period_end,provider_subscription_code').eq('id',input?.subscriptionId).eq('user_id',auth.user.id).maybeSingle();
  if (!subscription || !['active','past_due'].includes(subscription.status)) return json(404, { error: 'Active subscription not found.' });
  if (!subscription.provider_subscription_code) return json(409, { error: 'Paystack has not provided a cancellation token for this subscription yet. Contact SHEKINA support.' });
  const { data: secret } = await db.from('payment_provider_secrets').select('provider_email_token').eq('subscription_id',subscription.id).maybeSingle();
  if (!secret?.provider_email_token) return json(409, { error: 'Secure cancellation data is unavailable. Contact SHEKINA support.' });
  try {
    await paystackRequest('/subscription/disable',{method:'POST',body:JSON.stringify({code:subscription.provider_subscription_code,token:secret.provider_email_token})});
    const keepUntilEnd = new Date(subscription.current_period_end).getTime()>Date.now();
    const { error } = await db.from('user_subscriptions').update({status:keepUntilEnd?'non_renewing':'cancelled',cancel_at_period_end:keepUntilEnd,cancelled_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',subscription.id).eq('user_id',auth.user.id);
    if(error)throw error;
    return json(200,{status:keepUntilEnd?'non_renewing':'cancelled',access_until:subscription.current_period_end});
  } catch(error) { return json(502,{error:(error as Error)?.message||'Could not cancel this subscription with Paystack.'}); }
});
