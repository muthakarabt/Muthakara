import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mayUseAi } from './allowance.ts';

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
