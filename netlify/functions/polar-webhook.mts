/**
 * Polar's subscription events, at /.netlify/functions/polar-webhook. Keeps
 * public.subscriptions in Supabase up to date, which the AI functions read (ai_access) before
 * every call after the 5 free uses.
 *
 * Settings (Netlify environment variables, server only, never EXPO_PUBLIC_):
 *   POLAR_WEBHOOK_SECRET  the secret Polar shows when the webhook endpoint is made
 *   SUPABASE_SECRET_KEY   a Supabase secret key (sb_secret_…), or the older service_role key;
 *                         it may write subscriptions, through save_subscription only
 *   POLAR_ACCESS_TOKEN    (optional) a Polar access token with subscriptions:write. With it, a
 *                         fully refunded order ends its subscription, since a refund alone
 *                         leaves it charging; without it the owner is told to end it by hand.
 *
 * Answers: 202 for a handled or ignored event, 403 for a missing, stale or forged signature
 * (Polar does not retry those), 500 when the database could not be reached (Polar retries).
 */
import { SUPABASE_URL } from '../../src/lib/supabase-config.ts';
import { refundedSubscription, revokeSubscription, subscriptionRow, verify } from '../lib/polar.ts';
import { telegram } from '../lib/heavy-use.ts';
import { clientIp } from '../lib/rate-limit.ts';
import { note } from '../lib/watch.ts';

const reply = (status: number, body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default async (req: Request) => {
  if (req.method !== 'POST') return reply(405, { error: 'method' });
  const secret = process.env.POLAR_WEBHOOK_SECRET;
  const dbKey = process.env.SUPABASE_SECRET_KEY;
  if (!secret || !dbKey) return reply(503, { error: 'not_configured' });

  const body = await req.text();
  const verdict = await verify(body, {
    id: req.headers.get('webhook-id'),
    timestamp: req.headers.get('webhook-timestamp'),
    signature: req.headers.get('webhook-signature'),
  }, secret);
  if (verdict !== 'ok') {
    await note('bad_webhook', clientIp(req), verdict).catch(() => {});
    return reply(403, { error: verdict });
  }

  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return reply(400, { error: 'json' });
  }
  const refunded = refundedSubscription(event);
  if (refunded) {
    const token = process.env.POLAR_ACCESS_TOKEN;
    if (token) {
      const ended = await revokeSubscription(refunded, token).catch(() => false);
      // Polar retries until it ends; its subscription.revoked event then updates the app.
      return ended ? reply(202, { revoked: true }) : reply(500, { error: 'revoke' });
    }
    await note('refund_open', refunded, 'refunded; end the subscription in Polar').catch(() => {});
    await telegram(`💸 مذاكرة: رجّعت مبلغ اشتراك (${refunded}). الاشتراك ما ينتهي لحاله: افتحه في Polar واضغط Revoke.`);
    return reply(202, { refunded: true });
  }

  const row = subscriptionRow(event);
  if (!row) return reply(202, { ignored: true });

  // New secret keys go in apikey only; the older service_role key is a JWT and goes in both.
  const headers: Record<string, string> = { apikey: dbKey, 'content-type': 'application/json' };
  if (!dbKey.startsWith('sb_secret_')) headers.authorization = `Bearer ${dbKey}`;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/save_subscription`, { method: 'POST', headers, body: JSON.stringify(row) });
    if (!res.ok) {
      console.error('save_subscription failed', res.status, await res.text());
      return reply(500, { error: 'save' });
    }
  } catch (e) {
    console.error('save_subscription unreachable', e);
    return reply(500, { error: 'save' });
  }
  return reply(202, { saved: true });
};
