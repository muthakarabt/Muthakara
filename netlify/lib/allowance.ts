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
 * - AI_UNLIMITED_EMAILS (optional): comma-separated sign-in emails that never run out of free
 *   uses and skip the per-account daily ceiling, e.g. the owner while testing. The site-wide
 *   ceiling still applies. Remove the variable (and redeploy) to put them back on 5 free uses.
 */
import { getStore } from '@netlify/blobs';

import { SUPABASE_KEY, SUPABASE_URL } from '../../src/lib/supabase-config.ts';

const num = (name: string, fallback: number) => Number(process.env[name]) || fallback;

export type Gate =
  | { ok: true; userId: string; token: string; unlimited: boolean }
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

/** The claims inside a token. Only trusted after Supabase has accepted the token. */
function claims(token: string): { sub?: unknown; email?: unknown } {
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return {};
  }
}

/** The account id inside a token that Supabase has just accepted. */
function subject(token: string): string {
  return String(claims(token).sub ?? '').replace(/[^\w-]/g, '');
}

/** Whether the account behind a token Supabase has just accepted is listed in AI_UNLIMITED_EMAILS. */
function isUnlimited(token: string): boolean {
  const list = (process.env.AI_UNLIMITED_EMAILS ?? '')
    .split(',')
    .map((e: string) => e.trim().toLowerCase())
    .filter(Boolean);
  const email = String(claims(token).email ?? '').trim().toLowerCase();
  return email !== '' && list.includes(email);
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
  const unlimited = isUnlimited(token);
  if (spendsFree && left <= 0 && !unlimited) return { ok: false, status: 402, error: 'free_used' };
  const userId = subject(token);
  const day = new Date().toISOString().slice(0, 10);
  const ip = (req.headers.get('x-nf-client-connection-ip') ?? 'unknown').replace(/[^\w.:-]/g, '');
  const allowed = await take([
    [`${day}/total`, num('AI_TOTAL_DAILY', 1000)],
    [`${day}/${kind}`, 0],
    [`${day}/ip/${ip}`, num('AI_IP_DAILY', 300)],
    [`${day}/user/${userId}`, unlimited ? 0 : num('AI_USER_DAILY', 50)],
  ]);
  if (!allowed) return { ok: false, status: 429, error: 'limit' };
  return { ok: true, userId, token, unlimited };
}

/**
 * The account id when the request carries a sign-in token Supabase accepts, else null.
 * For services that are not AI and don't count against its uses or ceilings (the voice).
 */
export async function signedIn(req: Request): Promise<string | null> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  if ((await rpc('ai_uses_left', token)) === null) return null;
  return subject(token) || null;
}

/**
 * Spends one free use after the AI answered (failed requests cost the person nothing).
 * Accounts in AI_UNLIMITED_EMAILS spend nothing; they get back how many they have left.
 */
export function spendFreeUse(token: string): Promise<number | null> {
  return rpc(isUnlimited(token) ? 'ai_uses_left' : 'ai_spend_use', token);
}
