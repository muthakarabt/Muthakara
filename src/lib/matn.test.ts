import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matnBatches, readMatnReply } from './matn.ts';

test('each passage of the author comes back in order, with the commentary on it', () => {
  const out = readMatnReply({
    passages: [
      { text: ' وأطعت الله ونحرت له، هل هذا عبادة؟ ', sharh: ' الذبح عبادة. ' },
      { text: '', sharh: 'شرح بلا متن يُترك' },
      { text: 'فلابد أن يقر ويقول: نعم.' },
    ],
  });
  assert.deepEqual(out, [
    { text: 'وأطعت الله ونحرت له، هل هذا عبادة؟', sharh: 'الذبح عبادة.' },
    { text: 'فلابد أن يقر ويقول: نعم.', sharh: '' },
  ]);
});

test('a broken reply gives no passages instead of failing', () => {
  assert.deepEqual(readMatnReply(null), []);
  assert.deepEqual(readMatnReply({ passages: 'x' }), []);
  assert.deepEqual(readMatnReply({ passages: [{ text: 3 }] }), []);
});

test('pages are sent a few at a time, in order', () => {
  assert.deepEqual(matnBatches(10, 16, 3), [
    [10, 11, 12],
    [13, 14, 15],
    [16],
  ]);
  assert.deepEqual(matnBatches(1, 1, 3), [[1]]);
});
