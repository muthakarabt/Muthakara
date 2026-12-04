import assert from 'node:assert/strict';
import { test } from 'node:test';

import { examWithin, mayUseAi } from './allowance.ts';

test('free uses let people in until they run out', () => {
  assert.equal(mayUseAi({ subscribed: false, left: 5 }, true, false), true);
  assert.equal(mayUseAi({ subscribed: false, left: 1 }, true, false), true);
  assert.equal(mayUseAi({ subscribed: false, left: 0 }, true, false), false);
});

test('subscribers always get in', () => {
  assert.equal(mayUseAi({ subscribed: true, left: 0 }, true, false), true);
});

test('checks that do not spend a use need no subscription', () => {
  assert.equal(mayUseAi({ subscribed: false, left: 0 }, false, false), true);
});

test('the owner while testing is never stopped', () => {
  assert.equal(mayUseAi({ subscribed: false, left: 0 }, true, true), true);
});

test('the exam week counts from today to 7 days ahead', () => {
  const today = '2026-12-04';
  assert.equal(examWithin(['2026-12-04'], today), true);
  assert.equal(examWithin(['2026-12-11'], today), true);
  assert.equal(examWithin(['2026-12-12'], today), false);
  assert.equal(examWithin(['2026-12-03'], today), false);
  assert.equal(examWithin(['', null, 'soon', '2027-01-01'], today), false);
  assert.equal(examWithin([], today), false);
});
