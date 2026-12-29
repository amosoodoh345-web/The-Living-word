import { authenticatedUser, json, options, paystackRequest, serverClient } from '../_shared/paystack.ts';

Deno.serve(async (request) => {
  const optionResponse=options(request);if(optionResponse)return optionResponse;
  if(request.method!=='POST')return json(405,{error:'POST required.'});
  const auth=await authenticatedUser(request);if(!auth.user)return json(401,{error:auth.error});
  let input:any;try{input=await request.json();}catch{return json(400,{error:'Invalid refund request.'});}
  const userDb=serverClient();
  const token=(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  const adminCheck=await (await import('npm:@supabase/supabase-js@2')).createClient(Deno.env.get('SUPABASE_URL')||'',Deno.env.get('SUPABASE_ANON_KEY')||'',{auth:{persistSession:false},global:{headers:{Authorization:`Bearer ${token}`}}}).rpc('has_admin_permission',{permission_name:'finance.view'});
  if(!adminCheck.data)return json(403,{error:'Administrator access required.'});
  const {data:tx}=await userDb.from('payment_transactions').select('*').eq('id',input?.transactionId).maybeSingle();
  if(!tx||tx.status!=='success'||!tx.provider_transaction_id)return json(409,{error:'Only verified successful Paystack transactions can be refunded.'});
  const prior=await userDb.from('refunds').select('id,status').eq('transaction_id',tx.id).in('status',['pending','processing','processed']).limit(1).maybeSingle();
  if(prior.data)return json(409,{error:'This transaction already has a refund request.'});
  const reason=String(input?.reason||'').trim().slice(0,500);
  if(!reason)return json(400,{error:'Add a refund reason for the audit record.'});
  const {data:refund,error}=await userDb.from('refunds').insert({transaction_id:tx.id,amount_kobo:tx.amount_kobo,reason,created_by:auth.user.id,status:'pending'}).select('id').single();
  if(error)return json(500,{error:'Could not create a refund audit record.'});
  try{
    const response=await paystackRequest('/refund',{method:'POST',body:JSON.stringify({transaction:tx.provider_transaction_id,merchant_note:reason})});
    await userDb.from('refunds').update({status:response.status==='processed'?'processed':'processing',provider_reference:tx.reference,updated_at:new Date().toISOString()}).eq('id',refund.id);
    if(response.status==='processed')await userDb.from('payment_transactions').update({status:'refunded',updated_at:new Date().toISOString()}).eq('id',tx.id);
    return json(200,{status:response.status||'processing'});
  }catch(error){await userDb.from('refunds').update({status:'failed',updated_at:new Date().toISOString()}).eq('id',refund.id);return json(502,{error:(error as Error)?.message||'Paystack refund request failed.'});}
});
