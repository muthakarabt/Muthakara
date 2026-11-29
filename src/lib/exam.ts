/**
 * Review gaps when an exam date is set.
 *
 * Cepeda et al. (2008) found the best gap between reviews is about 10–20% of the
 * time you need to remember for. With an exam that time is the days left, so the
 * gap shrinks as the exam gets closer: a week out ≈ every day, two weeks out
 * ≈ every 2–3 days, three days out ≈ twice a day.
 *
 * The normal ladder (srs.ts) still decides the gap; this only caps it so nothing
 * waits past what the exam allows. Pure, so it can be unit tested.
 */
import { addDays, daysBetween } from './srs.ts';

/** Share of the days left used as the gap (middle of Cepeda's 10–20%). */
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
 * Caps a due date for an upcoming exam.
 * `reviewsToday` is how many times the page was already reviewed today (including this one):
 * a gap of 0 allows a second pass today, after that it moves to tomorrow.
 */
export function capForExam(due: string, today: string, exam: string | null | undefined, reviewsToday = 1): string {
  if (!exam) return due;
  const gap = examGap(daysBetween(today, exam));
  if (gap === null) return due;
  const days = gap === 0 && reviewsToday >= 2 ? 1 : gap;
  const cap = addDays(today, days);
  return cap < due ? cap : due;
}

/** A plain-language rhythm for the subject screen. */
export function examRhythm(daysLeft: number): 'twice_daily' | 'daily' | 'every_n' | 'none' {
  const gap = examGap(daysLeft);
  if (gap === null) return 'none';
  if (gap === 0) return 'twice_daily';
  if (gap === 1) return 'daily';
  return 'every_n';
}
