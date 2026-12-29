import { authenticatedUser, json, options, serverClient } from '../_shared/paystack.ts';

Deno.serve(async(request)=>{
 const optionResponse=options(request);if(optionResponse)return optionResponse;
 if(request.method!=='POST')return json(405,{error:'POST required.'});
 const auth=await authenticatedUser(request);if(!auth.user)return json(401,{error:auth.error});
 let input:any;try{input=await request.json();}catch{return json(400,{error:'Invalid download request.'});}
 const db=serverClient();
 const {data:product}=await db.from('digital_products').select('id,title,storage_path,included_in_premium,active').eq('id',input?.productId).maybeSingle();
 if(!product?.active||!product.storage_path)return json(404,{error:'This product has no downloadable file configured.'});
 const [{data:purchase},{data:membership}]=await Promise.all([
  db.from('product_purchases').select('id').eq('user_id',auth.user.id).eq('product_id',product.id).limit(1).maybeSingle(),
  db.from('user_subscriptions').select('id').eq('user_id',auth.user.id).in('status',['active','non_renewing','past_due']).gt('current_period_end',new Date().toISOString()).limit(1).maybeSingle()
 ]);
 if(!purchase&&!(product.included_in_premium&&membership))return json(403,{error:'A verified purchase or eligible active membership is required.'});
 const {data,error}=await db.storage.from('paid-products').createSignedUrl(product.storage_path,60,{download:true});
 if(error||!data?.signedUrl)return json(503,{error:'Secure product download is unavailable.'});
 return json(200,{url:data.signedUrl,title:product.title,expires_in:60});
});
