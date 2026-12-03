/**
 * Which days get a study reminder. No path aliases here: the tests load this file straight into Node.
 *
 * A day gets one only when there is something to do on it: a review falls due by then, or new
 * parts are waiting. Today gets one only while something is still left for today.
 */
import { addDays } from './srs.ts';

export function reminderDays(opts: {
  today: string;
  /** Earliest due date among the studied parts (YYYY-MM-DD), or null when none waits. */
  firstDue: string | null;
  /** New parts are waiting to be studied. */
  hasNew: boolean;
  /** Something is still left to do today (reviews or today's new parts). */
  todayOpen: boolean;
  horizon?: number;
}): string[] {
  const { today, firstDue, hasNew, todayOpen, horizon = 30 } = opts;
  const days: string[] = [];
  for (let i = 0; i < horizon; i++) {
    const day = addDays(today, i);
    if (i === 0 && !todayOpen) continue;
    if (hasNew || (firstDue !== null && firstDue <= day)) days.push(day);
  }
  return days;
}
