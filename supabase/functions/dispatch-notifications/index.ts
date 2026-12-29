import { createClient } from 'npm:@supabase/supabase-js@2';
import webPush from 'npm:web-push@3.6.7';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const env = (name: string) => Deno.env.get(name) || '';

Deno.serve(async (request) => {
  if (request.method !== 'POST' || request.headers.get('x-cron-secret') !== env('NOTIFICATION_CRON_SECRET')) return json(401, { error: 'Unauthorized' });
  const url = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json(500, { error: 'Supabase server configuration is incomplete.' });
  const db = createClient(url, key, { auth: { persistSession: false } });
  const publicKey = env('VAPID_PUBLIC_KEY'), privateKey = env('VAPID_PRIVATE_KEY'), subject = env('VAPID_SUBJECT');
  const pushReady = Boolean(publicKey && privateKey && subject);
  if (pushReady) webPush.setVapidDetails(subject, publicKey, privateKey);
  const now = new Date();
  const prefsResult = await db.from('notification_preferences').select('*');
  const prefByUser = new Map((prefsResult.data || []).map((row) => [row.user_id, row]));
  const subscriptionsResult = pushReady ? await db.from('push_subscriptions').select('*') : { data: [] };
  const subscriptions = new Map<string, any[]>();
  for (const row of subscriptionsResult.data || []) subscriptions.set(row.user_id, [...(subscriptions.get(row.user_id) || []), row]);
  let remindersSent = 0, announcementsSent = 0, pushSent = 0, pushFailed = 0;

  const quiet = (prefs: any, timezone: string) => {
    if (!prefs?.quiet_hours_enabled) return false;
    try {
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: prefs.timezone || timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
      const [h, m] = time.split(':').map(Number), [sh, sm] = String(prefs.quiet_start).slice(0, 5).split(':').map(Number), [eh, em] = String(prefs.quiet_end).slice(0, 5).split(':').map(Number);
      const current = h * 60 + m, start = sh * 60 + sm, end = eh * 60 + em;
      return start === end || (start < end ? current >= start && current < end : current >= start || current < end);
    } catch { return false; }
  };
  const localSchedule = (reminder: any) => {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: reminder.timezone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
      const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      const day = ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>)[values.weekday];
      const [hour, minute] = String(reminder.local_time).slice(0, 5).split(':').map(Number);
      const delta = Number(values.hour) * 60 + Number(values.minute) - (hour * 60 + minute);
      return { due: day === reminder.day_of_week && delta >= 0 && delta <= 5, date: `${values.year}-${values.month}-${values.day}` };
    } catch { return { due: false, date: '' }; }
  };
  const deliver = async (userId: string, category: string, title: string, body: string, target: string, eventKey: string, prefs: any) => {
    if (prefs?.pause_nonessential || quiet(prefs, prefs?.timezone || 'UTC')) return false;
    const preferenceKey = category === 'prayer' ? 'prayer_reminders' : category === 'bible' || category === 'study' ? 'bible_notifications' : category === 'devotional' || category === 'fasting' || category === 'reflection' ? 'daily_reminders' : category === 'worship' ? 'worship_notifications' : category === 'learning' || category === 'seminar' ? 'learning_notifications' : category === 'community' ? 'community_notifications' : null;
    if (preferenceKey && prefs && prefs[preferenceKey] === false) return false;
    const inserted = await db.from('user_notifications').insert({ user_id: userId, category, title, body, target, dedupe_key: eventKey }).select('id').maybeSingle();
    if (inserted.error?.code === '23505') return false;
    if (inserted.error) throw inserted.error;
    await db.from('notification_delivery_logs').insert({ user_id: userId, event_key: eventKey, channel: 'in_app', status: 'sent', delivered_at: now.toISOString() });
    if (prefs?.push_enabled && pushReady) {
      for (const row of subscriptions.get(userId) || []) {
        try {
          await webPush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_key } }, JSON.stringify({ title, body, url: target, tag: eventKey }));
          pushSent += 1;
          await db.from('notification_delivery_logs').insert({ user_id: userId, event_key: eventKey, channel: 'push', status: 'sent', delivered_at: now.toISOString() });
        } catch (error) {
          pushFailed += 1;
          const status = (error as any)?.statusCode;
          if (status === 404 || status === 410) await db.from('push_subscriptions').delete().eq('id', row.id);
          await db.from('notification_delivery_logs').insert({ user_id: userId, event_key: eventKey, channel: 'push', status: 'failed', detail: String((error as Error)?.message || 'Push delivery failed').slice(0, 500) });
        }
      }
    }
    return true;
  };

  const { data: reminders, error: reminderError } = await db.from('user_reminders').select('*').eq('enabled', true);
  if (reminderError) return json(500, { error: reminderError.message });
  for (const reminder of reminders || []) {
    const local = localSchedule(reminder);
    if (!local.due || !local.date || reminder.last_delivered_local_date === local.date) continue;
    try {
      const sent = await deliver(reminder.user_id, reminder.category, reminder.label, reminder.message || 'A gentle moment for your spiritual routine.', '#/' + (reminder.category === 'prayer' ? 'prayer' : reminder.category === 'learning' || reminder.category === 'seminar' ? 'learning' : reminder.category === 'worship' ? 'songs' : reminder.category === 'devotional' ? 'devotional' : 'bible'), `reminder:${reminder.id}:${local.date}`, prefByUser.get(reminder.user_id));
      if (sent) { remindersSent += 1; await db.from('user_reminders').update({ last_delivered_local_date: local.date }).eq('id', reminder.id); }
    } catch (error) { console.error('Reminder dispatch error', reminder.id, error); }
  }

  const { data: prayerReminders, error: prayerError } = await db.from('prayer_reminders').select('*').eq('enabled', true);
  if (prayerError) return json(500, { error: prayerError.message });
  for (const reminder of prayerReminders || []) {
    const local = localSchedule(reminder);
    if (!local.due || !local.date) continue;
    try {
      if (await deliver(reminder.user_id, 'prayer', reminder.label, 'Your scheduled time for prayer has arrived.', '#/prayer', `prayer-reminder:${reminder.id}:${local.date}`, prefByUser.get(reminder.user_id))) remindersSent += 1;
    } catch (error) { console.error('Prayer reminder dispatch error', reminder.id, error); }
  }

  const soon = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const communityEvents = await db.from('community_events').select('id,title,starts_at').eq('status', 'published').gt('starts_at', now.toISOString()).lte('starts_at', soon);
  const learningEvents = await db.from('learning_events').select('id,title,starts_at').eq('published', true).gt('starts_at', now.toISOString()).lte('starts_at', soon);
  if (communityEvents.error || learningEvents.error) return json(500, { error: communityEvents.error?.message || learningEvents.error?.message });
  for (const event of communityEvents.data || []) {
    const registrations = await db.from('community_event_attendees').select('user_id').eq('event_id', event.id);
    for (const row of registrations.data || []) {
      try { if (await deliver(row.user_id, 'community', 'Community event reminder', `${event.title} starts within 24 hours.`, '#/community', `community-event:${event.id}:${row.user_id}`, prefByUser.get(row.user_id))) remindersSent += 1; } catch (error) { console.error('Community event reminder error', error); }
    }
  }
  for (const event of learningEvents.data || []) {
    const registrations = await db.from('learning_event_registrations').select('user_id').eq('event_id', event.id);
    for (const row of registrations.data || []) {
      try { if (await deliver(row.user_id, 'learning', 'Seminar reminder', `${event.title} starts within 24 hours.`, '#/learning', `learning-event:${event.id}:${row.user_id}`, prefByUser.get(row.user_id))) remindersSent += 1; } catch (error) { console.error('Learning event reminder error', error); }
    }
  }

  const { data: announcements, error: announcementError } = await db.from('admin_announcements').select('*').eq('status', 'scheduled').lte('scheduled_at', now.toISOString()).limit(100);
  if (announcementError) return json(500, { error: announcementError.message });
  if (announcements?.length) {
    const userRows: any[] = [];
    for (let page = 1; ; page += 1) {
      const batch = await db.auth.admin.listUsers({ page, perPage: 1000 });
      if (batch.error) { console.error('Announcement audience lookup failed', batch.error); break; }
      userRows.push(...(batch.data?.users || []));
      if ((batch.data?.users || []).length < 1000) break;
    }
    for (const announcement of announcements) {
      const audienceUsers = userRows.filter((account) => announcement.audience !== 'members' || prefByUser.has(account.id));
      for (const account of audienceUsers) {
        try { if (await deliver(account.id, 'announcement', announcement.title, announcement.body, announcement.target, `announcement:${announcement.id}`, prefByUser.get(account.id))) announcementsSent += 1; } catch (error) { console.error('Announcement dispatch error', error); }
      }
      await db.from('admin_announcements').update({ status: 'published', published_at: now.toISOString() }).eq('id', announcement.id);
    }
  }
  return json(200, { remindersSent, announcementsSent, pushSent, pushFailed, pushConfigured: pushReady });
});
