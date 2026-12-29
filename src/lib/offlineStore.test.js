import test from 'node:test';
import assert from 'node:assert/strict';
import { canShowOfflineItem, shouldKeepRemoteLearningProgress } from './offlineStore.js';

test('private offline content is visible only to its account owner', () => {
  const privateItem = { userId: 'member-a', private: true };
  assert.equal(canShowOfflineItem(privateItem, 'member-a'), true);
  assert.equal(canShowOfflineItem(privateItem, 'member-b'), false);
  assert.equal(canShowOfflineItem(privateItem, null), false);
  assert.equal(canShowOfflineItem({ category: 'bible' }, null), true);
});

test('learning sync keeps newer remote progress and accepts newer local progress', () => {
  const remote = { completed: false, updated_at: '2026-12-24T10:00:00.000Z' };
  const oldLocal = { completed: true, updated_at: '2026-12-24T09:00:00.000Z' };
  const newLocal = { completed: true, updated_at: '2026-12-24T11:00:00.000Z' };
  assert.equal(shouldKeepRemoteLearningProgress(remote, oldLocal), true);
  assert.equal(shouldKeepRemoteLearningProgress(remote, newLocal), false);
});
