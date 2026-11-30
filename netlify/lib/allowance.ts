/**
 * Who may use the site's AI, and how much. Shared by both AI functions (ai.mts and claude.mts).
 *
 * - Every account gets 5 free AI uses for life, kept in Supabase (supabase/schema.sql:
 *   ai_uses_left / ai_spend_use). The functions check and spend them with the person's
 *   own sign-in token, so no secret Supabase key is needed here.
 * - Daily ceilings protect the Anthropic credit even if something goes wrong. They apply
 *   to both functions together and have safe defaults, so they work without any setup:
 *     AI_TOTAL_DAILY  AI requests for the whole site per day, default 1000
 *     AI_USER_DAILY   per account per day, default 50
 *     AI_IP_DAILY     per internet address per day, default 300
 */
import { getStore } from '@netlify/blobs';

import { SUPABASE_KEY, SUPABASE_URL } from '../../src/lib/supabase-config.ts';

const num = (name: string, fallback: number) => Number(process.env[name]) || fallback;

export type Gate =
  | { ok: true; userId: string; token: string }
  | { ok: false; status: number; error: 'sign_in' | 'free_used' | 'limit' };

async function rpc(name: string, token: string): Promise<number | null> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) return null;
    const n = await res.json();
    return typeof n === 'number' ? n : null;
  } catch {
    return null;
  }
}

/** The account id inside a token that Supabase has just accepted. */
function subject(token: string): string {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return String(payload.sub ?? '').replace(/[^\w-]/g, '');
  } catch {
    return '';
  }
}

/** Adds one use to each counter, or returns false if any is already full. */
async function take(keys: [string, number][]): Promise<boolean> {
  const store = getStore('ai-usage');
  const counts = await Promise.all(keys.map(([k]) => store.get(k).then((v) => Number(v) || 0)));
  if (counts.some((n, i) => keys[i][1] > 0 && n >= keys[i][1])) return false;
  // Not atomic: a few requests at the same instant may slip past a limit, which is fine here.
  await Promise.all(keys.map(([k], i) => store.set(k, String(counts[i] + 1))));
  return true;
}

/**
 * Lets a request through when the person is signed in, has free uses left (unless
 * `spendsFree` is false, for small checks that don't spend them) and no daily ceiling is full.
 * `kind` names the usage counter shown on the owner's usage page.
 */
export async function admit(req: Request, kind: string, spendsFree = true): Promise<Gate> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return { ok: false, status: 401, error: 'sign_in' };
  const left = await rpc('ai_uses_left', token);
  if (left === null) return { ok: false, status: 401, error: 'sign_in' };
  if (spendsFree && left <= 0) return { ok: false, status: 402, error: 'free_used' };
  const userId = subject(token);
  const day = new Date().toISOString().slice(0, 10);
  const ip = (req.headers.get('x-nf-client-connection-ip') ?? 'unknown').replace(/[^\w.:-]/g, '');
  const allowed = await take([
    [`${day}/total`, num('AI_TOTAL_DAILY', 1000)],
    [`${day}/${kind}`, 0],
    [`${day}/ip/${ip}`, num('AI_IP_DAILY', 300)],
    [`${day}/user/${userId}`, num('AI_USER_DAILY', 50)],
  ]);
  if (!allowed) return { ok: false, status: 429, error: 'limit' };
  await noteAccount(day, ip, userId);
  return { ok: true, userId, token };
}

/**
 * Remembers which accounts use the AI from which internet address, and when each
 * account was first seen, for the owner's page (signs of fake accounts).
 */
async function noteAccount(day: string, ip: string, userId: string): Promise<void> {
  const store = getStore('ai-usage');
  const firstSeen = `account/${userId}`;
  await Promise.all([
    store.set(`${day}/ipuser/${ip}/${userId}`, '1'),
    store.get(firstSeen).then((v) => (v ? undefined : store.set(firstSeen, day))),
  ]);
}

/** Today's ceilings, for the owner's page. */
export const limits = () => ({
  total: num('AI_TOTAL_DAILY', 1000),
  user: num('AI_USER_DAILY', 50),
  ip: num('AI_IP_DAILY', 300),
  accountsPerIp: num('ALERT_ACCOUNTS_PER_IP', 3),
});

/** Spends one free use after the AI answered (failed requests cost the person nothing). */
export function spendFreeUse(token: string): Promise<number | null> {
  return rpc('ai_spend_use', token);
}
