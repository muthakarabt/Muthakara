import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addDays, afterReview, afterStudy, daysBetween, daysToExam, newPartsPerDay, reviewsPerDay, todayStr } from './srs.ts';

test('todayStr pads month and day', () => {
  assert.equal(todayStr(new Date(2026, 0, 5)), '2026-01-05');
});

test('addDays crosses month and year boundaries', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('daysBetween', () => {
  assert.equal(daysBetween('2026-11-21', '2026-11-24'), 3);
  assert.equal(daysBetween('2026-11-24', '2026-11-21'), -3);
});

test('a studied page is first reviewed two days later', () => {
  assert.deepEqual(afterStudy('2026-11-21'), { stage: 0, due: '2026-11-23' });
});

test('remembering moves up the ladder 2 → 3 → 7 → 14 → 30 → 60', () => {
  let s = afterStudy('2026-01-01');
  const gaps: number[] = [];
  let today = s.due;
  for (let i = 0; i < 6; i++) {
    const next = afterReview(s.stage, 'good', today);
    gaps.push(daysBetween(today, next.due));
    s = next;
    today = next.due;
  }
  assert.deepEqual(gaps, [3, 7, 14, 30, 60, 60]);
});

test('forgetting resets to the start and comes back the next day', () => {
  assert.deepEqual(afterReview(4, 'again', '2026-11-21'), { stage: 0, due: '2026-11-22' });
});

test('hard keeps the stage and waits half the gap (at least one day)', () => {
  assert.deepEqual(afterReview(3, 'hard', '2026-11-21'), { stage: 3, due: '2026-11-28' });
  assert.deepEqual(afterReview(0, 'hard', '2026-11-21'), { stage: 0, due: '2026-11-22' });
});

test('parts the teacher stressed come back within a week', () => {
  assert.equal(afterReview(4, 'good', '2026-01-01', true).due, '2026-01-08');
  assert.equal(afterReview(4, 'good', '2026-01-01', true).stage, 5);
  assert.equal(afterReview(0, 'good', '2026-01-01', true).due, '2026-01-04');
});

test('an exam coming up brings parts back before it', () => {
  // stage 4 would normally wait 60 days; with the exam in 10 days, about 15% of that: 2
  assert.deepEqual(afterReview(4, 'good', '2026-11-22', false, '2026-12-02'), { stage: 5, due: '2026-11-24' });
  // the exam tomorrow: once more today, then tomorrow
  assert.deepEqual(afterReview(2, 'good', '2026-11-22', false, '2026-11-23'), { stage: 3, due: '2026-11-22' });
  assert.deepEqual(afterReview(2, 'good', '2026-11-22', false, '2026-11-23', 2), { stage: 3, due: '2026-11-23' });
  // important and exam: the closer cap wins (exam in 38 days → 6, important → 7)
  assert.deepEqual(afterReview(4, 'good', '2026-11-22', true, '2026-12-30'), { stage: 5, due: '2026-11-28' });
  // a past exam changes nothing
  assert.deepEqual(afterReview(0, 'good', '2026-11-22', false, '2026-11-01'), { stage: 1, due: '2026-11-25' });
});

test('days to exam', () => {
  assert.equal(daysToExam('2026-11-25', '2026-11-22'), 3);
  assert.equal(daysToExam('2026-11-22', '2026-11-22'), 0);
  assert.equal(daysToExam('2026-11-01', '2026-11-22'), null);
  assert.equal(daysToExam('', '2026-11-22'), null);
});

test('new parts per day follow the daily minutes', () => {
  assert.equal(newPartsPerDay(15), 5);
  assert.equal(newPartsPerDay(30), 10);
  assert.equal(newPartsPerDay(5), 2);
  assert.equal(newPartsPerDay(1), 1);
});

test('reviews per day follow the daily minutes, at least 10', () => {
  assert.equal(reviewsPerDay(15), 30);
  assert.equal(reviewsPerDay(3), 10);
});

test('a miss in the hint ladder brings the review to tomorrow at the latest', async () => {
  const { dueAfterGameMiss } = await import('./srs.ts');
  assert.equal(dueAfterGameMiss('2026-12-20', '2026-12-05'), '2026-12-06');
  assert.equal(dueAfterGameMiss('2026-12-06', '2026-12-05'), '2026-12-06');
  // Already due (or overdue): left as it is.
  assert.equal(dueAfterGameMiss('2026-12-03', '2026-12-05'), '2026-12-03');
  // Never studied: no review to move.
  assert.equal(dueAfterGameMiss(null, '2026-12-05'), null);
});
