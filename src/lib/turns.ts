/** Study order across subjects. No path aliases here: the tests load this file straight into Node. */
import { daysBetween } from './srs.ts';

/** Round-robin over subjects (rows come grouped by subject, in order); the first subject rotates daily. */
export function takeTurns<T extends { subject_id: number }>(rows: T[], limit: number, today: string): T[] {
  const groups: T[][] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last[0].subject_id === row.subject_id) last.push(row);
    else groups.push([row]);
  }
  if (!groups.length) return [];
  const day = Math.max(0, daysBetween('2000-01-01', today));
  const start = day % groups.length;
  const order = [...groups.slice(start), ...groups.slice(0, start)];
  const out: T[] = [];
  for (let i = 0; out.length < limit; i++) {
    let any = false;
    for (const g of order) {
      if (i < g.length) {
        any = true;
        out.push(g[i]);
        if (out.length >= limit) break;
      }
    }
    if (!any) break;
  }
  return out;
}
