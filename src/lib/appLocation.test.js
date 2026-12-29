import test from 'node:test';
import assert from 'node:assert/strict';
import { pageFromLocation } from './appLocation.js';

const routes = ['welcome', 'admin', 'signin', 'reset', 'home', 'bible', 'testimonies'];

test('direct /admin visits open the administrator route', () => {
  assert.equal(pageFromLocation({ pathname: '/admin' }, routes), 'admin');
  assert.equal(pageFromLocation({ pathname: '/admin/' }, routes), 'admin');
});

test('known hash routes open and unknown routes fall back to welcome', () => {
  assert.equal(pageFromLocation({ pathname: '/', hash: '#/bible' }, routes), 'bible');
  assert.equal(pageFromLocation({ pathname: '/', hash: '#/unknown' }, routes), 'welcome');
});

test('auth callbacks and testimony query retain their destinations', () => {
  assert.equal(pageFromLocation({ pathname: '/', search: '?auth=recovery' }, routes), 'reset');
  assert.equal(pageFromLocation({ pathname: '/', search: '?auth=confirmed' }, routes), 'signin');
  assert.equal(pageFromLocation({ pathname: '/', search: '?view=testimonies' }, routes), 'testimonies');
});
