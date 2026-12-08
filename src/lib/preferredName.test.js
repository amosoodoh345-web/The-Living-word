import test from 'node:test';
import assert from 'node:assert/strict';
import { getPreferredName, homeGreeting, savePreferredName } from './preferredName.js';

test('greeting uses only the explicitly chosen preferred name', () => {
  assert.equal(homeGreeting(null), 'Welcome to LIFEOS');
  assert.equal(homeGreeting({ email: 'person@example.test', user_metadata: { full_name: 'Other Name' } }), 'Welcome to LIFEOS');
  assert.equal(homeGreeting({ user_metadata: { preferred_display_name: '  Amos  ' } }), 'Welcome back, Amos.');
  assert.equal(getPreferredName({ user_metadata: { preferred_display_name: 42 } }), '');
});

test('saves and clears a preferred name using account metadata', async () => {
  const requests = [];
  const client = { auth: { updateUser: async (request) => {
    requests.push(request);
    return { data: { user: { id: 'user-1', user_metadata: request.data } }, error: null };
  } } };
  const user = await savePreferredName(client, 'user-1', '  Amos  ');
  assert.equal(getPreferredName(user), 'Amos');
  await savePreferredName(client, 'user-1', '  ');
  assert.deepEqual(requests, [
    { data: { preferred_display_name: 'Amos' } },
    { data: { preferred_display_name: '' } }
  ]);
});

test('does not report success for missing accounts, failures or unconfirmed updates', async () => {
  await assert.rejects(savePreferredName(null, null, 'Amos'), /sign in/i);
  await assert.rejects(savePreferredName({}, 'user-1', 'x'.repeat(61)), /60 characters/i);
  const failing = { auth: { updateUser: async () => ({ error: new Error('Network failed') }) } };
  await assert.rejects(savePreferredName(failing, 'user-1', 'Amos'), /network failed/i);
  const wrongUser = { auth: { updateUser: async () => ({ data: { user: { id: 'user-2', user_metadata: { preferred_display_name: 'Amos' } } } }) } };
  await assert.rejects(savePreferredName(wrongUser, 'user-1', 'Amos'), /could not be confirmed/i);
  const unchanged = { auth: { updateUser: async () => ({ data: { user: { id: 'user-1', user_metadata: {} } } }) } };
  await assert.rejects(savePreferredName(unchanged, 'user-1', 'Amos'), /could not be confirmed/i);
});
