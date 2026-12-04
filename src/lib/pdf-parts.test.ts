import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addSaved, nextPart, partsKey, pdfParts, readSaved } from './pdf-parts.ts';

test('a 100-page file is five parts of 20', () => {
  const parts = pdfParts(100, []);
  assert.equal(parts.length, 5);
  assert.deepEqual([parts[1].from, parts[1].to], [21, 40]);
  assert.deepEqual([parts[4].from, parts[4].to], [81, 100]);
});

test('the last part is shorter', () => {
  const parts = pdfParts(45, []);
  assert.deepEqual(parts.map((p) => [p.from, p.to]), [[1, 20], [21, 40], [41, 45]]);
});

test('a part is done only when all of its pages were saved', () => {
  const parts = pdfParts(60, [{ from: 1, to: 20 }, { from: 21, to: 30 }]);
  assert.deepEqual(parts.map((p) => p.done), [true, false, false]);
  assert.deepEqual(nextPart(parts), { from: 21, to: 40, done: false });
});

test('ranges typed by hand still count', () => {
  const parts = pdfParts(40, [{ from: 1, to: 15 }, { from: 10, to: 29 }, { from: 30, to: 40 }]);
  assert.deepEqual(parts.map((p) => p.done), [true, true]);
  assert.equal(nextPart(parts), null);
});

test('stored text is read safely', () => {
  assert.deepEqual(readSaved(null), []);
  assert.deepEqual(readSaved('oops'), []);
  assert.deepEqual(readSaved('[{"from":1,"to":20},{"from":"x"}]'), [{ from: 1, to: 20 }]);
  assert.deepEqual(addSaved([{ from: 1, to: 20 }], { from: 1, to: 20 }), [{ from: 1, to: 20 }]);
  assert.equal(partsKey(3, ' Book.PDF ', 120), 'pdfParts:3:120:book.pdf');
});
