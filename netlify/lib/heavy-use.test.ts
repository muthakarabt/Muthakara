import assert from 'node:assert/strict';
import { test } from 'node:test';

import { alertDue, alertText } from './heavy-use.ts';

test('nothing below the threshold', () => {
  assert.equal(alertDue(29, 30, false), false);
});

test('the call that reaches 30 alerts', () => {
  assert.equal(alertDue(30, 30, false), true);
});

test('only once a day', () => {
  assert.equal(alertDue(31, 30, true), false);
});

test('the alert names only the id and counts', () => {
  const text = alertText('abc-123', 30, 210);
  assert.match(text, /abc-123/);
  assert.match(text, /30/);
  assert.match(text, /210/);
  assert.doesNotMatch(text, /@/);
});
