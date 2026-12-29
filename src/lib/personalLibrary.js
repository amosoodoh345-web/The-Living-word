export const EMPTY_PERSONAL_LIBRARY = Object.freeze({
  favourites: [],
  history: [],
  journal: [],
  seminarProgress: {},
  testimonyDrafts: [],
  reminders: [],
  growthActivity: {},
  prayerFocus: null
});

const arrayFields = ['favourites', 'history', 'journal', 'testimonyDrafts', 'reminders'];
const objectFields = ['seminarProgress', 'growthActivity'];

export function normalizePersonalLibrary(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const result = {};
  for (const key of arrayFields) result[key] = Array.isArray(source[key]) ? source[key] : [];
  for (const key of objectFields) {
    result[key] = source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])
      ? source[key]
      : {};
  }
  result.prayerFocus = source.prayerFocus ?? null;
  return result;
}

export function mergePersonalLibraries(accountValue, deviceValue) {
  const account = normalizePersonalLibrary(accountValue);
  const device = normalizePersonalLibrary(deviceValue);
  const merged = { ...account };

  for (const key of arrayFields) {
    const entries = [...account[key], ...device[key]];
    const seen = new Set();
    merged[key] = entries.filter((entry, index) => {
      const identity = entry?.id ?? entry?.reference ?? `${key}:${JSON.stringify(entry)}:${index}`;
      if (seen.has(identity)) return false;
      seen.add(identity);
      return true;
    });
  }

  merged.seminarProgress = { ...device.seminarProgress, ...account.seminarProgress };
  merged.growthActivity = { ...device.growthActivity };
  for (const [date, activity] of Object.entries(account.growthActivity)) {
    const deviceActivity = merged.growthActivity[date];
    merged.growthActivity[date] = activity && typeof activity === 'object' && !Array.isArray(activity)
      ? { ...(deviceActivity && typeof deviceActivity === 'object' ? deviceActivity : {}), ...activity }
      : activity;
  }
  merged.prayerFocus = account.prayerFocus ?? device.prayerFocus;
  return merged;
}

export function readPersonalLibrary(read, keys, defaultReminders = []) {
  return normalizePersonalLibrary({
    favourites: read(keys.favorites, []),
    history: read(keys.history, []),
    journal: read(keys.journal, []),
    seminarProgress: read(keys.seminarProgress, {}),
    testimonyDrafts: read(keys.testimonyDrafts, []),
    reminders: read(keys.reminders, defaultReminders),
    growthActivity: read(keys.growthActivity, {}),
    prayerFocus: read(keys.prayer, null)
  });
}

export async function loadPersonalLibrary(client, userId) {
  if (!client || !userId) throw new Error('A signed-in account is required.');
  const { data, error } = await client
    .from('user_personal_libraries')
    .select('library')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return normalizePersonalLibrary(data?.library);
}

export async function savePersonalLibrary(client, userId, library) {
  if (!client || !userId) throw new Error('A signed-in account is required.');
  const { error } = await client
    .from('user_personal_libraries')
    .upsert({ user_id: userId, library: normalizePersonalLibrary(library), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}
