/**
 * When a newer version is live, the app refreshes by itself, but never in the middle of work:
 * - it waits until the student has been quiet for QUIET_MS and is not typing;
 * - a timed test or a session can run on for GRACE_MS after the new version is noticed;
 * - only after that grace does it show a "updating, please wait" screen, and it still
 *   refreshes as soon as the student is quiet.
 *
 * No path aliases here: the tests load this file straight into Node.
 */
export const QUIET_MS = 10_000;
export const GRACE_MS = 60_000;

export type UpdateStep = 'wait' | 'banner' | 'reload' | 'holding';

/** What to do now, given how long since the new version was noticed and how quiet the student is. */
export function nextUpdateStep(opts: { sinceNoticed: number; quietFor: number; typing: boolean }): UpdateStep {
  const quiet = opts.quietFor >= QUIET_MS && !opts.typing;
  if (quiet) return 'reload';
  if (opts.sinceNoticed < GRACE_MS) return 'banner';
  return 'holding';
}
