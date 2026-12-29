import { useCallback, useEffect, useMemo, useState } from 'react';
import { DAILY_PRAYERS } from './data/lifeosContent';
import { supabase } from './lib/supabase';
import SpeechControls from './SpeechControls';
import './PrayerCentre.css';

const CATEGORIES = ['Healing', 'Family', 'Marriage', 'Financial breakthrough', 'Spiritual growth', 'Protection', 'Education', 'Employment', 'Thanksgiving', 'Forgiveness', 'Deliverance'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TABS = [['home', 'Overview'], ['journal', 'My journal'], ['wall', 'Prayer wall'], ['answered', 'Answered'], ['reminders', 'Reminders'], ['premium', 'Premium']];
const todayPrayer = () => DAILY_PRAYERS[Math.floor(Date.now() / 86400000) % DAILY_PRAYERS.length];
const dateLabel = (date) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(date));

export default function PrayerCentrePage({ session, prayerFocus, setPrayerFocus, defaultPrayerFocuses, onNavigate }) {
  const userId = session?.user?.id;
  const [tab, setTab] = useState('home');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [prayers, setPrayers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [interactions, setInteractions] = useState([]);
  const [testimonies, setTestimonies] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [premium, setPremium] = useState([]);
  const [reports, setReports] = useState([]);
  const [isModerator, setIsModerator] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All categories');
  const [journalDraft, setJournalDraft] = useState({ id: '', title: '', body: '', category: 'Spiritual growth', is_answered: false });
  const [requestDraft, setRequestDraft] = useState({ title: '', body: '', category: 'Spiritual growth', visibility: 'public' });
  const [testimonyDraft, setTestimonyDraft] = useState({ title: '', body: '', visibility: 'private' });
  const [reminderDraft, setReminderDraft] = useState({ label: 'Time to pray', day_of_week: '1', local_time: '18:30' });
  const [reportDraft, setReportDraft] = useState({});
  const [premiumDraft, setPremiumDraft] = useState({ id: '', title: '', summary: '', content_type: 'programme', body: '', audio_url: '' });
  const [notificationPermission, setNotificationPermission] = useState(() => ('Notification' in window ? Notification.permission : 'unsupported'));

  const load = useCallback(async () => {
    if (!supabase || !userId) return;
    setBusy(true); setError('');
    const results = await Promise.all([
      supabase.from('personal_prayers').select('*').order('updated_at', { ascending: false }),
      supabase.from('prayer_requests').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('answered_prayers').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('prayer_reminders').select('*').order('day_of_week').order('local_time'),
      supabase.rpc('is_moderator')
    ]);
    const failures = results.filter((result) => result.error);
    if (failures.length) setError(failures[0].error.message || 'Prayer Centre data could not be loaded. Apply the Prayer Centre database migration and try again.');
    if (results[0].data) setPrayers(results[0].data);
    if (results[1].data) setRequests(results[1].data);
    if (results[2].data) setTestimonies(results[2].data);
    if (results[3].data) setReminders(results[3].data);
    setIsModerator(Boolean(results[4].data));
    const requestIds = (results[1].data || []).filter((row) => row.visibility === 'public' && ['approved', 'answered'].includes(row.status)).map((row) => row.id);
    if (requestIds.length) {
      const [counts, mine] = await Promise.all([
        supabase.from('prayer_interactions').select('prayer_request_id').in('prayer_request_id', requestIds),
        supabase.from('prayer_interactions').select('prayer_request_id').eq('user_id', userId).in('prayer_request_id', requestIds)
      ]);
      setInteractions((counts.data || []).reduce((acc, row) => { acc[row.prayer_request_id] = (acc[row.prayer_request_id] || 0) + 1; return acc; }, {}));
      setPrayed(new Set((mine.data || []).map((row) => row.prayer_request_id)));
    }
    if (results[4].data) {
      const [content, reported] = await Promise.all([
        supabase.from('premium_prayer_content').select('*').order('created_at', { ascending: false }),
        supabase.from('prayer_request_reports').select('id, prayer_request_id, reason, status, created_at').eq('status', 'open').order('created_at', { ascending: false })
      ]);
      if (content.data) setPremium(content.data);
      if (reported.data) setReports(reported.data);
    }
    setBusy(false);
  }, [userId]);
  const [prayed, setPrayed] = useState(() => new Set());
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!userId || !reminders.length) return undefined;
    const check = () => {
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const due = reminders.filter((item) => item.enabled && item.day_of_week === now.getDay() && String(item.local_time).slice(0, 5) === time);
      due.forEach((item) => {
        const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const key = `prayer-reminder:${item.id}:${localDate}`;
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, 'sent');
        setNotice(item.label);
        if ('Notification' in window && Notification.permission === 'granted') {
          const show = async () => { try { const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null; if (registration?.showNotification) await registration.showNotification('SHEKINA Prayer Centre', { body: item.label, icon: '/spirit-icon-192.png', tag: key }); else new Notification('SHEKINA Prayer Centre', { body: item.label, tag: key }); } catch { /* In-app reminder remains available if notification display is unavailable. */ } };
          void show();
        }
      });
    };
    check(); const timer = window.setInterval(check, 15000);
    return () => window.clearInterval(timer);
  }, [userId, reminders]);

  const run = async (operation, success) => {
    setError(''); setNotice('');
    const { error: operationError } = await operation;
    if (operationError) { setError(operationError.message || 'That change could not be saved.'); return false; }
    setNotice(success); await load(); return true;
  };
  const saveJournal = async (event) => {
    event.preventDefault();
    if (!userId) return setError('Sign in to save a private prayer journal.');
    const payload = { user_id: userId, title: journalDraft.title.trim(), body: journalDraft.body.trim(), category: journalDraft.category, is_answered: journalDraft.is_answered, updated_at: new Date().toISOString() };
    if (!payload.title || !payload.body) return setError('Add a title and prayer before saving.');
    const operation = journalDraft.id ? supabase.from('personal_prayers').update(payload).eq('id', journalDraft.id) : supabase.from('personal_prayers').insert(payload);
    if (await run(operation, journalDraft.id ? 'Prayer updated.' : 'Prayer saved privately.')) setJournalDraft({ id: '', title: '', body: '', category: 'Spiritual growth', is_answered: false });
  };
  const submitRequest = async (event) => {
    event.preventDefault();
    if (!userId) return setError('Sign in to submit a prayer request.');
    await run(supabase.from('prayer_requests').insert({ ...requestDraft, user_id: userId, status: 'pending' }), 'Request submitted for community review.');
    setRequestDraft({ title: '', body: '', category: 'Spiritual growth', visibility: 'public' });
  };
  const submitTestimony = async (event) => {
    event.preventDefault();
    if (!userId) return setError('Sign in to record an answered prayer.');
    await run(supabase.from('answered_prayers').insert({ ...testimonyDraft, user_id: userId, status: 'pending' }), testimonyDraft.visibility === 'public' ? 'Testimony submitted for moderator approval.' : 'Private testimony saved.');
    setTestimonyDraft({ title: '', body: '', visibility: 'private' });
  };
  const addReminder = async (event) => {
    event.preventDefault();
    if (!userId) return setError('Sign in to sync prayer reminders to your account.');
    await run(supabase.from('prayer_reminders').insert({ ...reminderDraft, user_id: userId, day_of_week: Number(reminderDraft.day_of_week), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos' }), 'Weekly prayer reminder saved.');
  };
  const requestNotifications = async () => {
    if (!('Notification' in window)) return setError('This browser does not support notifications.');
    if (Notification.permission === 'denied') return setError('Notifications are blocked in browser settings. SHEKINA will not ask again.');
    const permission = await Notification.requestPermission(); setNotificationPermission(permission);
    setNotice(permission === 'granted' ? 'Prayer notifications are enabled while the app can run.' : 'Notifications were not enabled. Your schedule is still saved.');
  };
  const togglePrayed = async (request) => {
    if (!userId) return setError('Sign in to pray with the community.');
    const already = prayed.has(request.id);
    const result = already
      ? await supabase.from('prayer_interactions').delete().eq('prayer_request_id', request.id).eq('user_id', userId)
      : await supabase.from('prayer_interactions').insert({ prayer_request_id: request.id, user_id: userId });
    if (result.error) setError(result.error.message); else { setPrayed((current) => { const next = new Set(current); already ? next.delete(request.id) : next.add(request.id); return next; }); setInteractions((current) => ({ ...current, [request.id]: Math.max(0, (current[request.id] || 0) + (already ? -1 : 1)) })); }
  };
  const filteredPrayers = useMemo(() => prayers.filter((entry) => {
    const matches = categoryFilter === 'All categories' || entry.category === categoryFilter;
    return matches && `${entry.title} ${entry.body} ${entry.category}`.toLowerCase().includes(query.toLowerCase());
  }), [prayers, query, categoryFilter]);
  const wall = requests.filter((request) => request.visibility === 'public' && ['approved', 'answered'].includes(request.status));
  const ownRequests = requests.filter((request) => request.user_id === userId);
  const publicTestimonies = testimonies.filter((entry) => entry.visibility === 'public' && entry.status === 'approved');
  const myTestimonies = testimonies.filter((entry) => entry.user_id === userId);
  const dayPrayer = todayPrayer();

  const nav = <nav className="pc-tabs" aria-label="Prayer Centre sections">{TABS.map(([id, label]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>)}</nav>;
  const authPrompt = !userId && <div className="pc-auth"><span>Make this a personal place to pray</span><p>Sign in to keep private journal entries, save reminders, and join the community wall.</p><button className="pc-button" onClick={() => onNavigate('signin')}>Sign in or create account</button></div>;
  return <main className="content-page prayer-centre" aria-busy={busy}>
    <header className="pc-header"><div><p className="pc-eyebrow">SHEKINA · THE LIVING WORD</p><h1>Prayer Centre</h1><p>A quiet place to bring your heart to God and stand with one another.</p></div><button className="pc-outline" onClick={() => onNavigate('reminders')}>Reminder settings ↗</button></header>
    {nav}
    {error && <p className="pc-message error" role="alert">{error}</p>}{notice && <p className="pc-message" role="status">{notice}</p>}
    {busy && <p className="pc-loading" role="status">Opening your Prayer Centre…</p>}
    {authPrompt}
    {tab === 'home' && <>
      <section className="pc-welcome"><div><p className="pc-eyebrow">A MOMENT WITH GOD</p><h2>Be still. You are held.</h2><p>Bring what is on your heart, then take one gentle step in prayer.</p><button className="pc-button gold" onClick={() => setTab('journal')}>Write a private prayer</button></div><span aria-hidden="true">✧</span></section>
      <div className="pc-overview-grid"><article className="pc-card pc-daily"><p className="pc-eyebrow">TODAY’S PRAYER</p><h2>{dayPrayer.title}</h2><p>{dayPrayer.text}</p><SpeechControls text={`${dayPrayer.title}. ${dayPrayer.text}`} label={dayPrayer.title} /><span className="pc-note">A short original devotional prayer</span></article>
        <article className="pc-card"><p className="pc-eyebrow">YOUR PRAYER LIFE</p><div className="pc-stat-grid"><div><strong>{prayers.length}</strong><span>journal prayers</span></div><div><strong>{prayers.filter((item) => item.is_answered).length + myTestimonies.length}</strong><span>answered prayers</span></div><div><strong>{ownRequests.length}</strong><span>requests</span></div></div></article></div>
      <section className="pc-section"><div className="pc-section-head"><div><p className="pc-eyebrow">FIND YOUR FOCUS</p><h2>Prayer categories</h2></div><button className="pc-link" onClick={() => setTab('wall')}>Community wall →</button></div><div className="pc-category-grid">{CATEGORIES.map((category, i) => <button key={category} onClick={() => { setPrayerFocus(defaultPrayerFocuses[i % defaultPrayerFocuses.length]); setTab('journal'); setJournalDraft((draft) => ({ ...draft, category })); }}><span>{['✦','⌂','♡','◌','✧','◈','⌖','↗','❋','☼','✺'][i]}</span>{category}</button>)}</div></section>
      <div className="pc-overview-grid"><article className="pc-card pc-focus"><p className="pc-eyebrow">PRAYER OF THE DAY</p><h2>{prayerFocus.title}</h2><p>{prayerFocus.text}</p><SpeechControls text={`${prayerFocus.title}. ${prayerFocus.text}`} label={prayerFocus.title} /><button className="pc-link" onClick={() => onNavigate('bible')}>Read Psalm 23 →</button></article><article className="pc-card"><p className="pc-eyebrow">QUICK ACCESS</p><div className="pc-quick-links"><button onClick={() => setTab('journal')}>✎ <span>Personal journal</span> →</button><button onClick={() => setTab('wall')}>♡ <span>Community prayer wall</span> →</button><button onClick={() => setTab('answered')}>✧ <span>Answered prayers</span> →</button><button onClick={() => setTab('reminders')}>◷ <span>Prayer reminders</span> →</button></div></article></div>
      {reminders.filter((item) => item.enabled).length > 0 && <section className="pc-section"><p className="pc-eyebrow">UPCOMING</p><h2>Your prayer reminders</h2><div className="pc-reminder-list">{reminders.filter((item) => item.enabled).slice(0, 3).map((item) => <div key={item.id}><span>{DAYS[item.day_of_week]} · {String(item.local_time).slice(0,5)}</span><strong>{item.label}</strong></div>)}</div></section>}
    </>}
    {tab === 'journal' && <section className="pc-section"><div className="pc-section-head"><div><p className="pc-eyebrow">PRIVATE TO YOU</p><h2>Your prayer journal</h2><p>Only your signed-in account can access these entries.</p></div></div><form className="pc-form" onSubmit={saveJournal}><label>Prayer title<input value={journalDraft.title} onChange={(e) => setJournalDraft({ ...journalDraft, title: e.target.value })} maxLength="120" required /></label><label>Category<select value={journalDraft.category} onChange={(e) => setJournalDraft({ ...journalDraft, category: e.target.value })}>{CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></label><label className="wide">Your prayer<textarea rows="5" value={journalDraft.body} onChange={(e) => setJournalDraft({ ...journalDraft, body: e.target.value })} maxLength="10000" required /></label><label className="pc-check"><input type="checkbox" checked={journalDraft.is_answered} onChange={(e) => setJournalDraft({ ...journalDraft, is_answered: e.target.checked })} /> Mark as answered</label><div><button className="pc-button">{journalDraft.id ? 'Update prayer' : 'Save prayer'}</button>{journalDraft.id && <button type="button" className="pc-outline" onClick={() => setJournalDraft({ id:'', title:'', body:'', category:'Spiritual growth', is_answered:false })}>Cancel</button>}</div></form><div className="pc-toolbar"><input type="search" placeholder="Search your prayers" value={query} onChange={(e) => setQuery(e.target.value)} /><select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option>All categories</option>{CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></div><div className="pc-entry-list">{filteredPrayers.map((entry) => <article className="pc-card" key={entry.id}><div className="pc-entry-meta"><span>{entry.category}</span><span>{entry.is_answered ? 'Answered' : dateLabel(entry.created_at)}</span></div><h3>{entry.title}</h3><p>{entry.body}</p><SpeechControls text={`${entry.title}. ${entry.body}`} label={entry.title} /><div className="pc-entry-actions"><button onClick={() => setJournalDraft({ id: entry.id, title: entry.title, body: entry.body, category: entry.category, is_answered: entry.is_answered })}>Edit</button><button onClick={() => run(supabase.from('personal_prayers').delete().eq('id', entry.id), 'Prayer deleted.')}>Delete</button></div></article>)}{!filteredPrayers.length && <p className="pc-empty">No journal prayers match yet. You can begin with a few honest words.</p>}</div></section>}
    {tab === 'wall' && <section className="pc-section"><div className="pc-section-head"><div><p className="pc-eyebrow">CARRY ONE ANOTHER</p><h2>Community prayer wall</h2><p>Public requests appear after moderator review. Private requests stay with you.</p></div></div><form className="pc-form" onSubmit={submitRequest}><label>Request title<input value={requestDraft.title} onChange={(e) => setRequestDraft({ ...requestDraft, title: e.target.value })} maxLength="120" required /></label><label>Category<select value={requestDraft.category} onChange={(e) => setRequestDraft({ ...requestDraft, category: e.target.value })}>{CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></label><label className="wide">What would you like prayer for?<textarea rows="4" value={requestDraft.body} onChange={(e) => setRequestDraft({ ...requestDraft, body: e.target.value })} maxLength="3000" required /></label><label>Visibility<select value={requestDraft.visibility} onChange={(e) => setRequestDraft({ ...requestDraft, visibility: e.target.value })}><option value="public">Share with community</option><option value="private">Keep private</option></select></label><div><button className="pc-button">Submit request</button></div></form><h3 className="pc-subhead">Community requests</h3><div className="pc-entry-list">{wall.map((entry) => <article className="pc-card" key={entry.id}><div className="pc-entry-meta"><span>{entry.category}</span><span>{entry.status === 'answered' ? 'Answered' : dateLabel(entry.created_at)}</span></div><h3>{entry.title}</h3><p>{entry.body}</p><div className="pc-entry-actions"><button onClick={() => togglePrayed(entry)}>{prayed.has(entry.id) ? '✓ Prayed' : '♡ Pray'} · {interactions[entry.id] || 0}</button><button onClick={() => setReportDraft({ ...reportDraft, [entry.id]: reportDraft[entry.id] === undefined ? '' : undefined })}>Report</button></div>{reportDraft[entry.id] !== undefined && <form onSubmit={(e) => { e.preventDefault(); run(supabase.from('prayer_request_reports').insert({ prayer_request_id: entry.id, reporter_id: userId, reason: reportDraft[entry.id] }), 'Report sent to moderators.'); }}><input aria-label="Reason for report" value={reportDraft[entry.id]} onChange={(e) => setReportDraft({ ...reportDraft, [entry.id]: e.target.value })} placeholder="Brief reason" maxLength="500" required /><button>Send report</button></form>}</article>)}{!wall.length && <p className="pc-empty">Approved community requests will appear here.</p>}</div>{ownRequests.length > 0 && <><h3 className="pc-subhead">Your submissions</h3>{ownRequests.map((entry) => <p className="pc-own-status" key={entry.id}><strong>{entry.title}</strong><span>{entry.visibility} · {entry.status}</span>{entry.status === 'approved' && <button onClick={() => run(supabase.from('prayer_requests').update({ status: 'answered' }).eq('id', entry.id), 'Your prayer is marked answered.')}>Mark answered</button>}{entry.status === 'pending' && <button onClick={() => run(supabase.from('prayer_requests').delete().eq('id', entry.id), 'Request removed.')}>Delete</button>}</p>)}</>}</section>}
    {tab === 'answered' && <section className="pc-section"><div className="pc-section-head"><div><p className="pc-eyebrow">REMEMBER HIS FAITHFULNESS</p><h2>Answered prayers</h2><p>Keep a private record or share your testimony for moderator approval.</p></div></div><form className="pc-form" onSubmit={submitTestimony}><label>Testimony title<input value={testimonyDraft.title} onChange={(e) => setTestimonyDraft({ ...testimonyDraft, title: e.target.value })} maxLength="120" required /></label><label>Sharing<select value={testimonyDraft.visibility} onChange={(e) => setTestimonyDraft({ ...testimonyDraft, visibility: e.target.value })}><option value="private">Private to me</option><option value="public">Submit publicly for review</option></select></label><label className="wide">Your testimony<textarea rows="5" value={testimonyDraft.body} onChange={(e) => setTestimonyDraft({ ...testimonyDraft, body: e.target.value })} maxLength="5000" required /></label><div><button className="pc-button">Save testimony</button></div></form><h3 className="pc-subhead">Community testimonies</h3><div className="pc-entry-list">{publicTestimonies.map((entry) => <article className="pc-card" key={entry.id}><p className="pc-eyebrow">COMMUNITY TESTIMONY</p><h3>{entry.title}</h3><p>{entry.body}</p></article>)}{!publicTestimonies.length && <p className="pc-empty">Approved community testimonies will be shown here.</p>}</div><h3 className="pc-subhead">Your records</h3>{myTestimonies.map((entry) => <article className="pc-own-status" key={entry.id}><strong>{entry.title}</strong><span>{entry.visibility} · {entry.status}</span>{entry.status === 'pending' && <button onClick={() => run(supabase.from('answered_prayers').delete().eq('id', entry.id), 'Testimony deleted.')}>Delete</button>}</article>)}</section>}
    {tab === 'reminders' && <section className="pc-section"><div className="pc-section-head"><div><p className="pc-eyebrow">MAKE SPACE EACH WEEK</p><h2>Prayer reminders</h2><p>Reminders are saved to your account and can alert you while the app is open.</p></div><button className="pc-outline" onClick={requestNotifications}>Notifications: {notificationPermission}</button></div><form className="pc-form" onSubmit={addReminder}><label>Reminder name<input value={reminderDraft.label} onChange={(e) => setReminderDraft({ ...reminderDraft, label: e.target.value })} maxLength="120" required /></label><label>Day<select value={reminderDraft.day_of_week} onChange={(e) => setReminderDraft({ ...reminderDraft, day_of_week: e.target.value })}>{DAYS.map((day, i) => <option value={i} key={day}>{day}</option>)}</select></label><label>Time<input type="time" value={reminderDraft.local_time} onChange={(e) => setReminderDraft({ ...reminderDraft, local_time: e.target.value })} required /></label><div><button className="pc-button">Add reminder</button></div></form><div className="pc-entry-list">{reminders.map((item) => <article className="pc-reminder-row pc-card" key={item.id}><label className="pc-check"><input type="checkbox" checked={item.enabled} onChange={(e) => run(supabase.from('prayer_reminders').update({ enabled: e.target.checked, updated_at: new Date().toISOString() }).eq('id', item.id), 'Reminder updated.')} /> {DAYS[item.day_of_week]} · {String(item.local_time).slice(0,5)}</label><strong>{item.label}</strong><button className="pc-link" onClick={() => run(supabase.from('prayer_reminders').delete().eq('id', item.id), 'Reminder deleted.')}>Delete</button></article>)}{!reminders.length && <p className="pc-empty">Create a weekly moment for prayer.</p>}</div><p className="pc-note">Browser notifications may be paused when the app is closed. Reliable delivery while closed requires web push or native notification setup.</p></section>}
    {tab === 'premium' && <section className="pc-section"><div className="pc-premium-hero"><p className="pc-eyebrow">SHEKINA PREMIUM</p><h2>Go deeper in prayer</h2><p>Guided programmes, prayer courses, challenges, growth materials and audio collections.</p></div>{premium.length ? <div className="pc-entry-list">{premium.map((item) => <article className="pc-card" key={item.id}><p className="pc-eyebrow">{item.content_type.toUpperCase()}</p><h3>{item.title}</h3><p>{item.summary}</p>{item.content?.body && <p>{item.content.body}</p>}{item.content?.audio_url && <audio controls preload="none" src={item.content.audio_url} aria-label={`Play ${item.title}`} />}{isModerator && <div className="pc-entry-actions"><button onClick={() => setPremiumDraft({ id:item.id, title:item.title, summary:item.summary, content_type:item.content_type, body:item.content?.body || '', audio_url:item.content?.audio_url || '' })}>Edit</button><button onClick={() => run(supabase.from('premium_prayer_content').delete().eq('id', item.id), 'Premium content deleted.')}>Delete</button></div>}</article>)}</div> : <div className="pc-empty">Premium materials are available to accounts with an active backend entitlement. Ask the SHEKINA team about access.</div>}{isModerator && <div className="pc-admin-panel"><h3>Prayer moderation</h3><div className="pc-stat-grid"><div><strong>{requests.filter((x) => x.status === 'pending').length}</strong><span>requests awaiting review</span></div><div><strong>{testimonies.filter((x) => x.status === 'pending').length}</strong><span>testimonies awaiting review</span></div><div><strong>{reports.length}</strong><span>open reports</span></div></div><p>You have moderator access. Review and publish community requests or testimonies using these controls.</p>{requests.filter((x) => x.status === 'pending').map((entry) => <div className="pc-own-status" key={entry.id}><strong>{entry.title}</strong><span>Prayer request · {entry.visibility}</span><button onClick={() => run(supabase.from('prayer_requests').update({ status: 'approved' }).eq('id', entry.id), 'Request approved.')}>Approve</button><button onClick={() => run(supabase.from('prayer_requests').update({ status: 'rejected' }).eq('id', entry.id), 'Request rejected.')}>Reject</button></div>)}{reports.map((report) => <div className="pc-own-status" key={report.id}><strong>Reported prayer</strong><span>{report.reason}</span><button onClick={() => run(supabase.from('prayer_request_reports').update({ status: 'resolved' }).eq('id', report.id), 'Report resolved.')}>Resolve report</button><button onClick={() => run(supabase.from('prayer_requests').update({ status: 'rejected' }).eq('id', report.prayer_request_id), 'Request removed from the wall.')}>Remove request</button></div>)}{testimonies.filter((x) => x.status === 'pending').map((entry) => <div className="pc-own-status" key={entry.id}><strong>{entry.title}</strong><span>Testimony · {entry.visibility}</span><button onClick={() => run(supabase.from('answered_prayers').update({ status: 'approved' }).eq('id', entry.id), 'Testimony approved.')}>Approve</button><button onClick={() => run(supabase.from('answered_prayers').update({ status: 'rejected' }).eq('id', entry.id), 'Testimony rejected.')}>Reject</button></div>)}<form className="pc-form pc-premium-form" onSubmit={(e) => { e.preventDefault(); const payload = { title: premiumDraft.title, summary: premiumDraft.summary, content_type: premiumDraft.content_type, content: { body: premiumDraft.body, audio_url: premiumDraft.audio_url }, published: true, updated_at: new Date().toISOString() }; const save = premiumDraft.id ? supabase.from('premium_prayer_content').update(payload).eq('id', premiumDraft.id) : supabase.from('premium_prayer_content').insert(payload); run(save, premiumDraft.id ? 'Premium content updated.' : 'Premium content published.'); setPremiumDraft({ id:'', title:'', summary:'', content_type:'programme', body:'', audio_url:'' }); }}><h4>{premiumDraft.id ? 'Edit premium content' : 'Publish premium content'}</h4><label>Title<input value={premiumDraft.title} onChange={(e) => setPremiumDraft({ ...premiumDraft, title: e.target.value })} required /></label><label>Type<select value={premiumDraft.content_type} onChange={(e) => setPremiumDraft({ ...premiumDraft, content_type: e.target.value })}>{['programme','course','challenge','material','audio'].map((kind) => <option key={kind}>{kind}</option>)}</select></label><label className="wide">Summary<input value={premiumDraft.summary} onChange={(e) => setPremiumDraft({ ...premiumDraft, summary: e.target.value })} required /></label><label className="wide">Content<textarea rows="4" value={premiumDraft.body} onChange={(e) => setPremiumDraft({ ...premiumDraft, body: e.target.value })} required /></label>{premiumDraft.content_type === 'audio' && <label className="wide">Audio file URL<input type="url" value={premiumDraft.audio_url} onChange={(e) => setPremiumDraft({ ...premiumDraft, audio_url: e.target.value })} placeholder="https://…/prayer-audio.mp3" /></label>}<button className="pc-button">{premiumDraft.id ? 'Save changes' : 'Publish'}</button>{premiumDraft.id && <button type="button" className="pc-outline" onClick={() => setPremiumDraft({ id:'', title:'', summary:'', content_type:'programme', body:'', audio_url:'' })}>Cancel edit</button>}</form></div>}</section>}
  </main>;
}
