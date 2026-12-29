import { authenticatedUser, json, options, serverClient } from '../_shared/paystack.ts';

const ROLES = new Set(['super_administrator','administrator','moderator','content_manager','instructor','support_agent','regular_member']);
const ROLE_LABELS: Record<string,string> = {super_administrator:'Super Administrator',administrator:'Administrator',moderator:'Moderator',content_manager:'Content Manager',instructor:'Instructor',support_agent:'Support Agent',regular_member:'Regular Member'};
const REPORT_TABLES: Record<string,string> = {testimony:'testimony_reports',prayer:'prayer_request_reports',community:'community_reports',worship:'worship_reports'};
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function audit(db:any,actorId:string,action:string,targetType:string,targetId:string|null,beforeData:Record<string,unknown>={},afterData:Record<string,unknown>={},details:Record<string,unknown>={}) {
  const {error}=await db.from('admin_audit_logs').insert({actor_id:actorId,action,target_type:targetType,target_id:targetId,before_data:beforeData,after_data:afterData,details});
  if(error)console.error('Admin audit write failed',action,error.message);
}

async function userRole(db:any,userId:string) {
  const {data}=await db.from('admin_roles').select('role,active').eq('user_id',userId).maybeSingle();
  return data?.active?data.role:null;
}

Deno.serve(async request=>{
  const optionResponse=options(request);if(optionResponse)return optionResponse;
  if(request.method!=='POST')return json(405,{error:'POST required.'});
  const auth=await authenticatedUser(request);if(!auth.user)return json(401,{error:auth.error||'Sign in required.'});
  let input:any;try{input=await request.json();}catch{return json(400,{error:'Invalid administrator request.'});}
  const action=String(input?.action||'');
  const db=serverClient();
  const actorRole=await userRole(db,auth.user.id);
  if(!actorRole)return json(403,{error:'This account has no active administrator role.'});
  const {data:permissions,error:permissionError}=await db.from('admin_permissions').select('permission').eq('role',actorRole);
  if(permissionError)return json(503,{error:'Administrator permissions could not be verified.'});
  const allowed=new Set((permissions||[]).map((row:any)=>row.permission));
  const requirePermission=(name:string)=>allowed.has(name);
  const deny=(permission:string)=>json(403,{error:`Your role does not include ${permission}.`});

  try {
    if(action==='whoami')return json(200,{role:actorRole,label:ROLE_LABELS[actorRole],permissions:[...allowed]});
    if(action==='summary'){
      if(!requirePermission('platform.view'))return deny('platform.view');
      const from=String(input.from||new Date(Date.now()-30*86400000).toISOString());const to=String(input.to||new Date().toISOString());
      const fromDate=new Date(from),toDate=new Date(to);if(!Number.isFinite(fromDate.getTime())||!Number.isFinite(toDate.getTime())||fromDate>=toDate)return json(400,{error:'Choose a valid date range.'});
      const {data,error}=await db.rpc('admin_platform_summary',{from_at:fromDate.toISOString(),to_at:toDate.toISOString()});if(error)throw error;
      if(!requirePermission('finance.view'))for(const key of ['verified_revenue_kobo','subscription_revenue_kobo','product_revenue_kobo','donations_kobo','processed_refunds_kobo','failed_payments'])delete data[key];
      return json(200,{metrics:data,role:actorRole,permissions:[...allowed]});
    }
    if(action==='users'){
      if(!requirePermission('users.view'))return deny('users.view');
      const page=Math.max(1,Math.min(100000,Number(input.page)||1)),pageSize=Math.max(1,Math.min(50,Number(input.pageSize)||25));
      const {data,error}=await db.rpc('admin_search_users',{search_text:String(input.search||'').trim().slice(0,120),page_number:page,page_size:pageSize});if(error)throw error;
      return json(200,{users:data||[],totalCount:data?.[0]?.total_count||0,page,pageSize});
    }
    if(action==='roles'){
      if(!requirePermission('roles.manage'))return deny('roles.manage');
      const {data,error}=await db.from('admin_roles').select('user_id,role,active,updated_at').order('updated_at',{ascending:false}).limit(200);if(error)throw error;
      const ids=(data||[]).map((row:any)=>row.user_id);const profiles=ids.length?await db.from('community_profiles').select('user_id,display_name').in('user_id',ids):{data:[]};
      const profileMap=new Map((profiles.data||[]).map((row:any)=>[row.user_id,row.display_name]));
      return json(200,{roles:(data||[]).map((row:any)=>({...row,display_name:profileMap.get(row.user_id)||'Member'})),availableRoles:[...ROLES].map(role=>({id:role,label:ROLE_LABELS[role]}))});
    }
    if(action==='set_role'){
      if(!requirePermission('roles.manage'))return deny('roles.manage');
      const targetId=String(input.userId||''),nextRole=String(input.role||'');if(!uuidPattern.test(targetId)||!ROLES.has(nextRole))return json(400,{error:'Choose a valid account and role.'});
      const {data:existing}=await db.from('admin_roles').select('role,active').eq('user_id',targetId).maybeSingle();
      if((existing?.role==='super_administrator'||nextRole==='super_administrator')&&actorRole!=='super_administrator')return json(403,{error:'Only a Super Administrator can change Super Administrator access.'});
      if(existing?.role==='super_administrator'&&nextRole!=='super_administrator'){
        const {count}=await db.from('admin_roles').select('user_id',{count:'exact',head:true}).eq('role','super_administrator').eq('active',true);
        if((count||0)<=1)return json(409,{error:'The final active Super Administrator cannot be demoted.'});
      }
      if(nextRole==='regular_member'){
        const {error:legacyError}=await db.from('moderators').delete().eq('user_id',targetId);if(legacyError)throw legacyError;
        const {error}=await db.from('admin_roles').delete().eq('user_id',targetId);if(error)throw error;
      }else{
        const {error}=await db.from('admin_roles').upsert({user_id:targetId,role:nextRole,active:true,assigned_by:auth.user.id,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error;
        const legacy=['super_administrator','administrator','moderator'].includes(nextRole)?await db.from('moderators').upsert({user_id:targetId},{onConflict:'user_id'}):await db.from('moderators').delete().eq('user_id',targetId);if(legacy.error)throw legacy.error;
      }
      await audit(db,auth.user.id,'role.changed','user',targetId,{role:existing?.role||'regular_member'},{role:nextRole});
      return json(200,{ok:true,role:nextRole});
    }
    if(action==='suspend_user'){
      if(!requirePermission('users.suspend'))return deny('users.suspend');
      const targetId=String(input.userId||''),suspend=input.suspend===true,reason=String(input.reason||'').trim().slice(0,500);if(!uuidPattern.test(targetId))return json(400,{error:'Invalid account id.'});if(targetId===auth.user.id)return json(409,{error:'You cannot suspend your own administrator account.'});
      const targetRole=await userRole(db,targetId);if(targetRole==='super_administrator'||(targetRole==='administrator'&&actorRole!=='super_administrator'))return json(403,{error:'Only a Super Administrator can suspend an administrator account.'});
      const {data:changed,error}=await db.auth.admin.updateUserById(targetId,{ban_duration:suspend?'876000h':'none'});if(error)throw error;
      const state={banned_until:changed.user?.banned_until||null};await audit(db,auth.user.id,suspend?'user.suspended':'user.restored','user',targetId,{},state,{reason});
      return json(200,{ok:true,banned_until:state.banned_until});
    }
    if(action==='reports'){
      if(!requirePermission('moderation.review'))return deny('moderation.review');
      const [testimony,prayer,community,worship]=await Promise.all([
        db.from('testimony_reports').select('id,testimony_id,reporter_id,reason,status,created_at,testimonies(title,user_id)').eq('status','open').order('created_at',{ascending:false}).limit(60),
        db.from('prayer_request_reports').select('id,prayer_request_id,reporter_id,reason,status,created_at,prayer_requests(title,user_id)').eq('status','open').order('created_at',{ascending:false}).limit(60),
        db.from('community_reports').select('id,target_type,target_id,reporter_id,reason,status,created_at').eq('status','open').order('created_at',{ascending:false}).limit(60),
        db.from('worship_reports').select('id,song_id,user_id,reason,status,created_at,worship_songs(title)').eq('status','open').order('created_at',{ascending:false}).limit(60)
      ]);
      const errors=[testimony.error,prayer.error,community.error,worship.error].filter(Boolean);if(errors.length)throw errors[0];
      const communityRows=await Promise.all((community.data||[]).map(async(row:any)=>{let ownerId=row.target_type==='user'?row.target_id:null;let title=`Community ${row.target_type}`;if(row.target_type==='post'){const target=await db.from('community_posts').select('user_id,body').eq('id',row.target_id).maybeSingle();ownerId=target.data?.user_id||null;title=target.data?.body?.slice(0,80)||title;}if(row.target_type==='comment'){const target=await db.from('community_comments').select('user_id,body').eq('id',row.target_id).maybeSingle();ownerId=target.data?.user_id||null;title=target.data?.body?.slice(0,80)||title;}return {id:row.id,source:'community',targetType:row.target_type==='post'?'community_post':row.target_type==='comment'?'community_comment':row.target_type,targetId:row.target_id,ownerId,reporterId:row.reporter_id,title,reason:row.reason,status:row.status,createdAt:row.created_at};}));
      const rows=[...(testimony.data||[]).map((row:any)=>({id:row.id,source:'testimony',targetType:'testimony',targetId:row.testimony_id,ownerId:row.testimonies?.user_id||null,reporterId:row.reporter_id,title:row.testimonies?.title||'Testimony',reason:row.reason,status:row.status,createdAt:row.created_at})),...(prayer.data||[]).map((row:any)=>({id:row.id,source:'prayer',targetType:'prayer_request',targetId:row.prayer_request_id,ownerId:row.prayer_requests?.user_id||null,reporterId:row.reporter_id,title:row.prayer_requests?.title||'Prayer request',reason:row.reason,status:row.status,createdAt:row.created_at})),...communityRows,...(worship.data||[]).map((row:any)=>({id:row.id,source:'worship',targetType:'worship_song',targetId:row.song_id,ownerId:null,reporterId:row.user_id,title:row.worship_songs?.title||'Worship song',reason:row.reason,status:row.status,createdAt:row.created_at}))].sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()).slice(0,150);
      return json(200,{reports:rows});
    }
    if(action==='moderation_action'){
      if(!requirePermission('moderation.review'))return deny('moderation.review');
      const operation=String(input.operation||''),source=String(input.source||''),targetType=String(input.targetType||''),targetId=String(input.targetId||''),reportId=String(input.reportId||''),note=String(input.note||'').trim().slice(0,1000);
      if(!['resolve','dismiss','remove','restore','warn','escalate'].includes(operation))return json(400,{error:'Unsupported moderation action.'});
      if(operation==='resolve'||operation==='dismiss'){
        const table=REPORT_TABLES[source];if(!table||!uuidPattern.test(reportId))return json(400,{error:'Invalid report selection.'});
        const newStatus=operation==='dismiss'&&source==='community'?'dismissed':'resolved';const {error}=await db.from(table).update({status:newStatus}).eq('id',reportId);if(error)throw error;
      }else if(operation==='remove'||operation==='restore'){
        if(!uuidPattern.test(targetId))return json(400,{error:'Invalid content id.'});
        const settings:Record<string,{table:string,column:string,value:string}>={testimony:{table:'testimonies',column:'status',value:operation==='remove'?'rejected':'approved'},prayer_request:{table:'prayer_requests',column:'status',value:operation==='remove'?'rejected':'approved'},community_post:{table:'community_posts',column:'status',value:operation==='remove'?'rejected':'approved'},community_comment:{table:'community_comments',column:'status',value:operation==='remove'?'rejected':'approved'},worship_song:{table:'worship_songs',column:'published',value:operation==='remove'?'false':'true'}};
        const spec=settings[targetType];if(!spec)return json(400,{error:'This content type cannot be moderated from the central queue.'});
        const value=spec.column==='published'?operation!=='remove':spec.value;const {error}=await db.from(spec.table).update({[spec.column]:value}).eq('id',targetId);if(error)throw error;
      }else if(operation==='warn'){
        if(!uuidPattern.test(targetId)||!note)return json(400,{error:'Choose a user and enter a short warning message.'});
        const {error}=await db.from('user_notifications').insert({user_id:targetId,category:'account',title:'SHEKINA community reminder',body:note,target:'#/community',dedupe_key:`moderation-warning:${crypto.randomUUID()}`});if(error)throw error;
      }else if(operation==='escalate'&&!note)return json(400,{error:'Add a note describing why this needs escalation.'});
      const {error:historyError}=await db.from('moderation_actions').insert({actor_id:auth.user.id,action:operation,target_type:targetType||source||'report',target_id:targetId||reportId||'unknown',report_source:source||null,note});if(historyError)throw historyError;
      await audit(db,auth.user.id,`moderation.${operation}`,targetType||source||'report',targetId||reportId||null,{}, {operation,status:'recorded'},{source,note});
      return json(200,{ok:true});
    }
    if(action==='audit'){
      if(!requirePermission('audit.view'))return deny('audit.view');
      const page=Math.max(1,Math.min(10000,Number(input.page)||1));const {data,error}=await db.from('admin_audit_logs').select('id,actor_id,action,target_type,target_id,before_data,after_data,details,created_at',{count:'exact'}).order('created_at',{ascending:false}).range((page-1)*50,page*50-1);if(error)throw error;return json(200,{entries:data||[],page});
    }
    if(action==='transactions'){
      if(!requirePermission('finance.view'))return deny('finance.view');
      const page=Math.max(1,Math.min(10000,Number(input.page)||1)),search=String(input.search||'').trim().slice(0,120);let query=db.from('payment_transactions').select('id,reference,user_id,checkout_type,amount_kobo,currency,status,created_at,verified_at',{count:'exact'}).order('created_at',{ascending:false});
      if(search){if(uuidPattern.test(search))query=query.eq('user_id',search);else query=query.ilike('reference',`%${search.replace(/[%_]/g,'\\$&')}%`);}const {data,error,count}=await query.range((page-1)*50,page*50-1);if(error)throw error;return json(200,{transactions:data||[],totalCount:count||0,page});
    }
    if(action==='announcements_list'){
      if(!requirePermission('announcements.manage'))return deny('announcements.manage');
      const {data,error}=await db.from('admin_announcements').select('id,title,body,target,audience,status,scheduled_at,created_at,published_at').order('created_at',{ascending:false}).limit(100);if(error)throw error;return json(200,{announcements:data||[]});
    }
    if(action==='announcement_save'){
      if(!requirePermission('announcements.manage'))return deny('announcements.manage');
      const draft=input.announcement||{},title=String(draft.title||'').trim(),body=String(draft.body||'').trim(),target=String(draft.target||'#/home'),audience=String(draft.audience||'all');
      const targets=new Set(['#/home','#/bible','#/prayer','#/songs','#/learning','#/community','#/ai','#/notifications']);if(!title||title.length>160||!body||body.length>3000||!targets.has(target)||!['all','members'].includes(audience))return json(400,{error:'Complete a valid title, message, destination and audience.'});
      const requestedAt=draft.scheduled_at?new Date(draft.scheduled_at):new Date(Date.now()+60000);if(!Number.isFinite(requestedAt.getTime()))return json(400,{error:'Choose a valid delivery time.'});const scheduledAt=requestedAt.getTime()<Date.now()?new Date(Date.now()+60000):requestedAt;
      const values={title,body,target,audience,status:'scheduled',scheduled_at:scheduledAt.toISOString(),created_by:auth.user.id};const {data,error}=await db.from('admin_announcements').insert(values).select('id,title,body,target,audience,status,scheduled_at,created_at').single();if(error)throw error;await audit(db,auth.user.id,'announcement.scheduled','announcement',data.id,{}, {title,audience,status:data.status,scheduled_at:data.scheduled_at});return json(200,{announcement:data});
    }
    if(action==='settings_get'){
      if(!requirePermission('settings.manage'))return deny('settings.manage');
      const {data,error}=await db.from('admin_settings').select('id,app_name,logo_url,app_icon_url,contact_email,support_url,privacy_url,terms_url,maintenance_mode,feature_flags,updated_at').eq('id',1).maybeSingle();if(error)throw error;return json(200,{settings:data});
    }
    if(action==='settings_save'){
      if(!requirePermission('settings.manage'))return deny('settings.manage');
      const draft=input.settings||{};const allowedFlags=['prayer','worship','community','learning','ai','offline','notifications'];const featureFlags=Object.fromEntries(allowedFlags.map(key=>[key,draft.feature_flags?.[key]===true]));
      const values={app_name:String(draft.app_name||'').trim().slice(0,120),logo_url:String(draft.logo_url||'').trim().slice(0,1000),app_icon_url:String(draft.app_icon_url||'').trim().slice(0,1000),contact_email:String(draft.contact_email||'').trim().slice(0,254),support_url:String(draft.support_url||'').trim().slice(0,1000),privacy_url:String(draft.privacy_url||'').trim().slice(0,1000),terms_url:String(draft.terms_url||'').trim().slice(0,1000),maintenance_mode:draft.maintenance_mode===true,feature_flags:featureFlags,updated_by:auth.user.id,updated_at:new Date().toISOString()};
      if(!values.app_name)return json(400,{error:'Application name is required.'});
      const {data:before}=await db.from('admin_settings').select('app_name,logo_url,app_icon_url,contact_email,support_url,privacy_url,terms_url,maintenance_mode,feature_flags').eq('id',1).maybeSingle();const {data,error}=await db.from('admin_settings').update(values).eq('id',1).select('id,app_name,logo_url,app_icon_url,contact_email,support_url,privacy_url,terms_url,maintenance_mode,feature_flags,updated_at').single();if(error)throw error;await audit(db,auth.user.id,'settings.updated','platform','1',before||{},values);return json(200,{settings:data});
    }
    return json(400,{error:'Unknown administrator action.'});
  }catch(error){
    console.error('Administrator operation failed',action,String((error as Error)?.message||'unknown').slice(0,240));
    await audit(db,auth.user.id,`${action||'unknown'}.failed`,'operation',null,{}, {status:'failed'},{error_code:String((error as Error)?.code||'operation_failed').slice(0,80)});
    return json(500,{error:'The administrator operation failed. No success was recorded.'});
  }
});
