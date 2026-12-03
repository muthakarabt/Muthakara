import assert from 'node:assert/strict';
import { test } from 'node:test';

import { textKey, voiceChunks } from './voice-chunks.ts';

const words = (t: string) => t.replace(/\s+/g, ' ').trim();

test('a short passage is one piece', () => {
  assert.deepEqual(voiceChunks('  بسم الله الرحمن الرحيم  '), ['بسم الله الرحمن الرحيم']);
});

test('a long passage starts with a short piece cut at a sentence end, and keeps every word', () => {
  const text = 'واعلم أن هذه الشبه الثلاث هي أكبر ما عندهم. '.repeat(30);
  const parts = voiceChunks(text);
  assert.ok(parts[0].length <= 140 && parts[0].endsWith('.'));
  assert.ok(parts.slice(1).every((p) => p.length <= 600));
  assert.equal(parts.join(' '), words(text));
});

test('text with no stops is cut between words', () => {
  const text = 'كلمة '.repeat(100);
  const parts = voiceChunks(text, 50, 100);
  assert.ok(parts.every((p) => !p.startsWith(' ') && p.split(' ').every((w) => w === 'كلمة')));
  assert.equal(parts.join(' '), words(text));
});

test('keys are stable and differ between texts', () => {
  assert.equal(textKey('أ'), textKey('أ'));
  assert.notEqual(textKey('أ'), textKey('ب'));
});
