/**
 * The daily AI limit for everyone: one number, 20 or 50 attempts a day, renewed every day.
 * Only the accounts listed in the Netlify variable ADMIN_EMAILS may change it; the server
 * checks the signed-in email, hiding the button in the app is not the protection.
 * The number and a record of every change (who, when, from, to) live in Netlify Blobs.
 */
import { getStore } from '@netlify/blobs';

export const LIMIT_CHOICES = [20, 50] as const;
export const DEFAULT_LIMIT = 20;

type Kv = { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<unknown> };
export type Change = { by: string; at: string; from: number; to: number };

const store = (): Kv => getStore('ai-settings') as unknown as Kv;

/** The accounts allowed to change the limit (lower-case emails from the ADMIN_EMAILS variable). */
export function adminList(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdmin(email: string, raw: string | undefined): boolean {
  return email !== '' && adminList(raw).includes(email.toLowerCase());
}

/** Only 20 or 50 count; anything else is refused. */
export function parseLimit(v: unknown): 20 | 50 | null {
  return v === 20 || v === 50 ? v : null;
}

/** The limit in force now (20 until an admin picks otherwise). */
export async function currentLimit(kv: Kv = store()): Promise<20 | 50> {
  try {
    return parseLimit(Number(await kv.get('daily-limit'))) ?? DEFAULT_LIMIT;
  } catch {
    return DEFAULT_LIMIT;
  }
}

/** Saves a new limit and adds it to the record of changes (last 100 kept). */
export async function setLimit(to: 20 | 50, by: string, kv: Kv = store(), now = new Date()): Promise<Change> {
  const from = await currentLimit(kv);
  const change: Change = { by, at: now.toISOString(), from, to };
  let log: Change[] = [];
  try {
    const parsed = JSON.parse((await kv.get('daily-limit-log')) ?? '[]');
    if (Array.isArray(parsed)) log = parsed as Change[];
  } catch {
    log = [];
  }
  await kv.set('daily-limit-log', JSON.stringify([...log, change].slice(-100)));
  await kv.set('daily-limit', String(to));
  return change;
}

export async function changeLog(kv: Kv = store()): Promise<Change[]> {
  try {
    const parsed = JSON.parse((await kv.get('daily-limit-log')) ?? '[]');
    return Array.isArray(parsed) ? (parsed as Change[]) : [];
  } catch {
    return [];
  }
}
