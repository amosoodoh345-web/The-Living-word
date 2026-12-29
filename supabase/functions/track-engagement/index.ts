import { authenticatedUser, json, options, serverClient } from '../_shared/paystack.ts';

Deno.serve(async(request)=>{
 const optionResponse=options(request);if(optionResponse)return optionResponse;
 if(request.method!=='POST')return json(405,{error:'POST required.'});
 const auth=await authenticatedUser(request);if(!auth.user)return json(401,{error:'Sign in to record an outbound click.'});
 let input:any;try{input=await request.json();}catch{return json(400,{error:'Invalid engagement request.'});}
 const db=serverClient(),kind=input?.kind;
 if(kind==='affiliate'){
  const {data:partner}=await db.from('affiliate_partners').select('id').eq('id',input?.partnerId).eq('active',true).maybeSingle();
  if(!partner)return json(404,{error:'Affiliate partner unavailable.'});
  const {error}=await db.from('affiliate_clicks').insert({partner_id:partner.id,user_id:auth.user.id});
  if(error&&error.code!=='23505')return json(500,{error:'Could not record partner click.'});
  return json(200,{recorded:!error,deduplicated:error?.code==='23505'});
 }
 if(kind==='advertisement'){
  const {data:campaign}=await db.from('advertising_campaigns').select('id').eq('id',input?.campaignId).eq('active',true).lte('starts_at',new Date().toISOString()).gte('ends_at',new Date().toISOString()).maybeSingle();
  if(!campaign)return json(404,{error:'Campaign is unavailable.'});
  const {error}=await db.from('advertising_events').insert({campaign_id:campaign.id,event_type:'click',user_id:auth.user.id});
  if(error&&error.code!=='23505')return json(500,{error:'Could not record campaign click.'});
  return json(200,{recorded:!error,deduplicated:error?.code==='23505'});
 }
 return json(400,{error:'Unsupported engagement type.'});
});
