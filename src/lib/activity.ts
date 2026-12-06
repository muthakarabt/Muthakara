/**
 * When the student last did something in the app: a touch, a key, typing, or listening to a
 * passage read aloud. The study clock stops counting after a minute with none of these, so the
 * daily goal and the streak count real study, not an app left open.
 */
let last = Date.now();
let listening = 0;

export const IDLE_AFTER_MS = 60_000;

export function markActive(): void {
  last = Date.now();
}

/** A passage is being read aloud: the student is studying even without touching the screen. Returns the release. */
export function holdActive(): () => void {
  listening++;
  markActive();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    listening = Math.max(0, listening - 1);
    markActive();
  };
}

export function isIdle(now = Date.now()): boolean {
  return listening === 0 && now - last >= IDLE_AFTER_MS;
}

/** Milliseconds since the student last did something (0 while a passage is being read aloud). */
export function quietFor(now = Date.now()): number {
  return listening > 0 ? 0 : now - last;
}
