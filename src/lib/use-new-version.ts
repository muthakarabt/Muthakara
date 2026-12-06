import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { quietFor } from '@/lib/activity';
import { buildIdFrom } from '@/lib/app-update';
import { nextUpdateStep, type UpdateStep } from '@/lib/update-timing';

/** Look for a new version this often while the app is open, and whenever it comes back to the front. */
const CHECK_EVERY_MS = 5 * 60 * 1000;
/** How often to decide whether the student has gone quiet enough to refresh. */
const TICK_MS = 2_000;

/** Whether a text box has the cursor: a half-written answer must never be lost to a refresh. */
function typingNow(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

/**
 * Watches for a newer version of the web app and decides what to show:
 * - 'banner': a small notice; the student keeps working;
 * - 'holding': after the grace time, a "updating, please wait" screen;
 * - it refreshes by itself as soon as the student is quiet and not typing.
 */
export function useNewVersion(): UpdateStep | null {
  const [step, setStep] = useState<UpdateStep | null>(null);
  const noticed = useRef<number | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const scripts = [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src') ?? '').join(' ');
    const mine = buildIdFrom(scripts);
    if (!mine) return; // dev server: no build to compare
    let alive = true;

    const check = async () => {
      try {
        const res = await fetch('/', { cache: 'no-store' });
        if (!res.ok) return;
        const live = buildIdFrom(await res.text());
        if (alive && live && live !== mine && noticed.current === null) noticed.current = Date.now();
      } catch {
        // Offline: try again next time.
      }
    };

    const tick = setInterval(() => {
      if (!alive || noticed.current === null) return;
      const next = nextUpdateStep({
        sinceNoticed: Date.now() - noticed.current,
        quietFor: quietFor(),
        typing: typingNow(),
      });
      if (next === 'reload') {
        window.location.reload();
        return;
      }
      setStep(next);
    }, TICK_MS);

    const timer = setInterval(check, CHECK_EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    check();
    return () => {
      alive = false;
      clearInterval(timer);
      clearInterval(tick);
      sub.remove();
    };
  }, []);

  return step;
}
