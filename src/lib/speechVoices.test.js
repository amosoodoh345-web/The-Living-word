import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseVoice, voicesForLanguage } from './speechVoices.js';

const voices = [
  { voiceURI: 'en-gb', lang: 'en-GB', default: false },
  { voiceURI: 'en-us', lang: 'en-US', default: true },
  { voiceURI: 'fr-fr', lang: 'fr-FR', default: true }
];

test('voice selection filters to the requested language family', () => {
  assert.deepEqual(voicesForLanguage(voices, 'en-NG'), voices.slice(0, 2));
  assert.equal(chooseVoice(voices, '', 'en-NG').voiceURI, 'en-us');
});

test('voice selection honors a saved voice and handles unavailable languages', () => {
  assert.equal(chooseVoice(voices, 'en-gb', 'en-US').voiceURI, 'en-gb');
  assert.equal(chooseVoice(voices, '', 'pcm-NG'), null);
});
