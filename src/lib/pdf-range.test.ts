import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_PDF_PAGES, checkRange, defaultRange } from './pdf-range.ts';

test('the limit is 20 pages', () => {
  assert.equal(MAX_PDF_PAGES, 20);
});

test('a short file is read whole, a long one starts with the first 20 pages', () => {
  assert.deepEqual(defaultRange(7), { from: 1, to: 7 });
  assert.deepEqual(defaultRange(20), { from: 1, to: 20 });
  assert.deepEqual(defaultRange(312), { from: 1, to: 20 });
});

test('a range of up to 20 pages inside the file is accepted', () => {
  assert.deepEqual(checkRange('35', '54', 300), { ok: true, range: { from: 35, to: 54 } });
  assert.deepEqual(checkRange('10', '10', 300), { ok: true, range: { from: 10, to: 10 } });
});

test('more than 20 pages is refused', () => {
  assert.deepEqual(checkRange('1', '21', 300), { ok: false, reason: 'too-many' });
});

test('pages outside the file, backwards or not numbers are refused', () => {
  assert.equal(checkRange('0', '5', 300).ok, false);
  assert.equal(checkRange('290', '305', 300).ok, false);
  assert.equal(checkRange('9', '3', 300).ok, false);
  assert.equal(checkRange('', '3', 300).ok, false);
  assert.equal(checkRange('a', '3', 300).ok, false);
  assert.equal(checkRange('2.5', '3', 300).ok, false);
});

test('Arabic digits work', () => {
  assert.deepEqual(checkRange('٣٥', '٥٤', 300), { ok: true, range: { from: 35, to: 54 } });
});
