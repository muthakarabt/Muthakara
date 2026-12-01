/**
 * The exam plan: a day-by-day schedule from today until the exam, so every part
 * of the subject is gone over before it, the important and weak ones first,
 * and the day before the exam is kept for the important points only.
 *
 * The plan is worked out again each time it is opened (so a missed day spreads
 * over the days left); what was reviewed today stays in today's list.
 */
import { addDays, daysToExam } from './srs.ts';

export type PlanPage = {
  id: number;
  important: number;
  last_reviewed: string | null;
  studied_on: string | null;
  lapses: number;
  stage: number;
  position: number;
};

export type PlanDay = {
  date: string;
  /** 0 = today. */
  index: number;
  pageIds: number[];
  /** The last day before the exam: only the important parts, a final pass. */
  finalPass: boolean;
};

export type ExamPlan = {
  daysLeft: number;
  days: PlanDay[];
  /** Of today's parts, how many were already reviewed today. */
  doneToday: number;
};

/** Order for the plan: what's already done today, then important, never studied, struggled with, least recently seen. */
export function planOrder<T extends PlanPage>(pages: T[], today: string): T[] {
  const key = (p: PlanPage) => [
    p.last_reviewed === today ? 0 : 1,
    p.important ? 0 : 1,
    p.studied_on ? 1 : 0,
    -p.lapses,
    p.last_reviewed ?? '',
    p.stage,
    p.position,
  ];
  return [...pages].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  });
}

export function makeExamPlan(pages: PlanPage[], today: string, examDate: string): ExamPlan | null {
  const daysLeft = daysToExam(examDate, today);
  if (daysLeft === null || pages.length === 0) return null;
  const ordered = planOrder(pages, today);
  const important = ordered.filter((p) => p.important).map((p) => p.id);
  // With two days or more, the day before the exam is a final pass over the important parts.
  const finalPass = daysLeft >= 2 && important.length > 0;
  const studyDays = Math.max(1, daysLeft - (finalPass ? 1 : 0));
  const perDay = Math.ceil(ordered.length / studyDays);
  const doneToday = ordered.filter((p) => p.last_reviewed === today).length;
  // Today takes everything already reviewed today, and at least its fair share.
  const todayCount = Math.min(ordered.length, Math.max(perDay, doneToday));
  const rest = ordered.slice(todayCount).map((p) => p.id);
  const laterDays = studyDays - 1;
  const laterPerDay = laterDays > 0 ? Math.ceil(rest.length / laterDays) : 0;

  const days: PlanDay[] = [{ date: today, index: 0, pageIds: ordered.slice(0, todayCount).map((p) => p.id), finalPass: false }];
  for (let i = 1; i <= laterDays; i++) {
    const ids = rest.slice((i - 1) * laterPerDay, i * laterPerDay);
    if (ids.length) days.push({ date: addDays(today, i), index: i, pageIds: ids, finalPass: false });
  }
  if (finalPass) days.push({ date: addDays(today, daysLeft - 1), index: daysLeft - 1, pageIds: important, finalPass: true });
  return { daysLeft, days, doneToday: Math.min(doneToday, todayCount) };
}
