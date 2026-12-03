import assert from 'node:assert/strict';
import { test } from 'node:test';

import { explainOf, matnBatches, matnContext, readMatnReply } from './matn.ts';

test('each passage of the author comes back in order, with the commentary on it', () => {
  const out = readMatnReply({
    passages: [
      { text: ' وأطعت الله ونحرت له، هل هذا عبادة؟ ', sharh: ' الذبح عبادة. ' },
      { text: '', sharh: 'شرح بلا متن يُترك' },
      { text: 'فلابد أن يقر ويقول: نعم.' },
    ],
  });
  assert.deepEqual(out, [
    { text: 'وأطعت الله ونحرت له، هل هذا عبادة؟', sharh: 'الذبح عبادة.', refers: '' },
    { text: 'فلابد أن يقر ويقول: نعم.', sharh: '', refers: '' },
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

test('what the author points back to ("these three") comes with the passage', () => {
  const out = readMatnReply({
    passages: [{ text: 'واعلم أن هذه الشبه الثلاث هي أكبر ما عندهم', sharh: 'شرح', refers: ' الأولى: … الثانية: … الثالثة: … ' }],
  });
  assert.deepEqual(out, [{ text: 'واعلم أن هذه الشبه الثلاث هي أكبر ما عندهم', sharh: 'شرح', refers: 'الأولى: … الثانية: … الثالثة: …' }]);
});

test('the earlier text sent as context is the latest passages, cut from the start', () => {
  const ctx = matnContext(
    [
      { text: 'أ'.repeat(10), sharh: '', refers: '' },
      { text: 'ب'.repeat(10), sharh: '', refers: '' },
    ],
    15,
  );
  assert.equal(ctx.length, 15);
  assert.ok(ctx.endsWith('ب'.repeat(10)));
  assert.equal(matnContext([], 100), '');
});

test('the explanation saved under the text starts with what it points back to', () => {
  assert.equal(explainOf({ text: 'م', sharh: 'ش', refers: 'ر' }, 'يشير إلى'), 'يشير إلى: ر\n\nش');
  assert.equal(explainOf({ text: 'م', sharh: 'ش', refers: '' }, 'يشير إلى'), 'ش');
});
