import { authenticatedUser, gatewayMode, json, options, paystackRequest, serverClient } from '../_shared/paystack.ts';

Deno.serve(async (request) => {
  const optionResponse = options(request); if (optionResponse) return optionResponse;
  if (request.method !== 'POST') return json(405, { error: 'POST required.' });
  const auth = await authenticatedUser(request); if (!auth.user) return json(401, { error: auth.error });
  const mode = gatewayMode(); if (!mode) return json(503, { error: 'Paystack is not configured with a test or live secret key.' });
  let input: any;
  try { input = await request.json(); } catch { return json(400, { error: 'Invalid checkout request.' }); }
  const type = input?.type;
  if (!['subscription', 'product', 'donation'].includes(type)) return json(400, { error: 'Unsupported checkout type.' });
  const db = serverClient();
  let amount = 0, currency = 'NGN', planId: string | null = null, productId: string | null = null, providerPlanCode: string | null = null;
  if (type === 'subscription') {
    if (typeof input.planId !== 'string') return json(400, { error: 'Select a membership plan.' });
    const { data: plan, error } = await db.from('membership_plans').select('id,amount_kobo,currency,billing_interval,provider_plan_code,active').eq('id', input.planId).maybeSingle();
    if (error || !plan?.active) return json(404, { error: 'This membership plan is unavailable.' });
    const { data: existing } = await db.from('user_subscriptions').select('id,status,current_period_end').eq('user_id', auth.user.id).in('status', ['active','non_renewing','past_due']).maybeSingle();
    if (existing && new Date(existing.current_period_end).getTime() > Date.now()) return json(409, { error: 'An active membership already exists. Manage it before starting another plan.' });
    if (!plan.provider_plan_code) return json(503, { error: 'This plan needs a matching Paystack plan code before checkout can start.' });
    try {
      const remotePlan = await paystackRequest(`/plan/${encodeURIComponent(plan.provider_plan_code)}`, { method: 'GET' });
      const expectedInterval = plan.billing_interval === 'annual' ? 'annually' : 'monthly';
      if (Number(remotePlan.amount) !== plan.amount_kobo || String(remotePlan.currency).toUpperCase() !== plan.currency || remotePlan.interval !== expectedInterval) return json(409, { error: 'The Paystack plan price, currency or billing interval does not match SHEKINA. Checkout was not opened.' });
    } catch (error) { return json(503, { error: `Could not validate the Paystack plan: ${(error as Error)?.message || 'plan lookup failed'}` }); }
    amount = plan.amount_kobo; currency = plan.currency; planId = plan.id; providerPlanCode = plan.provider_plan_code;
  } else if (type === 'product') {
    if (typeof input.productId !== 'string') return json(400, { error: 'Select a product.' });
    const { data: product, error } = await db.from('digital_products').select('id,amount_kobo,currency,active').eq('id', input.productId).maybeSingle();
    if (error || !product?.active) return json(404, { error: 'This product is unavailable.' });
    amount = product.amount_kobo; currency = product.currency; productId = product.id;
  } else {
    const naira = Number(input.amountNaira);
    if (!Number.isSafeInteger(naira) || naira < 100 || naira > 10000000) return json(400, { error: 'Choose a donation amount from ₦100 to ₦10,000,000.' });
    amount = naira * 100;
  }
  const reference = `SHEKINA-${crypto.randomUUID()}`;
  const project = type === 'donation' ? String(input.project || 'General support').trim().slice(0, 120) : null;
  const { data: transaction, error: insertError } = await db.from('payment_transactions').insert({ user_id: auth.user.id, reference, checkout_type: type, plan_id: planId, product_id: productId, amount_kobo: amount, currency, gateway_mode: mode, metadata: project ? { project } : {} }).select('id').single();
  if (insertError) return json(500, { error: 'Could not create a secure payment record.' });
  const origin = (Deno.env.get('APP_SITE_URL') || '').replace(/\/$/, '');
  if (!origin) { await db.from('payment_transactions').update({ status: 'failed', failure_reason: 'APP_SITE_URL is missing' }).eq('id', transaction.id); return json(503, { error: 'Checkout callback URL is not configured.' }); }
  try {
    const metadata = { transaction_id: transaction.id, user_id: auth.user.id, checkout_type: type, plan_id: planId, product_id: productId };
    const body: Record<string, unknown> = { email: auth.user.email, amount: String(amount), currency, reference, callback_url: `${origin}/?payment=return#/membership`, metadata };
    if (providerPlanCode) body.plan = providerPlanCode;
    const checkout = await paystackRequest('/transaction/initialize', { method: 'POST', body: JSON.stringify(body) });
    if (!checkout?.authorization_url || checkout.reference !== reference) throw new Error('Paystack returned an invalid checkout response.');
    return json(200, { authorization_url: checkout.authorization_url, reference, mode });
  } catch (error) {
    await db.from('payment_transactions').update({ status: 'failed', failure_reason: String((error as Error)?.message || 'Initialization failed').slice(0, 500), updated_at: new Date().toISOString() }).eq('id', transaction.id);
    return json(502, { error: (error as Error)?.message || 'Payment initialization failed.' });
  }
});
