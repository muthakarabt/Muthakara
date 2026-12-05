/**
 * Before a student's first material is saved on a device without an account, we suggest signing
 * in once, so the material is kept in the account. It never blocks: "continue" always saves.
 *
 * No path aliases here: the tests load this file straight into Node.
 */
export const SAVE_NUDGE_KEY = "save-nudge-shown";

export function shouldNudge(opts: {
  available: boolean;
  loading: boolean;
  signedIn: boolean;
  shownBefore: boolean;
}): boolean {
  if (!opts.available || opts.loading || opts.signedIn) return false;
  return !opts.shownBefore;
}
