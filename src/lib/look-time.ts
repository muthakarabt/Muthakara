/**
 * How long the hint ladder shows the whole text before hiding it: enough to read it calmly.
 * About half a second a word, at least 15 seconds and at most 90, so a short line still moves
 * on quickly and a ten-line paragraph gets about a minute.
 */
export const LOOK_MIN_SECONDS = 15;
export const LOOK_MAX_SECONDS = 90;
/** What "more time" adds. */
export const LOOK_MORE_SECONDS = 30;

export function lookSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(LOOK_MAX_SECONDS, Math.max(LOOK_MIN_SECONDS, Math.ceil(words * 0.5)));
}
