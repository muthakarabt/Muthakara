/**
 * Who is calling a site function. Every function that costs money (AI, voice) or touches
 * an account asks here first, so nothing runs for someone who is not signed in.
 *
 * The token is the person's Supabase access token, sent as `Authorization: Bearer …`.
 * Supabase itself checks it (signature and expiry) at /auth/v1/user, so a made-up or
 * expired token is refused here and no secret key is needed on this side.
 */
import { SUPABASE_KEY, SUPABASE_URL } from '../../src/lib/supabase-config.ts';

export type Caller = { userId: string; email: string; token: string };

/** The bearer token in a request, or '' when there is none. */
export function bearer(req: Request): string {
  return (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
}

/** Only well-formed JWTs are worth sending to Supabase. */
export function looksLikeJwt(token: string): boolean {
  return token.length < 8192 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token);
}

/** The signed-in account behind the request, or null when it has no valid sign-in. */
export async function signedIn(req: Request, fetcher: typeof fetch = fetch): Promise<Caller | null> {
  const token = bearer(req);
  if (!looksLikeJwt(token)) return null;
  try {
    const res = await fetcher(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: unknown; email?: unknown; is_anonymous?: unknown };
    const userId = typeof user.id === 'string' ? user.id : '';
    // Anonymous sessions are not accounts: they would let anyone skip signing in.
    if (!/^[0-9a-f-]{36}$/i.test(userId) || user.is_anonymous === true) return null;
    return { userId, email: typeof user.email === 'string' ? user.email.toLowerCase() : '', token };
  } catch {
    return null;
  }
}
