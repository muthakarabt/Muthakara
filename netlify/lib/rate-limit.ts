/**
 * Short-term rate limits for the site's paid functions (AI, speech), per account and
 * per internet address. The daily ceilings in allowance.ts protect the monthly bill;
 * these stop bursts: a script firing requests as fast as it can, or a stuck screen
 * repeating a call.
 *
 * Each account or address keeps one small record of its recent request times (Netlify
 * Blobs store "rate"), so the number of records never grows with time.
 *
 * Settings (Netlify environment variables, all optional):
 *   RATE_AI_USER_MINUTE     AI requests that spend a free use, per account per minute (default 10)
 *   RATE_CHECK_USER_MINUTE  meaning checks and spoken answers, per account per minute (default 20)
 *   RATE_TTS_USER_MINUTE    natural voice passages, per account per minute (default 30)
 *   RATE_IP_MINUTE          all of the above together, per internet address per minute (default 60)
 */
import { getStore } from '@netlify/blobs';

export const WINDOW_MS = 60_000;

const num = (name: string, fallback: number) => Number(process.env[name]) || fallback;

export type Bucket = 'ai' | 'check' | 'tts';

export function limits(): Record<Bucket | 'ip', number> {
  return {
    ai: num('RATE_AI_USER_MINUTE', 10),
    check: num('RATE_CHECK_USER_MINUTE', 20),
    tts: num('RATE_TTS_USER_MINUTE', 30),
    ip: num('RATE_IP_MINUTE', 60),
  };
}

/**
 * The request times still inside the window, and whether one more request fits.
 * A request that does not fit is not recorded, so waiting always lets the caller back in.
 */
export function slide(times: unknown, now: number, max: number, windowMs = WINDOW_MS): { ok: boolean; times: number[] } {
  const recent = (Array.isArray(times) ? times : [])
    .filter((t): t is number => typeof t === 'number' && t > now - windowMs && t <= now)
    .slice(-max);
  if (recent.length >= max) return { ok: false, times: recent };
  return { ok: true, times: [...recent, now] };
}

/** Seconds until the oldest request leaves the window: what to tell the caller in Retry-After. */
export function retryAfter(times: number[], now: number, windowMs = WINDOW_MS): number {
  if (!times.length) return 1;
  return Math.max(1, Math.ceil((times[0] + windowMs - now) / 1000));
}

/** The caller's internet address as Netlify saw it. */
export function clientIp(req: Request): string {
  return (req.headers.get('x-nf-client-connection-ip') ?? 'unknown').replace(/[^\w.:-]/g, '').slice(0, 64) || 'unknown';
}

export type Burst = { ok: true } | { ok: false; retryAfter: number; scope: 'user' | 'ip' };

/**
 * Records one request for the account (in `bucket`) and its address, or refuses it when
 * either already made as many as allowed in the last minute.
 * Not atomic: two requests in the same instant may both pass, which is fine for this purpose.
 */
export async function burst(req: Request, userId: string, bucket: Bucket): Promise<Burst> {
  const store = getStore('rate');
  const max = limits();
  const now = Date.now();
  const keys = [
    { key: `user/${bucket}/${userId}`, max: max[bucket], scope: 'user' as const },
    { key: `ip/${clientIp(req)}`, max: max.ip, scope: 'ip' as const },
  ];
  const states = await Promise.all(
    keys.map(async (k) => slide(await store.get(k.key, { type: 'json' }).catch(() => null), now, k.max)),
  );
  const refused = states.findIndex((s) => !s.ok);
  if (refused >= 0) return { ok: false, retryAfter: retryAfter(states[refused].times, now), scope: keys[refused].scope };
  await Promise.all(keys.map((k, i) => store.setJSON(k.key, states[i].times)));
  return { ok: true };
}
