/**
 * Who may use the site's AI, and how much. Shared by both AI functions (ai.mts and claude.mts).
 *
 * - After them, AI needs an active subscription (supabase/schema.sql: subscriptions, ai_access),
 *   checked here before every AI call.
 * - Every account gets 5 free AI uses for life, kept in Supabase (supabase/schema.sql:
 *   ai_uses_left / ai_spend_use). The functions check and spend them with the person's
 *   own sign-in token, so no secret Supabase key is needed here.
 * - Daily ceilings protect the Anthropic credit even if something goes wrong. They apply
 *   to both functions together and have safe defaults, so they work without any setup:
 *     AI_TOTAL_DAILY  AI requests for the whole site per day, default 1000
 *     AI_USER_DAILY   per account per day, default 50
 *     AI_USER_DAILY_EXAM  per account per day in the week before one of its exams, default 80
 *                     (exam dates come from the account's synced subjects)
 *     AI_IP_DAILY     per internet address per day, default 300
 * - AI_UNLIMITED_EMAILS (optional): comma-separated sign-in emails that never run out of free
 *   uses and skip the per-account daily ceiling, e.g. the owner while testing. The site-wide
 *   ceiling still applies. Remove the variable (and redeploy) to put them back on 5 free uses.
 */
import { getStore } from '@netlify/blobs';

import { SUPABASE_KEY, SUPABASE_URL } from '../../src/lib/supabase-config.ts';
import { bearer, signedIn } from './auth.ts';
import { burst, clientIp } from './rate-limit.ts';
import { countAiUse } from './heavy-use.ts';
import { mayUseFreeUses } from './email-guard.ts';
import { note, seen } from './watch.ts';

const num = (name: string, fallback: number) => Number(process.env[name]) || fallback;

export type Gate =
  | { ok: true; userId: string; email: string; token: string; unlimited: boolean; subscribed: boolean }
  | { ok: false; status: number; error: 'sign_in' | 'free_used' | 'limit' | 'daily_limit' };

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

export type Access = { subscribed: boolean; left: number };

/** Asks the database whether the signed-in person is subscribed and how many free uses are left. */
async function access(token: string): Promise<Access | null> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/ai_access`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) return null;
    const a = (await res.json()) as { subscribed?: unknown; left?: unknown };
    return { subscribed: a.subscribed === true, left: typeof a.left === 'number' ? a.left : 0 };
  } catch {
    return null;
  }
}

/**
 * Whether a request may reach the AI. Subscribers always may; others while they have free
 * uses left. Requests that do not spend a free use (meaning checks, voice) need neither.
 * Decided here on the server, never by the app.
 */
export function mayUseAi(a: Access, spendsFree: boolean, unlimited: boolean): boolean {
  return !spendsFree || unlimited || a.subscribed || a.left > 0;
}

/** Whether an account's (Supabase-checked) email is listed in AI_UNLIMITED_EMAILS. */
function isUnlimited(email: string): boolean {
  const list = (process.env.AI_UNLIMITED_EMAILS ?? '')
    .split(',')
    .map((e: string) => e.trim().toLowerCase())
    .filter(Boolean);
  return email !== '' && list.includes(email);
}

/** Whether any of these exam dates (YYYY-MM-DD) falls from today to `days` days ahead. */
export function examWithin(dates: unknown[], today: string, days = 7): boolean {
  const start = Date.parse(`${today}T00:00:00Z`);
  return dates.some((d) => {
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const diff = (Date.parse(`${d}T00:00:00Z`) - start) / 86_400_000;
    return diff >= 0 && diff <= days;
  });
}

/** Whether the person has an exam in the coming week, from their synced subjects (their own sign-in). */
async function examSoon(token: string, today: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/sync_records?select=exam_date:data->>exam_date&kind=eq.subject&deleted=eq.false`,
      { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` } },
    );
    if (!res.ok) return false;
    const rows = (await res.json()) as { exam_date?: unknown }[];
    return examWithin(rows.map((r) => r.exam_date), today);
  } catch {
    return false;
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
  // Supabase checks the sign-in itself; a made-up or expired token goes no further.
  const caller = await signedIn(req);
  const ip = clientIp(req);
  if (!caller) {
    // No token is just a signed-out visitor; a token Supabase refuses is worth noting.
    if (bearer(req)) await note('bad_token', ip, kind);
    return { ok: false, status: 401, error: 'sign_in' };
  }
  const { userId, email, token } = caller;
  await seen(ip, userId);
  const now = await access(token);
  if (now === null) return { ok: false, status: 401, error: 'sign_in' };
  const unlimited = isUnlimited(email);
  if (!mayUseAi(now, spendsFree, unlimited)) return { ok: false, status: 402, error: 'free_used' };
  // One set of free uses per real mailbox: not for throwaway addresses or a second account on the same one.
  if (spendsFree && !unlimited && !now.subscribed && !(await mayUseFreeUses(userId, email))) {
    await note('free_mailbox', userId, kind);
    return { ok: false, status: 402, error: 'free_used' };
  }
  // Bursts first: a refused burst should not use up the day's allowance.
  const quick = await burst(req, userId, spendsFree ? 'ai' : 'check');
  if (!quick.ok) {
    await note('rate_limited', quick.scope === 'user' ? userId : ip, `${kind} (${quick.scope})`);
    return { ok: false, status: 429, error: 'limit' };
  }
  const day = new Date().toISOString().slice(0, 10);
  let userCap = unlimited ? 0 : num('AI_USER_DAILY', 50);
  // The week before an exam allows more; looked up only once the usual cap is reached.
  if (userCap > 0) {
    const used = Number(await getStore('ai-usage').get(`${day}/user/${userId}`)) || 0;
    if (used >= userCap && (await examSoon(token, day))) userCap = num('AI_USER_DAILY_EXAM', 80);
  }
  const allowed = await take([
    [`${day}/total`, num('AI_TOTAL_DAILY', 1000)],
    [`${day}/${kind}`, 0],
    [`${day}/ip/${ip}`, num('AI_IP_DAILY', 300)],
    [`${day}/user/${userId}`, userCap],
  ]);
  if (!allowed) {
    await note('daily_limit', userId, `${kind} from ${ip}`);
    return { ok: false, status: 429, error: 'daily_limit' };
  }
  // Owner alert for heavy use (only AI that spends a use; never blocks).
  if (spendsFree) await countAiUse(userId);
  return { ok: true, userId, email, token, unlimited, subscribed: now.subscribed };
}

/**
 * Spends one free use after the AI answered (failed requests cost the person nothing).
 * Subscribers and accounts in AI_UNLIMITED_EMAILS spend nothing; they get back how many they have left.
 */
export function spendFreeUse(gate: { token: string; unlimited: boolean; subscribed?: boolean }): Promise<number | null> {
  return rpc(gate.unlimited || gate.subscribed ? 'ai_uses_left' : 'ai_spend_use', gate.token);
}
