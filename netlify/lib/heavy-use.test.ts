import assert from 'node:assert/strict';
import { test } from 'node:test';

import { alertText, dueAlerts } from './heavy-use.ts';

const limits = { day: 30, noExam: 25 };

test('nothing below the thresholds', () => {
  assert.deepEqual(dueAlerts(24, false, limits, []), []);
  assert.deepEqual(dueAlerts(29, true, limits, []), []);
});

test('25 without an exam is flagged; with an exam it is not', () => {
  assert.deepEqual(dueAlerts(25, false, limits, []), ['heavy_ai_no_exam']);
  assert.deepEqual(dueAlerts(25, true, limits, []), []);
});

test('30 is flagged for everyone', () => {
  assert.deepEqual(dueAlerts(30, true, limits, []), ['heavy_ai']);
  assert.deepEqual(dueAlerts(30, false, limits, ['heavy_ai_no_exam']), ['heavy_ai']);
});

test('each alert goes out once a day', () => {
  assert.deepEqual(dueAlerts(31, false, limits, ['heavy_ai', 'heavy_ai_no_exam']), []);
});

test('the alert names only the id and counts', () => {
  const text = alertText('heavy_ai', 'abc-123', 30, 210);
  assert.match(text, /abc-123/);
  assert.match(text, /30/);
  assert.match(text, /210/);
  assert.doesNotMatch(text, /@/);
});
