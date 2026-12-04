import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hours, voiceAlertDue } from './voice-alert.ts';

test('fires on the recording that crosses 3.5 hours, once', () => {
  assert.equal(voiceAlertDue(12_550, 12_600, 12_600), true);
  assert.equal(voiceAlertDue(12_550, 12_610, 12_600), true);
  assert.equal(voiceAlertDue(12_600, 12_650, 12_600), false);
  assert.equal(voiceAlertDue(100, 160, 12_600), false);
});

test('hours read as h:mm', () => {
  assert.equal(hours(12_600), '3:30');
  assert.equal(hours(18_000), '5:00');
  assert.equal(hours(59), '0:00');
});
