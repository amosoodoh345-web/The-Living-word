import test from 'node:test';
import assert from 'node:assert/strict';
import { accountDestination, authRedirectUrl, confirmationDestination } from './authNavigation.js';

test('only an authenticated sign-in or registration proceeds to LIFEOS', () => {
  assert.equal(accountDestination({ user: { id: 'test' } }), 'home');
  assert.equal(accountDestination(null), null);
});

test('confirmation returns signed-in users home and others to sign-in', () => {
  assert.equal(confirmationDestination({ user: { id: 'test' } }), 'home');
  assert.equal(confirmationDestination(null), 'signin');
});

test('auth callbacks use the configured public origin instead of localhost', () => {
  assert.equal(
    authRedirectUrl('confirmed', 'http://localhost:5174/#/signup', 'https://lifeos.example.com'),
    'https://lifeos.example.com/?auth=confirmed'
  );
});

test('auth callbacks fall back to the current origin in development', () => {
  assert.equal(
    authRedirectUrl('recovery', 'http://localhost:5174/?old=1#/forgot', ''),
    'http://localhost:5174/?auth=recovery'
  );
});
