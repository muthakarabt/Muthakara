/**
 * The separate password for changing the daily AI limit. Only a salted hash of it lives on the
 * server (Netlify variable LIMIT_PASSWORD_HASH, made with scripts/hash-limit-password.mjs);
 * the password itself is never stored, logged or sent anywhere. Five wrong tries lock changes
 * for 15 minutes, and every wrong try is recorded.
 */
export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;
const ITERATIONS = 310_000;

type Kv = { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<unknown> };

const hex = (b: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));

async function derive(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITERATIONS },
    key,
    256,
  );
  return hex(bits);
}

/** "pbkdf2$<salt hex>$<hash hex>" for a password. */
export async function hashPassword(
  password: string,
  salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16)),
): Promise<string> {
  return `pbkdf2$${hex(salt)}$${await derive(password, salt)}`;
}

/** Whether the password matches the stored hash (time does not depend on where it differs). */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [kind, saltHex, hashHex] = (stored ?? '').split('$');
  if (kind !== 'pbkdf2' || !/^[0-9a-f]{32}$/.test(saltHex ?? '') || !/^[0-9a-f]{64}$/.test(hashHex ?? '')) return false;
  if (typeof password !== 'string' || password.length === 0 || password.length > 200) return false;
  const got = await derive(password, unhex(saltHex));
  let diff = got.length ^ hashHex.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ (hashHex.charCodeAt(i) || 0);
  return diff === 0;
}

type Lock = { fails: number; until: number };

async function readLock(kv: Kv): Promise<Lock> {
  try {
    const v = JSON.parse((await kv.get('limit-lock')) ?? '{}') as Partial<Lock>;
    return { fails: Number(v.fails) || 0, until: Number(v.until) || 0 };
  } catch {
    return { fails: 0, until: 0 };
  }
}

export type Attempt = { ok: true } | { ok: false; reason: 'locked' | 'wrong' | 'not_set'; minutesLeft?: number };

/**
 * Checks a password try. One lock counter for all callers (only admins reach this far),
 * so a thief with a stolen sign-in still gets 5 tries per 15 minutes, not more.
 * `onFail` is called for every wrong try so it can be recorded.
 */
export async function tryPassword(
  password: string,
  stored: string | undefined,
  kv: Kv,
  now = Date.now(),
  onFail: () => Promise<void> | void = () => {},
): Promise<Attempt> {
  if (!stored) return { ok: false, reason: 'not_set' };
  const lock = await readLock(kv);
  if (lock.until > now) return { ok: false, reason: 'locked', minutesLeft: Math.ceil((lock.until - now) / 60_000) };
  if (await verifyPassword(password, stored)) {
    await kv.set('limit-lock', JSON.stringify({ fails: 0, until: 0 }));
    return { ok: true };
  }
  const fails = lock.fails + 1;
  const until = fails >= MAX_TRIES ? now + LOCK_MINUTES * 60_000 : 0;
  await kv.set('limit-lock', JSON.stringify({ fails: until ? 0 : fails, until }));
  await onFail();
  return until ? { ok: false, reason: 'locked', minutesLeft: LOCK_MINUTES } : { ok: false, reason: 'wrong' };
}
