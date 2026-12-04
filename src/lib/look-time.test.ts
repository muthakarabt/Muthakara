import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lookSeconds } from './look-time.ts';

test('short text keeps 15 seconds', () => {
  assert.equal(lookSeconds('الدين الإسلامي هو الدين الذي بعث الله به محمدا'), 15);
  assert.equal(lookSeconds(''), 15);
});

test('a ten-line paragraph (about 120 words) gets about a minute', () => {
  assert.equal(lookSeconds(Array(120).fill('كلمة').join(' ')), 60);
});

test('very long text stops at 90 seconds', () => {
  assert.equal(lookSeconds(Array(400).fill('word').join(' ')), 90);
});
