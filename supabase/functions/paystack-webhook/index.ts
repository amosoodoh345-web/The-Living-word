import { json, paystackRequest, serverClient, verifyPaystackWebhook } from '../_shared/paystack.ts';

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json(405, { error: 'POST required.' });
  const raw = await request.text();
  if (!await verifyPaystackWebhook(raw, request)) return json(401, { error: 'Invalid Paystack signature.' });
  let event: any; try { event = JSON.parse(raw); } catch { return json(400, { error: 'Invalid webhook body.' }); }
  const eventType = String(event?.event || 'unknown');
  const data = event?.data || {};
  const identity = data.reference || data.id || data.subscription_code || data.subscription?.subscription_code || crypto.randomUUID();
  const eventId = `${eventType}:${identity}`.slice(0, 250);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)));
  const payloadHash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const db = serverClient();
  const mode = Deno.env.get('PAYSTACK_SECRET_KEY')?.startsWith('sk_live_') ? 'live' : 'test';
  const inserted = await db.from('payment_webhook_events').insert({ provider_event_id: eventId, event_type: eventType, payload_hash: payloadHash, status: 'received' }).select('provider_event_id').maybeSingle();
  if (inserted.error?.code === '23505') {
    const prior = await db.from('payment_webhook_events').select('status').eq('provider_event_id', eventId).maybeSingle();
    if (prior.data?.status === 'processed' || prior.data?.status === 'ignored') return json(200, { received: true, duplicate: true });
    await db.from('payment_webhook_events').update({ status: 'received', error: null }).eq('provider_event_id', eventId);
  } else if (inserted.error) return json(500, { error: 'Could not record webhook idempotency key.' });

  try {
    if (eventType === 'charge.success') {
      const reference = String(data.reference || '');
      const { data: transaction } = await db.from('payment_transactions').select('id,user_id,reference,amount_kobo,currency,status').eq('reference', reference).maybeSingle();
      if (transaction) {
        const verified = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });
        const metadata = verified.metadata || {};
        if (verified.reference !== reference || verified.status !== 'success' || Number(verified.amount) !== transaction.amount_kobo || String(verified.currency).toUpperCase() !== transaction.currency || metadata.transaction_id !== transaction.id || metadata.user_id !== transaction.user_id) throw new Error('Paystack verification did not match the pending order.');
        const fulfilled = await db.rpc('fulfill_verified_payment', { transaction_uuid: transaction.id, verified_amount: Number(verified.amount), verified_currency: String(verified.currency).toUpperCase(), provider_id: String(verified.id), customer_code: verified.customer?.customer_code || null, subscription_code: verified.subscription?.subscription_code || verified.subscription_code || null });
        if (fulfilled.error) throw fulfilled.error;
      } else if (reference) {
        // Recurring Paystack charges use a fresh reference; match them to the verified Paystack customer.
        const verified = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });
        if (verified.reference !== reference || verified.status !== 'success') throw new Error('Recurring Paystack charge could not be verified.');
        const customerCode = verified.customer?.customer_code;
        if (customerCode) {
          const { data: sub } = await db.from('user_subscriptions').select('id,user_id,plan_id,status,provider_subscription_code').eq('provider_customer_code',customerCode).in('status',['active','non_renewing','past_due']).order('created_at',{ascending:false}).limit(1).maybeSingle();
          if (sub) {
            const { data: plan } = await db.from('membership_plans').select('amount_kobo,currency').eq('id',sub.plan_id).maybeSingle();
            if (!plan || Number(verified.amount)!==plan.amount_kobo || String(verified.currency).toUpperCase()!==plan.currency) throw new Error('Recurring charge does not match the membership plan.');
            const { data: renewal, error: renewalError } = await db.from('payment_transactions').insert({user_id:sub.user_id,reference,provider:'paystack',checkout_type:'subscription',plan_id:sub.plan_id,amount_kobo:plan.amount_kobo,currency:plan.currency,status:'pending',provider_transaction_id:null,gateway_mode:verified.domain==='live'?'live':'test',metadata:{renewal:true}}).select('id').single();
            if (renewalError?.code!=='23505') {
              if (renewalError) throw renewalError;
              const fulfilled=await db.rpc('fulfill_verified_payment',{transaction_uuid:renewal.id,verified_amount:Number(verified.amount),verified_currency:String(verified.currency).toUpperCase(),provider_id:String(verified.id),customer_code:customerCode,subscription_code:verified.subscription?.subscription_code||sub.provider_subscription_code||null});
              if(fulfilled.error)throw fulfilled.error;
            }
          }
        }
      }
    } else if (eventType === 'subscription.create') {
      const subscriptionCode = data.subscription_code;
      const customerCode = data.customer?.customer_code;
      if (subscriptionCode && customerCode) {
        const { data: sub } = await db.from('user_subscriptions').select('id').eq('provider_customer_code', customerCode).eq('status','active').order('created_at',{ascending:false}).limit(1).maybeSingle();
        if (sub) {
          const nextPayment=data.next_payment_date?new Date(data.next_payment_date).toISOString():null;
          await db.from('user_subscriptions').update({ provider_subscription_code: subscriptionCode, ...(nextPayment?{current_period_end:nextPayment}:{}), status:'active',updated_at: new Date().toISOString() }).eq('id',sub.id);
          if (data.email_token) await db.from('payment_provider_secrets').upsert({ subscription_id: sub.id, provider_email_token: data.email_token, updated_at: new Date().toISOString() }, { onConflict: 'subscription_id' });
        }
      }
    } else if (['subscription.disable','subscription.not_renew'].includes(eventType)) {
      const code = data.subscription_code;
      if (code) {
        const { data: sub } = await db.from('user_subscriptions').select('id,current_period_end').eq('provider_subscription_code',code).maybeSingle();
        if (sub) await db.from('user_subscriptions').update({ status: new Date(sub.current_period_end).getTime() > Date.now() ? 'non_renewing' : 'cancelled', cancel_at_period_end: true, cancelled_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id',sub.id);
      }
    } else if (eventType === 'invoice.payment_failed') {
      const code = data.subscription?.subscription_code || data.subscription_code;
      if (code) await db.from('user_subscriptions').update({ status: 'past_due', updated_at: new Date().toISOString() }).eq('provider_subscription_code',code);
    } else if (eventType === 'invoice.update') {
      const code=data.subscription?.subscription_code||data.subscription_code;
      const next=data.next_payment_date||data.subscription?.next_payment_date;
      if(code&&next&&data.status!=='attention')await db.from('user_subscriptions').update({status:'active',current_period_end:new Date(next).toISOString(),updated_at:new Date().toISOString()}).eq('provider_subscription_code',code);
    } else if (eventType === 'refund.processed' || eventType === 'refund.processing' || eventType === 'refund.failed') {
      const reference = data.transaction?.reference || data.reference;
      if (reference) {
        const status = eventType === 'refund.processed' ? 'processed' : eventType === 'refund.failed' ? 'failed' : 'processing';
        await db.from('refunds').update({ status, updated_at: new Date().toISOString() }).eq('provider_reference',reference);
        if (status === 'processed') {
          const { data: tx } = await db.from('payment_transactions').select('id,user_id,checkout_type,product_id').eq('reference',reference).maybeSingle();
          if (tx) {
            await db.from('payment_transactions').update({ status: 'refunded', updated_at: new Date().toISOString() }).eq('id',tx.id);
            await db.from('user_entitlements').delete().eq('user_id',tx.user_id).eq('transaction_id',tx.id);
            if(tx.checkout_type==='product'){
              await db.from('product_purchases').delete().eq('transaction_id',tx.id);
              const {data:product}=await db.from('digital_products').select('related_course_id').eq('id',tx.product_id).maybeSingle();
              if(product?.related_course_id)await db.from('learning_access').delete().eq('user_id',tx.user_id).eq('course_id',product.related_course_id).eq('access_type','purchase');
            }
            if(tx.checkout_type==='subscription'){
              const {data:sub}=await db.from('user_subscriptions').select('id').eq('last_transaction_id',tx.id).maybeSingle();
              if(sub){
                await db.from('user_subscriptions').update({status:'cancelled',updated_at:new Date().toISOString()}).eq('id',sub.id);
                await db.from('premium_entitlements').update({active:false,valid_until:new Date().toISOString()}).eq('user_id',tx.user_id);
                await db.from('community_entitlements').update({active:false,valid_until:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('user_id',tx.user_id);
                await db.from('learning_entitlements').update({active:false,valid_until:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('user_id',tx.user_id);
              }
            }
          }
        }
      }
    }
    const status = ['charge.success','subscription.create','subscription.disable','subscription.not_renew','invoice.payment_failed','refund.processed','refund.processing','refund.failed'].includes(eventType) ? 'processed' : 'ignored';
    await db.from('payment_webhook_events').update({ status, processed_at: new Date().toISOString() }).eq('provider_event_id',eventId);
    return json(200, { received: true });
  } catch (error) {
    await db.from('payment_webhook_events').update({ status: 'failed', error: String((error as Error)?.message || 'Webhook processing failed').slice(0,500) }).eq('provider_event_id',eventId);
    console.error('Paystack webhook processing failed', eventId, error);
    return json(500, { error: 'Webhook processing failed; Paystack may retry.' });
  }
});
