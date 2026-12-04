/**
 * One set of free AI uses per real mailbox.
 *
 * A person can make many accounts from one mailbox (name+1@gmail.com, n.a.m.e@gmail.com)
 * or from throwaway mail services. Free uses are kept per account in Supabase, so the
 * functions also remember which account first used the free uses of each mailbox: another
 * account on the same mailbox gets none. Subscribers are never affected.
 *
 * Only a hash of the mailbox is stored (Netlify Blobs, store "free-mailbox"), never the address.
 */
import { getStore } from '@netlify/blobs';

/** Mail services that hand out throwaway addresses. Short on purpose: the common ones. */
const THROWAWAY = new Set([
  '10minutemail.com', '10minutemail.net', 'dispostable.com', 'emailondeck.com', 'fakeinbox.com',
  'getairmail.com', 'getnada.com', 'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de',
  'guerrillamail.net', 'guerrillamail.org', 'guerrillamailblock.com', 'harakirimail.com',
  'inboxkitten.com', 'maildrop.cc', 'mailinator.com', 'mailinator.net', 'mailnesia.com',
  'mailpoof.com', 'mintemail.com', 'mohmal.com', 'moakt.com', 'mytemp.email', 'nada.email',
  'sharklasers.com', 'spam4.me', 'temp-mail.io', 'temp-mail.org', 'tempail.com', 'tempmail.dev',
  'tempmail.net', 'tempmailo.com', 'tempr.email', 'throwawaymail.com', 'trashmail.com',
  'trashmail.de', 'yopmail.com', 'yopmail.fr', 'yopmail.net', 'emailnator.com', 'tmail.ws',
  'tmpmail.org', 'tmpmail.net', 'burnermail.io', 'discard.email', 'mail.tm', 'mailcatch.com',
]);

/** The mailbox an address delivers to: lower case, without a +tag, and without dots for Gmail. */
export function mailbox(email: string): string {
  const at = email.trim().toLowerCase().lastIndexOf('@');
  if (at <= 0) return email.trim().toLowerCase();
  const lower = email.trim().toLowerCase();
  let local = lower.slice(0, at).split('+')[0];
  let domain = lower.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}

/** Whether the address comes from a throwaway mail service (including its subdomains). */
export function isThrowaway(email: string): boolean {
  const domain = email.trim().toLowerCase().split('@').pop() ?? '';
  const parts = domain.split('.');
  for (let i = 0; i < parts.length - 1; i++) if (THROWAWAY.has(parts.slice(i).join('.'))) return true;
  return false;
}

async function hash(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether this account may use the free uses of its mailbox. The first account to use them
 * claims the mailbox; any other account on it is refused. Fails open if storage is down,
 * so a storage problem never locks real students out.
 */
export async function mayUseFreeUses(userId: string, email: string): Promise<boolean> {
  if (!email) return true;
  if (isThrowaway(email)) return false;
  try {
    const store = getStore('free-mailbox');
    const key = await hash(mailbox(email));
    const owner = await store.get(key, { type: 'text' });
    if (owner) return owner === userId;
    await store.set(key, userId);
    return true;
  } catch {
    return true;
  }
}
