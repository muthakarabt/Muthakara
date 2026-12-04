/**
 * Polar (the payment service for the subscription): checks that a webhook really came from
 * Polar, and turns a subscription event into the row kept in Supabase (public.subscriptions).
 *
 * Polar signs webhooks the Standard Webhooks way: the headers webhook-id, webhook-timestamp
 * and webhook-signature ("v1,<base64 HMAC-SHA256 of id.timestamp.body>", several may be listed).
 * The secret is the one shown when the webhook endpoint is made in Polar (POLAR_WEBHOOK_SECRET).
 * Polar's newer secrets are base64 after "whsec_"; older ones were used as plain text, so both
 * are tried.
 */
/** Events older or newer than this are refused, so a captured event cannot be replayed later. */
export const TOLERANCE_SECONDS = 5 * 60;

const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function keys(secret: string): Uint8Array<ArrayBuffer>[] {
  const out = [utf8(secret)];
  const rest = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  const decoded = /^[A-Za-z0-9+/]+={0,2}$/.test(rest) ? fromBase64(rest) : null;
  if (decoded?.length) out.unshift(decoded);
  return out;
}

/** Compares in constant time, so the answer time gives nothing away. */
function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export type Verdict = 'ok' | 'missing' | 'stale' | 'bad_signature';

/** Checks a webhook against the secret. `now` is in seconds. */
export async function verify(
  body: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  secret: string,
  now = Math.floor(Date.now() / 1000),
): Promise<Verdict> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !secret) return 'missing';
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > TOLERANCE_SECONDS) return 'stale';
  const given = signature
    .split(' ')
    .filter((s) => s.startsWith('v1,'))
    .map((s) => fromBase64(s.slice(3)))
    .filter((g): g is Uint8Array<ArrayBuffer> => g !== null);
  const signed = utf8(`${id}.${timestamp}.${body}`);
  for (const raw of keys(secret)) {
    const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, signed));
    if (given.some((g) => same(g, expected))) return 'ok';
  }
  return 'bad_signature';
}

export type SubscriptionRow = {
  p_user_id: string;
  p_provider: 'polar';
  p_customer_id: string | null;
  p_subscription_id: string;
  p_status: string;
  p_current_period_end: string | null;
  p_updated_at: string;
  /** The payer's email, kept so the subscription can find its account again. */
  p_email: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

/**
 * The subscription row for a subscription.* event, or null for any other event or one that
 * cannot be tied to an account. The account comes from reference_id, which the app adds to the
 * checkout link and Polar copies onto the subscription; the customer's external id is a fallback.
 * A revoked subscription has ended now, whatever status it still reports.
 */
export function subscriptionRow(event: unknown): SubscriptionRow | null {
  if (!event || typeof event !== 'object') return null;
  const { type, data } = event as { type?: unknown; data?: Record<string, unknown> };
  if (typeof type !== 'string' || !type.startsWith('subscription.') || !data || typeof data !== 'object') return null;
  const metadata = (data.metadata ?? {}) as Record<string, unknown>;
  const customer = (data.customer ?? {}) as Record<string, unknown>;
  const userId = [str(metadata.reference_id), str(customer.external_id)].find((v) => v && UUID.test(v));
  const subscriptionId = str(data.id);
  const status = str(data.status);
  if (!userId || !subscriptionId || !status) return null;
  return {
    p_user_id: userId.toLowerCase(),
    p_provider: 'polar',
    p_customer_id: str(data.customer_id) ?? str(customer.id),
    p_subscription_id: subscriptionId,
    p_status: type === 'subscription.revoked' ? 'canceled' : status,
    p_current_period_end: type === 'subscription.revoked' ? (str(data.ended_at) ?? new Date().toISOString()) : str(data.current_period_end),
    p_updated_at: str(data.modified_at) ?? str(data.created_at) ?? new Date().toISOString(),
    p_email: str(customer.email)?.toLowerCase() ?? null,
  };
}

/**
 * The subscription to end after a full refund, or null. Polar's own refunds leave the
 * subscription running (it would charge again next month), so a fully refunded renewal or
 * first payment ends it. A partial refund keeps it.
 */
export function refundedSubscription(event: unknown): string | null {
  if (!event || typeof event !== 'object') return null;
  const { type, data } = event as { type?: unknown; data?: Record<string, unknown> };
  if (type !== 'order.refunded' || !data || typeof data !== 'object') return null;
  if (data.status !== 'refunded') return null;
  return str(data.subscription_id);
}

/** Ends a subscription now (Polar's "revoke"). True when it is ended or already was. */
export async function revokeSubscription(id: string, token: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const res = await fetcher(`https://api.polar.sh/v1/subscriptions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}` },
  });
  // 403 here means it has already ended (Polar refuses to revoke twice).
  return res.ok || res.status === 403 || res.status === 404;
}
