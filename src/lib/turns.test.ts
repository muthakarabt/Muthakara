import assert from 'node:assert/strict';
import { test } from 'node:test';

import { takeTurns } from './turns.ts';

const rows = [
  { subject_id: 1, n: 'a1' },
  { subject_id: 1, n: 'a2' },
  { subject_id: 1, n: 'a3' },
  { subject_id: 2, n: 'b1' },
  { subject_id: 2, n: 'b2' },
];

test('subjects take turns instead of one finishing first', () => {
  const day0 = takeTurns(rows, 4, '2000-01-01').map((r) => r.n);
  assert.deepEqual(day0, ['a1', 'b1', 'a2', 'b2']);
});

test('the subject that starts changes the next day', () => {
  const day1 = takeTurns(rows, 3, '2000-01-02').map((r) => r.n);
  assert.deepEqual(day1, ['b1', 'a1', 'b2']);
});

test('keeps going with what is left of the longer subject', () => {
  assert.deepEqual(takeTurns(rows, 10, '2000-01-01').map((r) => r.n), ['a1', 'b1', 'a2', 'b2', 'a3']);
  assert.deepEqual(takeTurns([], 5, '2000-01-01'), []);
});
