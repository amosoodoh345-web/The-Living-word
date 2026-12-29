import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPersonalLibrary, mergePersonalLibraries, normalizePersonalLibrary, readPersonalLibrary, savePersonalLibrary } from './personalLibrary.js';

test('normalizes missing or malformed personal-library fields safely', () => {
  assert.deepEqual(normalizePersonalLibrary({ journal: 'invalid', growthActivity: [] }), {
    favourites: [], history: [], journal: [], seminarProgress: {}, testimonyDrafts: [], reminders: [], growthActivity: {}, prayerFocus: null
  });
});

test('merges device data into account data without duplicating identified entries', () => {
  const merged = mergePersonalLibraries(
    { favourites: [{ id: 'verse-1' }], seminarProgress: { one: true }, growthActivity: { monday: { prayer: true } } },
    { favourites: [{ id: 'verse-1' }, { id: 'verse-2' }], seminarProgress: { two: true }, growthActivity: { monday: { reading: true }, tuesday: { prayer: true } } }
  );
  assert.deepEqual(merged.favourites, [{ id: 'verse-1' }, { id: 'verse-2' }]);
  assert.deepEqual(merged.seminarProgress, { one: true, two: true });
  assert.deepEqual(merged.growthActivity, { monday: { reading: true, prayer: true }, tuesday: { prayer: true } });
});

test('reads the existing device-local data without changing it', () => {
  const values = { fav: [{ id: 'saved' }], journal: [{ id: 'note' }] };
  const library = readPersonalLibrary((key, fallback) => values[key] ?? fallback, {
    favorites: 'fav', history: 'history', journal: 'journal', seminarProgress: 'seminar',
    testimonyDrafts: 'drafts', reminders: 'reminders', growthActivity: 'growth', prayer: 'prayer'
  }, [{ id: 'default' }]);
  assert.deepEqual(library.favourites, [{ id: 'saved' }]);
  assert.deepEqual(library.journal, [{ id: 'note' }]);
  assert.deepEqual(library.reminders, [{ id: 'default' }]);
});

test('loads and saves only the requested account-owned library row', async () => {
  const operations = [];
  const client = { from(table) {
    assert.equal(table, 'user_personal_libraries');
    return {
      select(columns) { operations.push(['select', columns]); return this; },
      eq(column, value) { operations.push(['eq', column, value]); return this; },
      maybeSingle: async () => ({ data: { library: { journal: [{ id: 'private-note' }] } }, error: null }),
      upsert: async (row, options) => { operations.push(['upsert', row, options]); return { error: null }; }
    };
  } };

  const loaded = await loadPersonalLibrary(client, 'account-a');
  await savePersonalLibrary(client, 'account-a', loaded);
  assert.deepEqual(loaded.journal, [{ id: 'private-note' }]);
  assert.deepEqual(operations[1], ['eq', 'user_id', 'account-a']);
  assert.equal(operations[2][1].user_id, 'account-a');
  assert.equal(operations[2][2].onConflict, 'user_id');
});
