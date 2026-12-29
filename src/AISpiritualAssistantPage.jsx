import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import SpeechControls from './SpeechControls';
import './AISpiritualAssistantPage.css';

const MODES = [
  ['question','Bible question','Ask about Scripture, Christian life or faith.'],
  ['verse','Explain a verse','Explore meaning, context and reflection.'],
  ['study','Bible study','Build a Scripture-led study outline.'],
  ['devotional','Devotional','Create a short themed devotional.'],
  ['prayer','Prayer support','Find a thoughtful structure for prayer.'],
  ['learning','Learning help','Review an authorised SHEKINA lesson.']
];
const PROMPTS = [
  ['What does John 3:16 mean?','question'],
  ['Help me understand Psalm 23:1.','verse'],
  ['Create a Bible study about forgiveness.','study'],
  ['Write a short devotional about hope.','devotional'],
  ['Help me prepare a prayer for patience.','prayer'],
  ['Explain the meaning of grace in simple terms.','learning']
];
const dateLabel = value => { try { return new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(value)); } catch { return ''; } };
const shortTitle = value => String(value || 'New conversation').replace(/\s+/g,' ').slice(0,46);

export default function AISpiritualAssistantPage({session,initialRequest,onClearInitialRequest,onOpenBible}) {
  const userId = session?.user?.id;
  const [mode,setMode] = useState(initialRequest?.mode || 'question');
  const [prompt,setPrompt] = useState(initialRequest?.prompt || '');
  const [style,setStyle] = useState('simple');
  const [preferencesConsented,setPreferencesConsented] = useState(false);
  const [providerConsent,setProviderConsent] = useState(false);
  const [conversations,setConversations] = useState([]);
  const [conversationId,setConversationId] = useState('');
  const [messages,setMessages] = useState([]);
  const [query,setQuery] = useState('');
  const [savedStudies,setSavedStudies] = useState([]);
  const [savedDevotionals,setSavedDevotionals] = useState([]);
  const [tab,setTab] = useState('assistant');
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');
  const [quota,setQuota] = useState(null);
  const [activeLessonId,setActiveLessonId] = useState(initialRequest?.lessonId || null);
  const [moderator,setModerator] = useState(false);
  const [settings,setSettings] = useState(null);
  const [usage,setUsage] = useState([]);
  const [knowledgeSources,setKnowledgeSources] = useState([]);
  const [reports,setReports] = useState([]);
  const [sourceDraft,setSourceDraft] = useState({title:'',source_type:'approved_reference',content:''});
  const [listening,setListening] = useState(false);
  const recognitionRef = useRef(null);
  const bottomRef = useRef(null);
  const latestAssistant = [...messages].reverse().find(message=>message.role==='assistant');

  const refreshQuota = useCallback(async()=>{
    if(!userId||!supabase)return;
    const {data,error:invokeError}=await supabase.functions.invoke('ai-assistant',{body:{action:'quota'}});
    if(!invokeError&&data)setQuota(data);
  },[userId]);
  const load = useCallback(async()=>{
    if(!userId||!supabase)return;
    setError('');
    const [conv,prefs,studies,devotions,mod] = await Promise.all([
      supabase.from('ai_conversations').select('id,title,mode,updated_at').eq('user_id',userId).order('updated_at',{ascending:false}).limit(100),
      supabase.from('ai_user_preferences').select('*').eq('user_id',userId).maybeSingle(),
      supabase.from('ai_saved_studies').select('*').eq('user_id',userId).order('created_at',{ascending:false}).limit(50),
      supabase.from('ai_saved_devotionals').select('*').eq('user_id',userId).order('created_at',{ascending:false}).limit(50),
      supabase.rpc('is_moderator')
    ]);
    if(conv.data)setConversations(conv.data);
    if(prefs.data){setProviderConsent(prefs.data.provider_consent);setPreferencesConsented(prefs.data.consented);if(prefs.data.consented){setStyle(prefs.data.response_style);setMode(initialRequest?.mode||prefs.data.preferred_mode);}}
    if(studies.data)setSavedStudies(studies.data);
    if(devotions.data)setSavedDevotionals(devotions.data);
    setModerator(Boolean(mod.data));
    if(mod.data){
      const [config,records,sources,feedback]=await Promise.all([
        supabase.from('ai_runtime_settings').select('*').eq('singleton',true).maybeSingle(),
        supabase.from('ai_usage').select('tier,status,input_tokens,output_tokens,created_at').gte('created_at',new Date(Date.now()-30*86400000).toISOString()).order('created_at',{ascending:false}).limit(5000),
        supabase.from('ai_knowledge_sources').select('*').order('updated_at',{ascending:false}).limit(100),
        supabase.from('ai_feedback').select('id,note,review_status,created_at').eq('rating',-1).neq('note','').order('created_at',{ascending:false}).limit(100)
      ]);
      if(config.data)setSettings(config.data);if(records.data)setUsage(records.data);if(sources.data)setKnowledgeSources(sources.data);if(feedback.data)setReports(feedback.data);
    }
    await refreshQuota();
  },[userId,initialRequest?.mode,refreshQuota]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{if(initialRequest?.prompt){setPrompt(initialRequest.prompt);setMode(initialRequest.mode||'verse');}if(initialRequest?.lessonId)setActiveLessonId(initialRequest.lessonId);if(initialRequest?.scriptureContext)setNotice('The selected verse and translation are ready to send to SHEKINA AI.');},[initialRequest]);
  useEffect(()=>{bottomRef.current?.scrollIntoView({behavior:'smooth',block:'end'});},[messages,busy]);
  useEffect(()=>()=>{recognitionRef.current?.abort?.();window.speechSynthesis?.cancel?.();},[]);

  const filteredConversations=useMemo(()=>conversations.filter(row=>row.title.toLowerCase().includes(query.toLowerCase())),[conversations,query]);
  const openConversation=async (row,keepLesson=false)=>{
    if(!keepLesson)setActiveLessonId(null);
    setConversationId(row.id);setMode(row.mode||'question');setTab('assistant');setError('');
    const {data,error:loadError}=await supabase.from('ai_messages').select('*').eq('conversation_id',row.id).order('created_at',{ascending:true});
    if(loadError)setError('Could not open that conversation.');else setMessages(data||[]);
  };
  const startNew=()=>{setConversationId('');setMessages([]);setPrompt('');setActiveLessonId(null);setError('');setTab('assistant');onClearInitialRequest?.();};
  const send=async(e)=>{
    e?.preventDefault();
    if(!userId)return setError('Sign in to ask SHEKINA AI and keep private conversation history.');
    if(!providerConsent)return setError('Review and accept the AI provider notice before sending your question.');
    if(!prompt.trim()||busy)return;
    if(!supabase)return setError('Supabase is not configured for this application.');
    setBusy(true);setError('');setNotice('');
    const body={mode,prompt:prompt.trim(),style,conversationId:conversationId||null,scriptureContext:initialRequest?.scriptureContext||null,lessonId:activeLessonId||null};
    const {data,error:invokeError}=await supabase.functions.invoke('ai-assistant',{body});
    setBusy(false);
    if(invokeError||data?.error){setError(data?.error||invokeError?.message||'SHEKINA AI could not respond.');await refreshQuota();return;}
    setConversationId(data.conversation.id);setPrompt('');setQuota({remaining:data.remaining,dailyLimit:data.dailyLimit,tier:data.tier});
    setNotice('AI-generated guidance. Bible references are provided for you to check in the reader.');
    await load();
    await openConversation({id:data.conversation.id,title:data.conversation.title,mode},true);
    onClearInitialRequest?.();
  };
  const renameConversation=async row=>{
    const title=window.prompt('Name this conversation',row.title);if(!title?.trim())return;
    const {error:saveError}=await supabase.from('ai_conversations').update({title:title.trim().slice(0,160)}).eq('id',row.id).eq('user_id',userId);
    if(saveError)setError('Could not rename the conversation.');else{setConversations(rows=>rows.map(item=>item.id===row.id?{...item,title:title.trim().slice(0,160)}:item));setNotice('Conversation renamed.');}
  };
  const deleteConversation=async row=>{
    if(!window.confirm(`Delete “${row.title}” and its messages?`))return;
    const {error:deleteError}=await supabase.from('ai_conversations').delete().eq('id',row.id).eq('user_id',userId);
    if(deleteError)setError('Could not delete the conversation.');else{setConversations(rows=>rows.filter(item=>item.id!==row.id));if(conversationId===row.id)startNew();setNotice('Conversation deleted.');}
  };
  const saveCurrent=async kind=>{
    if(!latestAssistant)return;
    const title=shortTitle(latestAssistant.content.split('\n').find(Boolean));
    const table=kind==='study'?'ai_saved_studies':'ai_saved_devotionals';
    const values={user_id:userId,title,topic:prompt||mode,content:latestAssistant.content};
    const {error:saveError}=await supabase.from(table).insert(values);
    if(saveError)setError('Could not save this material.');else{setNotice(kind==='study'?'Study saved privately.':'Devotional saved privately.');void load();}
  };
  const savePreferences=async()=>{
    const {error:saveError}=await supabase.from('ai_user_preferences').upsert({user_id:userId,consented:true,response_style:style,preferred_mode:mode,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    if(saveError)setError('Could not save your preference.');else{setPreferencesConsented(true);setNotice('Your response preference is saved.');}
  };
  const acceptProviderUse=async()=>{
    const {error:saveError}=await supabase.from('ai_user_preferences').upsert({user_id:userId,provider_consent:true,consented:preferencesConsented,response_style:style,preferred_mode:mode,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    if(saveError)setError('Could not save your AI provider choice.');else{setProviderConsent(true);setNotice('AI provider use enabled for this account. You can change your choice in account privacy settings.');}
  };
  const revokeProviderUse=async()=>{
    const {error:saveError}=await supabase.from('ai_user_preferences').upsert({user_id:userId,provider_consent:false,consented:preferencesConsented,response_style:style,preferred_mode:mode,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    if(saveError)setError('Could not update your AI provider choice.');else{setProviderConsent(false);setNotice('AI provider use is off for this account.');}
  };
  const updatePreference=async(field,value)=>{
    if(field==='response_style')setStyle(value);else setMode(value);
    if(!preferencesConsented)return;
    const row={user_id:userId,consented:true,response_style:field==='response_style'?value:style,preferred_mode:field==='preferred_mode'?value:mode,updated_at:new Date().toISOString()};
    const {error:saveError}=await supabase.from('ai_user_preferences').upsert(row,{onConflict:'user_id'});
    if(saveError)setError('Your preference could not be saved.');
  };
  const submitFeedback=async(message,rating)=>{
    const {error:feedbackError}=await supabase.from('ai_feedback').upsert({user_id:userId,message_id:message.id,rating},{onConflict:'user_id,message_id'});
    if(feedbackError)setError('Feedback could not be saved.');else setNotice('Thank you for the feedback.');
  };
  const reportAnswer=async message=>{
    const note=window.prompt('Tell the SHEKINA moderators what should be reviewed (do not include private details).');
    if(!note?.trim())return;
    const {error:reportError}=await supabase.from('ai_feedback').upsert({user_id:userId,message_id:message.id,rating:-1,note:note.trim().slice(0,1000),review_status:'open'},{onConflict:'user_id,message_id'});
    if(reportError)setError('Your report could not be sent.');else setNotice('Your report was sent for moderator review.');
  };
  const startVoice=()=>{
    const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Recognition)return setError('Voice input is not supported in this browser. You can type your question instead.');
    const recognizer=new Recognition();recognizer.lang=navigator.language||'en-US';recognizer.interimResults=false;recognizer.maxAlternatives=1;
    recognizer.onresult=event=>setPrompt(previous=>`${previous}${previous?' ':''}${event.results?.[0]?.[0]?.transcript||''}`);
    recognizer.onerror=()=>setError('Voice input stopped. Check microphone permission and try again.');recognizer.onend=()=>setListening(false);
    recognitionRef.current=recognizer;setListening(true);setError('');recognizer.start();
  };
  const saveAdminSettings=async e=>{
    e.preventDefault();
    const {error:saveError}=await supabase.from('ai_runtime_settings').update({enabled:settings.enabled,model:settings.model,free_daily_limit:Number(settings.free_daily_limit),premium_daily_limit:Number(settings.premium_daily_limit),max_prompt_chars:Number(settings.max_prompt_chars),updated_by:userId,updated_at:new Date().toISOString()}).eq('singleton',true);
    if(saveError)setError('AI settings could not be updated. Check moderator permissions.');else setNotice('AI settings updated.');
  };
  const saveKnowledgeSource=async e=>{
    e.preventDefault();
    const {data,error:saveError}=await supabase.from('ai_knowledge_sources').insert({...sourceDraft,active:false,created_by:userId}).select('*').single();
    if(saveError)setError('Could not save the source. Check moderator permissions and the content length.');else{setKnowledgeSources(rows=>[data,...rows]);setSourceDraft({title:'',source_type:'approved_reference',content:''});setNotice('Knowledge source saved as inactive. Review and activate it when ready.');}
  };
  const toggleKnowledgeSource=async source=>{
    const {error:saveError}=await supabase.from('ai_knowledge_sources').update({active:!source.active,updated_at:new Date().toISOString()}).eq('id',source.id);
    if(saveError)setError('Could not update this approved source.');else setKnowledgeSources(rows=>rows.map(item=>item.id===source.id?{...item,active:!source.active}:item));
  };
  const removeKnowledgeSource=async source=>{
    if(!window.confirm(`Delete approved source “${source.title}”?`))return;
    const {error:removeError}=await supabase.from('ai_knowledge_sources').delete().eq('id',source.id);
    if(removeError)setError('Could not delete this source.');else setKnowledgeSources(rows=>rows.filter(item=>item.id!==source.id));
  };
  const usageSummary=useMemo(()=>({requests:usage.length,failed:usage.filter(row=>row.status==='failed').length,tokens:usage.reduce((sum,row)=>sum+(row.input_tokens||0)+(row.output_tokens||0),0),premium:usage.filter(row=>row.tier==='premium').length}),[usage]);

  if(!userId)return <main className="ai-centre"><section className="ai-hero"><p className="ai-eyebrow">SHEKINA AI</p><h1>A thoughtful companion for Scripture and study.</h1><p>Ask Bible questions, explore a verse or prepare a study. Sign in to begin and keep your conversation history private.</p></section><section className="ai-card"><h2>Start with a question</h2><p>Sign in or create an account, then open SHEKINA AI from the feature menu.</p></section></main>;

  return <main className="ai-centre">
    <section className="ai-hero"><div><p className="ai-eyebrow">SHEKINA AI · YOUR BIBLE AND LEARNING ASSISTANT</p><h1>Come with a question.<br/><em>Leave with a clearer next step.</em></h1><p>Explore Scripture, understand lessons and shape a devotional practice. Answers are AI-generated guidance for reflection, not a replacement for the Bible or trusted spiritual leaders.</p></div><div className="ai-hero-mark" aria-hidden="true">✦</div></section>
    <div className="ai-limit-row"><span>{quota?quota.enabled===false?'SHEKINA AI is temporarily unavailable.':`${quota.remaining} of ${quota.dailyLimit} questions left today · ${quota.tier==='premium'?'Premium':'Free'}`:'Checking your daily AI allowance…'}</span><span>Internet connection required · Your chats are private to your account</span></div>
    <nav className="ai-tabs" aria-label="SHEKINA AI"><button className={tab==='assistant'?'active':''} onClick={()=>setTab('assistant')}>Assistant</button><button className={tab==='saved'?'active':''} onClick={()=>setTab('saved')}>Saved studies & devotionals</button>{moderator&&<button className={tab==='admin'?'active':''} onClick={()=>setTab('admin')}>AI settings</button>}</nav>
    {notice&&<p className="ai-status" role="status">{notice}</p>}{error&&<p className="ai-status error" role="alert">{error}</p>}
    {tab==='assistant'&&<div className="ai-layout">
      <aside className="ai-sidebar"><button className="ai-new" onClick={startNew}>＋ New conversation</button><label className="ai-search"><span className="sr-only">Search conversations</span><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search your history"/></label><p className="ai-sidebar-label">RECENT CONVERSATIONS</p>{filteredConversations.map(row=><article className={`ai-conversation ${conversationId===row.id?'selected':''}`} key={row.id}><button onClick={()=>void openConversation(row)}><strong>{row.title}</strong><small>{dateLabel(row.updated_at)} · {row.mode}</small></button><div><button aria-label={`Rename ${row.title}`} title="Rename" onClick={()=>void renameConversation(row)}>✎</button><button aria-label={`Delete ${row.title}`} title="Delete" onClick={()=>void deleteConversation(row)}>×</button></div></article>)}{!filteredConversations.length&&<p className="ai-empty">No saved conversations yet.</p>}</aside>
      <section className="ai-chat"><div className="ai-chat-head"><div><p className="ai-eyebrow">A QUIET PLACE TO LEARN</p><h2>{conversations.find(row=>row.id===conversationId)?.title||'What would you like to explore?'}</h2></div><label>Response style<select value={style} onChange={e=>void updatePreference('response_style',e.target.value)}><option value="simple">Simple</option><option value="detailed">Detailed</option></select></label></div>
        {messages.length===0?<><p className="ai-intro">Choose a starting point, then ask in your own words.</p><div className="ai-prompt-grid">{PROMPTS.map(([value,key])=><button key={value} onClick={()=>{setPrompt(value);setMode(key);}}><span>{MODES.find(item=>item[0]===key)?.[1]}</span><strong>{value}</strong></button>)}</div></>:<div className="ai-messages" aria-live="polite">{messages.map(message=><article className={`ai-message ${message.role}`} key={message.id}><span className="ai-message-label">{message.role==='assistant'?'SHEKINA AI · AI-GENERATED GUIDANCE':'YOU'}</span><div className="ai-message-content">{message.content}</div>{message.role==='assistant'&&<><SpeechControls text={message.content} label="SHEKINA AI response" /><div className="ai-message-actions"><button onClick={()=>void submitFeedback(message,1)} aria-label="This answer was helpful">Helpful</button><button onClick={()=>void submitFeedback(message,-1)} aria-label="This answer was not helpful">Not helpful</button><button onClick={()=>void reportAnswer(message)}>Report issue</button>{mode==='study'&&<button onClick={()=>void saveCurrent('study')}>Save study</button>}{mode==='devotional'&&<button onClick={()=>void saveCurrent('devotional')}>Save devotional</button>}{onOpenBible&&<button onClick={()=>{const match=message.content.match(/\b((?:[1-3]\s)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(\d{1,3}):(\d{1,3})\b/);if(match)onOpenBible(`${match[1]} ${match[2]}:${match[3]}`);else setError('No Bible reference was found in this answer.');}}>Open a cited Bible passage</button>}</div></>}</article>)}{busy&&<article className="ai-message assistant ai-thinking"><span className="ai-message-label">SHEKINA AI IS THINKING</span><div className="ai-dots"><i/><i/><i/></div></article>}<div ref={bottomRef}/></div>}
        <form className="ai-composer" onSubmit={send}><label htmlFor="ai-mode">I want to</label><select id="ai-mode" value={mode} onChange={e=>void updatePreference('preferred_mode',e.target.value)}>{MODES.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select><label className="sr-only" htmlFor="ai-prompt">Your question</label><textarea id="ai-prompt" value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={12000} rows={3} placeholder="Ask about a Bible passage, a learning topic or a prayer practice…"/><div className="ai-composer-footer"><span>AI explanations can be mistaken. Check references in the Bible reader.</span><div><button type="button" className="ai-utility" onClick={()=>listening?(recognitionRef.current?.stop(),setListening(false)):startVoice()}>{listening?'Stop voice':'Use voice'}</button><button className="ai-send" disabled={busy||!prompt.trim()||quota?.enabled===false||quota?.remaining===0}>{busy?'Thinking…':'Ask SHEKINA AI'}</button></div></div></form>
        {!providerConsent&&<div className="ai-consent"><span>Your question and any supplied passage or lesson context will be sent to OpenAI to create a response. SHEKINA stores your conversation privately in your account.</span><button onClick={()=>void acceptProviderUse()}>Enable AI provider use</button></div>}
        {providerConsent&&<div className="ai-consent"><span>AI provider use is enabled for this account. Your requests are sent securely to OpenAI for response generation.</span><button onClick={()=>void revokeProviderUse()}>Turn off AI provider use</button></div>}
        {providerConsent&&!preferencesConsented&&<div className="ai-consent"><span>Personalisation is off. Save only your response style and preferred mode?</span><button onClick={()=>void savePreferences()}>Save my preference</button></div>}
      </section>
    </div>}
    {tab==='saved'&&<section className="ai-saved-grid"><article className="ai-card"><p className="ai-eyebrow">YOUR LIBRARY</p><h2>Saved Bible studies</h2>{savedStudies.map(item=><div className="ai-saved-item" key={item.id}><strong>{item.title}</strong><small>{dateLabel(item.created_at)} · {item.topic}</small><p>{item.content}</p><button onClick={async()=>{const {error:removeError}=await supabase.from('ai_saved_studies').delete().eq('id',item.id).eq('user_id',userId);if(removeError)setError('Could not remove this study.');else setSavedStudies(rows=>rows.filter(row=>row.id!==item.id));}}>Delete</button></div>)}{!savedStudies.length&&<p className="ai-empty">Studies you save will appear here.</p>}</article><article className="ai-card"><p className="ai-eyebrow">YOUR LIBRARY</p><h2>Saved devotionals</h2>{savedDevotionals.map(item=><div className="ai-saved-item" key={item.id}><strong>{item.title}</strong><small>{dateLabel(item.created_at)} · {item.theme}</small><p>{item.content}</p><button onClick={async()=>{const {error:removeError}=await supabase.from('ai_saved_devotionals').delete().eq('id',item.id).eq('user_id',userId);if(removeError)setError('Could not remove this devotional.');else setSavedDevotionals(rows=>rows.filter(row=>row.id!==item.id));}}>Delete</button></div>)}{!savedDevotionals.length&&<p className="ai-empty">Devotionals you save will appear here.</p>}</article></section>}
    {tab==='admin'&&moderator&&<><section className="ai-admin"><article className="ai-card"><p className="ai-eyebrow">SERVICE CONTROLS</p><h2>Configure SHEKINA AI</h2>{settings&&<form className="ai-admin-form" onSubmit={saveAdminSettings}><label><input type="checkbox" checked={settings.enabled} onChange={e=>setSettings({...settings,enabled:e.target.checked})}/> AI service enabled</label><label>OpenAI model<input value={settings.model} onChange={e=>setSettings({...settings,model:e.target.value})}/></label><label>Free daily questions<input type="number" min="0" max="500" value={settings.free_daily_limit} onChange={e=>setSettings({...settings,free_daily_limit:e.target.value})}/></label><label>Premium daily questions<input type="number" min="0" max="2000" value={settings.premium_daily_limit} onChange={e=>setSettings({...settings,premium_daily_limit:e.target.value})}/></label><label>Maximum prompt characters<input type="number" min="100" max="12000" value={settings.max_prompt_chars} onChange={e=>setSettings({...settings,max_prompt_chars:e.target.value})}/></label><button className="ai-send">Save AI controls</button></form>}</article><article className="ai-card"><p className="ai-eyebrow">LAST 30 DAYS · NO PRIVATE PROMPTS SHOWN</p><h2>Aggregate usage</h2><div className="ai-admin-stats"><div><strong>{usageSummary.requests}</strong><span>Requests</span></div><div><strong>{usageSummary.failed}</strong><span>Errors</span></div><div><strong>{usageSummary.tokens.toLocaleString()}</strong><span>Tokens</span></div><div><strong>{usageSummary.premium}</strong><span>Premium requests</span></div></div><p className="ai-muted">Usage totals include only records retained in the AI usage table. Conversation content is not exposed in this dashboard.</p></article></section><section className="ai-card ai-sources"><p className="ai-eyebrow">APPROVED KNOWLEDGE</p><h2>Manage SHEKINA references</h2><p className="ai-muted">Add only material SHEKINA owns or is authorised to use. New sources start inactive. The assistant receives a small set of sources selected by topic.</p><form className="ai-admin-form" onSubmit={saveKnowledgeSource}><label>Source title<input required maxLength="160" value={sourceDraft.title} onChange={e=>setSourceDraft({...sourceDraft,title:e.target.value})}/></label><label>Source type<select value={sourceDraft.source_type} onChange={e=>setSourceDraft({...sourceDraft,source_type:e.target.value})}><option value="approved_reference">Approved reference</option><option value="scripture_context">Scripture context</option><option value="doctrine_note">Doctrine note</option><option value="safety_guidance">Safety guidance</option></select></label><label>Authorised source text<textarea required maxLength="6000" rows="5" value={sourceDraft.content} onChange={e=>setSourceDraft({...sourceDraft,content:e.target.value})}/></label><button className="ai-send">Save inactive source</button></form><div className="ai-source-list">{knowledgeSources.map(source=><article key={source.id}><div><strong>{source.title}</strong><small>{source.source_type} · {source.active?'Active':'Inactive'}</small><p>{source.content}</p></div><div><button className="ai-utility" onClick={()=>void toggleKnowledgeSource(source)}>{source.active?'Deactivate':'Activate'}</button><button className="ai-utility" onClick={()=>void removeKnowledgeSource(source)}>Delete</button></div></article>)}{!knowledgeSources.length&&<p className="ai-empty">No approved reference sources have been added.</p>}</div></section><section className="ai-card ai-sources"><p className="ai-eyebrow">PRIVATE REPORTS</p><h2>Answer reports for review</h2><p className="ai-muted">Only user-submitted report notes are shown. Conversation text and account details remain hidden.</p>{reports.filter(report=>report.review_status==='open').map(report=><article className="ai-report" key={report.id}><p>{report.note}</p><small>{dateLabel(report.created_at)}</small><button className="ai-utility" onClick={async()=>{const {error:reviewError}=await supabase.from('ai_feedback').update({review_status:'resolved'}).eq('id',report.id);if(reviewError)setError('Could not update report status.');else setReports(rows=>rows.map(item=>item.id===report.id?{...item,review_status:'resolved'}:item));}}>Mark reviewed</button></article>)}{!reports.some(report=>report.review_status==='open')&&<p className="ai-empty">There are no open answer reports.</p>}</section></>}
  </main>;
}
