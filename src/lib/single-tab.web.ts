/**
 * In the browser the database is a file that only one tab can open at a time:
 * a second tab used to stay blank. Now the newest tab wins: it asks the other
 * tab to step aside (that tab moves to /elsewhere.html, which closes the
 * database), waits for it to let go, then opens the app.
 */
import { useEffect, useState } from 'react';

const LOCK = 'muthakara-app';
const CHANNEL = 'muthakara-tab';
/**
 * A tab left in the background on a phone is often frozen: it never hears the
 * request and keeps the lock, so the new tab stayed blank for good. After this
 * long the new tab takes the lock anyway.
 */
const STEAL_AFTER_MS = 2500;

let claimed: Promise<void> | null = null;
/** True while this tab waits for another tab to hand the app over. */
let moving = false;

/** Whether the app is being moved here from another tab (for the message shown while waiting). */
export function tabMoving(): boolean {
  return moving;
}

function claim(): Promise<void> {
  if (claimed) return claimed;
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks || typeof BroadcastChannel === 'undefined') return (claimed = Promise.resolve());
  const channel = new BroadcastChannel(CHANNEL);
  claimed = new Promise<void>((resolve) => {
    const hold = () => {
      // Another tab opened the app: let it have the database.
      channel.onmessage = (e) => {
        if (e.data === 'take-over') window.location.replace('/elsewhere.html');
      };
      resolve();
      return new Promise<void>(() => {}); // keep the lock while this tab is open
    };
    locks.request(LOCK, { ifAvailable: true }, (lock) => {
      if (lock) return hold();
      // Someone else has it: ask them to step aside, and wait for the lock.
      moving = true;
      channel.postMessage('take-over');
      let got = false;
      const take = () => {
        if (got) return undefined;
        got = true;
        moving = false;
        return hold();
      };
      locks
        .request(LOCK, () =>
          // Give the other tab a moment to close the database file after it lets go.
          new Promise<void>((r) => setTimeout(r, 400)).then(take),
        )
        .catch(() => {}); // rejected when the lock is stolen below
      setTimeout(() => {
        if (!got) locks.request(LOCK, { steal: true }, take).catch(() => {});
      }, STEAL_AFTER_MS);
      return undefined;
    });
  });
  return claimed;
}

export function useSingleTab(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    claim().then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}
