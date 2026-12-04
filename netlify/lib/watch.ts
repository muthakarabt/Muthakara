/**
 * Notes signs of abuse so the owner can see them: one internet address behind many
 * accounts (fake sign-ups), made-up sign-in tokens, and accounts or addresses that keep
 * hitting the rate limits (scripts calling the AI as fast as they can).
 *
 * Each sign goes to the function log as one JSON line starting with "security", and is
 * counted in the Netlify Blobs store "security", which the owner's usage page lists
 * (/.netlify/functions/ai?token=…). Noting never blocks a request; the limits do that.
 *
 * Setting (Netlify environment variable, optional):
 *   WATCH_ACCOUNTS_PER_IP  accounts from one address in a day before it is noted (default 5)
 */
import { getStore } from '@netlify/blobs';

export type Sign =
  | 'many_accounts_ip'
  | 'bad_token'
  | 'rate_limited'
  | 'daily_limit'
  | 'heavy_ai'
  | 'voice_hours'
  | 'bad_webhook'
  | 'refund_open'
  | 'free_mailbox';

export const SIGN_LABELS: Record<Sign, string> = {
  many_accounts_ip: 'حسابات كثيرة من عنوان واحد',
  bad_token: 'توكن دخول مزيّف أو منتهي',
  free_mailbox: 'حساب ثاني لنفس الإيميل أو إيميل مؤقت يبي المجاني',
  rate_limited: 'طلبات سريعة متكررة (تجاوز حد الدقيقة)',
  daily_limit: 'وصل الحد اليومي',
  heavy_ai: 'استخدام كثير للذكاء اليوم',
  voice_hours: 'ساعات الإجابة بالصوت قربت تخلص هذا الشهر',
  bad_webhook: 'رسالة دفع بتوقيع غير صحيح (مو من Polar)',
  refund_open: 'مبلغ مسترجع والاشتراك لسا شغّال: أنهه في Polar',
};

const MAX_TRACKED = 50;

export type Noted = { count: number; first: number; last: number; detail: string };

/** Adds one sighting to a record (or starts one). */
export function addSighting(prev: unknown, now: number, detail: string): Noted {
  const p = (prev ?? {}) as Partial<Noted>;
  const count = typeof p.count === 'number' && p.count > 0 ? p.count : 0;
  return {
    count: count + 1,
    first: typeof p.first === 'number' ? p.first : now,
    last: now,
    detail: detail.slice(0, 200),
  };
}

/**
 * Adds an account to the list of accounts seen from one address today. Returns the
 * new list and whether this account pushed it to the threshold (noted once per new account
 * from then on, never for repeat visits of the same account).
 */
export function addAccount(prev: unknown, userId: string, threshold: number): { list: string[]; crossed: boolean } {
  const list = Array.isArray(prev) ? prev.filter((x): x is string => typeof x === 'string') : [];
  if (list.includes(userId)) return { list, crossed: false };
  const next = [...list, userId].slice(-MAX_TRACKED);
  return { list: next, crossed: list.length + 1 >= threshold };
}

const day = () => new Date().toISOString().slice(0, 10);
const clean = (s: string) => s.replace(/[^\w.:-]/g, '').slice(0, 64) || 'unknown';

/** Notes one sign of abuse. Never throws: noting must not break the request. */
export async function note(sign: Sign, who: string, detail = ''): Promise<void> {
  try {
    console.warn(JSON.stringify({ security: sign, who, detail, at: new Date().toISOString() }));
    const store = getStore('security');
    const key = `${day()}/${sign}/${clean(who)}`;
    await store.setJSON(key, addSighting(await store.get(key, { type: 'json' }).catch(() => null), Date.now(), detail));
  } catch {
    // ignore
  }
}

/** Remembers that this account used the site from this address today, noting it when the address has many accounts. */
export async function seen(ip: string, userId: string): Promise<void> {
  try {
    const store = getStore('security');
    const key = `${day()}/ip-accounts/${clean(ip)}`;
    const threshold = Number(process.env.WATCH_ACCOUNTS_PER_IP) || 5;
    const { list, crossed } = addAccount(await store.get(key, { type: 'json' }).catch(() => null), userId, threshold);
    await store.setJSON(key, list);
    if (crossed) await note('many_accounts_ip', ip, `${list.length} accounts today`);
  } catch {
    // ignore
  }
}

export type Report = { day: string; sign: Sign; who: string; noted: Noted }[];

/** What was noted in the last `days` days, most recent and most frequent first. */
export async function report(days = 7): Promise<Report> {
  const store = getStore('security');
  const out: Report = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const { blobs } = await store.list({ prefix: `${d}/` });
    for (const { key } of blobs) {
      const [, sign, who] = key.split('/');
      if (!(sign in SIGN_LABELS)) continue;
      const noted = (await store.get(key, { type: 'json' }).catch(() => null)) as Noted | null;
      if (noted) out.push({ day: d, sign: sign as Sign, who, noted });
    }
  }
  return out.sort((a, b) => (a.day === b.day ? b.noted.count - a.noted.count : a.day < b.day ? 1 : -1));
}
