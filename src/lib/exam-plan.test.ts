import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeExamPlan, planOrder, type PlanPage } from './exam-plan.ts';

const page = (id: number, extra: Partial<PlanPage> = {}): PlanPage => ({
  id,
  important: 0,
  last_reviewed: null,
  studied_on: '2026-11-20',
  lapses: 0,
  stage: 2,
  position: id,
  ...extra,
});
const TODAY = '2026-12-01';

test('every part is planned once before the exam, spread over the days', () => {
  const pages = Array.from({ length: 10 }, (_, i) => page(i + 1));
  const plan = makeExamPlan(pages, TODAY, '2026-12-06')!; // 5 days left, nothing important
  assert.equal(plan.daysLeft, 5);
  const ids = plan.days.flatMap((d) => d.pageIds);
  assert.deepEqual([...ids].sort((a, b) => a - b), pages.map((p) => p.id));
  assert.equal(plan.days[0].date, TODAY);
  assert.equal(plan.days[0].pageIds.length, 2);
  assert.ok(plan.days.every((d) => d.date < '2026-12-06'));
});

test('important parts come first, and the day before the exam goes over them again', () => {
  const pages = [page(1), page(2), page(3, { important: 1 }), page(4), page(5, { important: 1 }), page(6)];
  const plan = makeExamPlan(pages, TODAY, '2026-12-05')!; // 4 days: 3 study days + final pass
  assert.deepEqual(plan.days[0].pageIds, [3, 5]);
  const last = plan.days[plan.days.length - 1];
  assert.equal(last.finalPass, true);
  assert.equal(last.date, '2026-12-04');
  assert.deepEqual(last.pageIds, [3, 5]);
});

test('weak and unseen parts come before well-known ones', () => {
  const pages = [page(1, { lapses: 0 }), page(2, { lapses: 3 }), page(3, { studied_on: null })];
  assert.deepEqual(planOrder(pages, TODAY).map((p) => p.id), [3, 2, 1]);
});

test('what was reviewed today stays in today and counts as done', () => {
  const pages = [page(1), page(2), page(3, { last_reviewed: TODAY }), page(4)];
  const plan = makeExamPlan(pages, TODAY, '2026-12-05')!;
  assert.equal(plan.days[0].pageIds[0], 3);
  assert.equal(plan.doneToday, 1);
});

test('exam today or tomorrow: everything today', () => {
  const pages = [page(1), page(2, { important: 1 }), page(3)];
  for (const exam of ['2026-12-01', '2026-12-02']) {
    const plan = makeExamPlan(pages, TODAY, exam)!;
    assert.equal(plan.days.length, 1);
    assert.equal(plan.days[0].pageIds.length, 3);
  }
});

test('no exam date or no parts: no plan', () => {
  assert.equal(makeExamPlan([page(1)], TODAY, ''), null);
  assert.equal(makeExamPlan([], TODAY, '2026-12-05'), null);
});
