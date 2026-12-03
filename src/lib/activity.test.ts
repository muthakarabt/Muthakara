import assert from 'node:assert/strict';
import { test } from 'node:test';

import { IDLE_AFTER_MS, holdActive, isIdle, markActive } from './activity.ts';

test('idle after a minute with no activity, not before', () => {
  markActive();
  const now = Date.now();
  assert.equal(isIdle(now + IDLE_AFTER_MS - 1000), false);
  assert.equal(isIdle(now + IDLE_AFTER_MS + 1000), true);
});

test('listening to a passage read aloud keeps the clock going', () => {
  const release = holdActive();
  assert.equal(isIdle(Date.now() + 5 * IDLE_AFTER_MS), false);
  release();
  release(); // a second release changes nothing
  assert.equal(isIdle(Date.now() + 2 * IDLE_AFTER_MS), true);
});
