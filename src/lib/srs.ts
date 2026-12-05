/**
 * Spaced-repetition scheduling.
 *
 * A page is studied once, then reviewed after growing gaps (in days).
 * `stage` is the index into INTERVALS of the gap the page is currently waiting out.
 */
export const INTERVALS = [2, 3, 7, 14, 30, 60] as const;

/** A forgotten page comes back sooner than a fresh one: the next day, then climbs the ladder again. */
export const AGAIN_GAP = 1;

export const LAST_STAGE = INTERVALS.length - 1;

/**
 * Most reviews in a day, from the minutes the student chose (about 30 seconds each, at least 10).
 * After days away the overdue parts are not all dumped on one day: the rest wait for the next days.
 */
export function reviewsPerDay(dailyMinutes: number): number {
  return Math.max(10, Math.round((Number(dailyMinutes) || 15) * 2));
}

/** Minutes of daily study one new part costs over its life (study plus its first reviews). */
export const MINUTES_PER_NEW_PART = 3;

/**
 * How many new parts to study in a day, from the minutes the student chose (15 minutes → 5 parts).
 * Studying more than this only piles up reviews two days later.
 */
export function newPartsPerDay(dailyMinutes: number): number {
  return Math.max(1, Math.round((Number(dailyMinutes) || 15) / MINUTES_PER_NEW_PART));
}

export type Grade = 'good' | 'hard' | 'again';

export type Schedule = { stage: number; due: string };

/** Local calendar date as YYYY-MM-DD. */
export function todayStr(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  // Noon avoids DST edges shifting the date.
  const dt = new Date(y, m - 1, d, 12);
  dt.setDate(dt.getDate() + days);
  return todayStr(dt);
}

export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.round((b - a) / 86_400_000);
}

/** Schedule for a page that was just studied for the first time. */
export function afterStudy(today: string, exam?: string | null): Schedule {
  return { stage: 0, due: capForExam(addDays(today, INTERVALS[0]), today, exam) };
}

/** Parts the teacher stressed never wait longer than this between reviews. */
export const IMPORTANT_MAX_GAP = 7;

/**
 * Schedule for a page after a review with the given self-grade.
 * `exam` (YYYY-MM-DD) is the subject's exam day, if one is coming: gaps then shrink
 * as it gets closer (see examGap). `reviewsToday` counts this review too.
 */
export function afterReview(
  stage: number,
  grade: Grade,
  today: string,
  important = false,
  exam?: string | null,
  reviewsToday = 1,
): Schedule {
  const s = plainReview(stage, grade, today);
  let due = s.due;
  if (important) {
    const cap = addDays(today, IMPORTANT_MAX_GAP);
    if (cap < due) due = cap;
  }
  due = capForExam(due, today, exam, reviewsToday);
  return { stage: s.stage, due };
}

// ---------- exams ----------

/**
 * Share of the days left used as the gap between reviews. Cepeda et al. (2008)
 * found the best gap is about 10–20% of how long you need to remember; with an
 * exam that is the days left, so the gap shrinks as the exam gets closer:
 * a week out ≈ every day, two weeks ≈ every 2–3 days, three days ≈ twice a day.
 */
export const EXAM_GAP_RATIO = 0.15;

/**
 * Longest gap in days before the next review, given the days left until the exam.
 * 0 means "again later today". null means no cap (no exam, or it is today or past).
 */
export function examGap(daysLeft: number): number | null {
  if (!Number.isFinite(daysLeft) || daysLeft <= 0) return null;
  const gap = Math.round(daysLeft * EXAM_GAP_RATIO);
  // Always one last look the day before the exam.
  return Math.min(gap, daysLeft - 1);
}

/**
 * Caps a due date for an upcoming exam; never moves a review later.
 * A gap of 0 allows a second pass today; after that (`reviewsToday` ≥ 2) it moves to tomorrow.
 */
export function capForExam(due: string, today: string, exam: string | null | undefined, reviewsToday = 1): string {
  if (!exam) return due;
  const gap = examGap(daysBetween(today, exam));
  if (gap === null) return due;
  const cap = addDays(today, gap === 0 && reviewsToday >= 2 ? 1 : gap);
  return cap < due ? cap : due;
}

/** Days until the exam (0 = today), or null when there is none or it has passed. */
export function daysToExam(exam: string | null | undefined, today: string): number | null {
  if (!exam) return null;
  const d = daysBetween(today, exam);
  return d >= 0 ? d : null;
}

function plainReview(stage: number, grade: Grade, today: string): Schedule {
  const current = Math.min(Math.max(stage, 0), LAST_STAGE);
  if (grade === 'again') {
    return { stage: 0, due: addDays(today, AGAIN_GAP) };
  }
  if (grade === 'hard') {
    return { stage: current, due: addDays(today, Math.max(1, Math.round(INTERVALS[current] / 2))) };
  }
  const next = Math.min(current + 1, LAST_STAGE);
  return { stage: next, due: addDays(today, INTERVALS[next]) };
}

/**
 * A part missed in the hint ladder comes back in the review sooner: by tomorrow at the latest.
 * Its stage stays, so one slip in a game does not undo the review history.
 * A part never studied has no review yet and stays that way (null).
 */
export function dueAfterGameMiss(due: string | null, today: string): string | null {
  if (!due) return null;
  const tomorrow = addDays(today, 1);
  return due < tomorrow ? due : tomorrow;
}
