/**
 * The daily AI limit, at /.netlify/functions/daily-limit (see ../lib/daily-limit.ts).
 *
 *   GET   signed in → { admin: false } for everyone, nothing else is revealed.
 *         an admin   → { admin: true, limit: 20 | 50, log: last changes }
 *   POST  { limit: 20 | 50 } from an admin → { admin: true, limit }. Anyone else gets 403.
 *
 * Admins are the emails in the Netlify variable ADMIN_EMAILS (comma separated), checked here
 * from the Supabase sign-in. Every change is recorded with who and when. No AI is called, no cost.
 */
import { signedIn } from '../lib/auth.ts';
import { changeLog, currentLimit, isAdmin, parseLimit, setLimit } from '../lib/daily-limit.ts';

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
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
  try {
    limit = parseLimit(((await req.json()) as { limit?: unknown }).limit);
  } catch {
    limit = null;
  }
  if (limit === null) return reply(400, { error: 'bad_limit' });
  await setLimit(limit, caller.email);
  return reply(200, { admin: true, limit });
};
