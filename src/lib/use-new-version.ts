import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { buildIdFrom } from '@/lib/app-update';

/** Look for a new version this often while the app is open, and whenever it comes back to the front. */
const CHECK_EVERY_MS = 5 * 60 * 1000;

/**
 * True once a newer version of the web app is live. Nothing reloads on its own:
 * the student keeps working and reloads when it suits them, so a half-written
 * answer is never lost.
 */
export function useNewVersion(): boolean {
  const [ready, setReady] = useState(false);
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
        if (alive && live && live !== mine) setReady(true);
      } catch {
        // Offline: try again next time.
      }
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  return ready;
}
