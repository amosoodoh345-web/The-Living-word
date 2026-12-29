import { authenticatedUser, json, options, paystackRequest, serverClient } from '../_shared/paystack.ts';

Deno.serve(async (request) => {
  const optionResponse = options(request); if (optionResponse) return optionResponse;
  if (request.method !== 'POST') return json(405, { error: 'POST required.' });
  const auth = await authenticatedUser(request); if (!auth.user) return json(401, { error: auth.error });
  let input: any; try { input = await request.json(); } catch { return json(400, { error: 'Invalid verification request.' }); }
  const reference = String(input?.reference || '');
  if (!/^SHEKINA-[0-9a-f-]{36}$/i.test(reference)) return json(400, { error: 'Invalid payment reference.' });
  const db = serverClient();
  const { data: transaction, error } = await db.from('payment_transactions').select('id,user_id,reference,amount_kobo,currency,status,checkout_type').eq('reference', reference).eq('user_id', auth.user.id).maybeSingle();
  if (error || !transaction) return json(404, { error: 'Payment record not found for this account.' });
  if (transaction.status === 'success') return json(200, { status: 'success', already_verified: true });
  if (transaction.status !== 'pending') return json(409, { status: transaction.status, error: 'This payment is no longer pending.' });
  try {
    const verified = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });
    if (verified.reference !== reference || verified.status !== 'success') {
      const status = verified.status === 'abandoned' ? 'cancelled' : ['failed','reversed'].includes(verified.status) ? verified.status : null;
      if (status) await db.from('payment_transactions').update({ status, failure_reason: String(verified.gateway_response || verified.status).slice(0,500), updated_at: new Date().toISOString() }).eq('id',transaction.id).eq('status','pending');
      return json(202, { status: verified.status || 'pending', message: 'Paystack has not confirmed a successful payment.' });
    }
    if (Number(verified.amount) !== transaction.amount_kobo || String(verified.currency).toUpperCase() !== transaction.currency || String(verified.customer?.email || '').toLowerCase() !== String(auth.user.email || '').toLowerCase()) return json(409, { error: 'Payment details do not match this account and order.' });
    const metadata = verified.metadata || {};
    if (metadata.transaction_id !== transaction.id || metadata.user_id !== auth.user.id) return json(409, { error: 'Payment metadata could not be matched to this order.' });
    const result = await db.rpc('fulfill_verified_payment', { transaction_uuid: transaction.id, verified_amount: Number(verified.amount), verified_currency: String(verified.currency).toUpperCase(), provider_id: String(verified.id), customer_code: verified.customer?.customer_code || null, subscription_code: verified.subscription?.subscription_code || verified.subscription_code || null });
    if (result.error) throw result.error;
    return json(200, { status: 'success', fulfillment: result.data });
  } catch (reason) {
    console.error('Payment verification failed', transaction.reference, reason);
    return json(502, { error: 'Payment verification is temporarily unavailable. Your payment has not been granted yet; try verifying again.' });
  }
});
