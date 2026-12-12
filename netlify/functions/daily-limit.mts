/**
 * The daily AI limit, at /.netlify/functions/daily-limit (see ../lib/daily-limit.ts).
 *
 *   GET   signed in → { admin: false } for everyone, nothing else is revealed.
 *         an admin   → { admin: true, limit: 20 | 50, log: last changes }
 *   POST  { limit: 20 | 50, password } from an admin → { admin: true, limit }.
 *         Anyone else gets 403; a wrong password gets 403 { error: 'wrong_password' };
 *         5 wrong tries lock it for 15 minutes (429 { error: 'locked' }).
 *
 * Admins are the emails in the Netlify variable ADMIN_EMAILS (comma separated), checked here
 * from the Supabase sign-in. A change also needs the password whose hash is in LIMIT_PASSWORD_HASH
 * (made with scripts/hash-limit-password.mjs). Every change is recorded with who and when.
 * No AI is called, so it costs nothing.
 */
import { getStore } from '@netlify/blobs';

import { signedIn } from '../lib/auth.ts';
import { changeLog, currentLimit, isAdmin, parseLimit, setLimit } from '../lib/daily-limit.ts';
import { tryPassword } from '../lib/limit-password.ts';
import { note } from '../lib/watch.ts';

function reply(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type, authorization',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    },
  });
}

export default async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return reply(204, null);
  if (req.method !== 'GET' && req.method !== 'POST') return reply(405, { error: 'method' });
  const caller = await signedIn(req);
  if (!caller) return reply(401, { error: 'sign_in' });
  const admin = isAdmin(caller.email, process.env.ADMIN_EMAILS);
  if (req.method === 'GET') {
    if (!admin) return reply(200, { admin: false });
    return reply(200, { admin: true, limit: await currentLimit(), log: (await changeLog()).slice(-10) });
  }
  if (!admin) return reply(403, { error: 'forbidden' });
  let limit: 20 | 50 | null = null;
  let password = '';
  try {
    const body = (await req.json()) as { limit?: unknown; password?: unknown };
    limit = parseLimit(body.limit);
    password = typeof body.password === 'string' ? body.password : '';
  } catch {
    limit = null;
  }
  if (limit === null) return reply(400, { error: 'bad_limit' });
  const kv = getStore('ai-settings') as unknown as Parameters<typeof tryPassword>[2];
  const tried = await tryPassword(password, process.env.LIMIT_PASSWORD_HASH, kv, Date.now(), () =>
    note('limit_password', caller.userId, 'wrong password'),
  );
  if (!tried.ok) {
    if (tried.reason === 'locked') return reply(429, { error: 'locked', minutes: tried.minutesLeft });
    if (tried.reason === 'not_set') return reply(503, { error: 'not_set' });
    return reply(403, { error: 'wrong_password' });
  }
  await setLimit(limit, caller.email);
  return reply(200, { admin: true, limit });
};
