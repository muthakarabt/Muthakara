import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matnBatches, readMatnReply } from './matn.ts';

test('the author’s passages come back in order, joined as paragraphs', () => {
  const text = readMatnReply({
    passages: [{ text: ' وأطعت الله ونحرت له، هل هذا عبادة؟ ' }, { text: '' }, { text: 'فلابد أن يقر ويقول: نعم.' }],
  });
  assert.equal(text, 'وأطعت الله ونحرت له، هل هذا عبادة؟\n\nفلابد أن يقر ويقول: نعم.');
});

test('a broken reply gives no text instead of failing', () => {
  assert.equal(readMatnReply(null), '');
  assert.equal(readMatnReply({ passages: 'x' }), '');
  assert.equal(readMatnReply({ passages: [{ text: 3 }] }), '');
});

test('pages are sent a few at a time, in order', () => {
  assert.deepEqual(matnBatches(10, 16, 3), [
    [10, 11, 12],
    [13, 14, 15],
    [16],
  ]);
  assert.deepEqual(matnBatches(1, 1, 3), [[1]]);
});
