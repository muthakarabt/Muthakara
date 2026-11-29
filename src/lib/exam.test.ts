import assert from 'node:assert/strict';
import { test } from 'node:test';

import { afterStudy, capForExam, examGap } from './srs.ts';

test('gap is about 15% of the days left', () => {
  assert.equal(examGap(7), 1); // a week out: every day
  assert.equal(examGap(14), 2); // two weeks: every 2–3 days
  assert.equal(examGap(20), 3);
  assert.equal(examGap(60), 9);
});

test('three days or less: twice a day', () => {
  assert.equal(examGap(3), 0);
  assert.equal(examGap(2), 0);
});

test('the day before the exam is always a review day', () => {
  assert.equal(examGap(1), 0);
  assert.equal(examGap(5), 1);
});

test('no exam, exam today or past: no cap', () => {
  assert.equal(examGap(0), null);
  assert.equal(examGap(-3), null);
  assert.equal(capForExam('2026-12-20', '2026-12-01', null), '2026-12-20');
  assert.equal(capForExam('2026-12-20', '2026-12-01', '2026-11-30'), '2026-12-20');
});

test('caps the normal ladder but never pushes a review later', () => {
  // Exam in 14 days: ladder says 7 days, exam says at most 2.
  assert.equal(capForExam('2026-12-08', '2026-12-01', '2026-12-15'), '2026-12-03');
  // Ladder already sooner than the cap: keep it.
  assert.equal(capForExam('2026-12-02', '2026-12-01', '2026-12-30'), '2026-12-02');
});

test('twice a day: second pass today, then tomorrow', () => {
  assert.equal(capForExam('2026-12-03', '2026-12-01', '2026-12-04', 1), '2026-12-01');
  assert.equal(capForExam('2026-12-03', '2026-12-01', '2026-12-04', 2), '2026-12-02');
});

test('a part studied close to the exam comes back sooner', () => {
  assert.equal(afterStudy('2026-12-01', '2026-12-04').due, '2026-12-01');
  assert.equal(afterStudy('2026-12-01', null).due > '2026-12-01', true);
});
