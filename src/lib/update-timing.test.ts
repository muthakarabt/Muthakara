import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GRACE_MS, QUIET_MS, nextUpdateStep } from './update-timing.ts';

test('a quiet student is refreshed straight away', () => {
  assert.equal(nextUpdateStep({ sinceNoticed: 1000, quietFor: QUIET_MS, typing: false }), 'reload');
});

test('while the student is working, the notice only shows during the grace time', () => {
  assert.equal(nextUpdateStep({ sinceNoticed: 5_000, quietFor: 2_000, typing: false }), 'banner');
  assert.equal(nextUpdateStep({ sinceNoticed: GRACE_MS - 1, quietFor: 0, typing: false }), 'banner');
});

test('after the grace time, the app holds with a waiting message until the student is quiet', () => {
  assert.equal(nextUpdateStep({ sinceNoticed: GRACE_MS, quietFor: 0, typing: false }), 'holding');
});

test('a student who is typing is never refreshed, even after the grace time', () => {
  assert.equal(nextUpdateStep({ sinceNoticed: GRACE_MS * 3, quietFor: QUIET_MS * 3, typing: true }), 'holding');
});
