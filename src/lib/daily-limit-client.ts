/**
 * The owner's daily AI limit (see netlify/functions/daily-limit.mts). The server decides who is an
 * owner from the signed-in email and asks for a separate password on every change; the app only
 * shows the row when the server says so, and never keeps the password.
 */
import { Platform } from 'react-native';

import { OCR_ORIGIN } from '@/lib/ocr';
import { accessToken } from '@/lib/supabase';

const PATH = '/.netlify/functions/daily-limit';
const ENDPOINT = Platform.OS === 'web' ? PATH : `${OCR_ORIGIN}${PATH}`;

/** Switched on in deploy previews first (netlify.toml); the server still checks who is asking. */
export const ownerLimitEnabled = process.env.EXPO_PUBLIC_OWNER_LIMIT === '1';

export type LimitChoice = 20 | 50;
export type OwnerLimit = { admin: false } | { admin: true; limit: LimitChoice };
export type ChangeResult = 'ok' | 'wrong_password' | 'locked' | 'not_set' | 'forbidden' | 'network';

async function send(init: RequestInit): Promise<Response | null> {
  const token = await accessToken();
  if (!token) return null;
  try {
    return await fetch(ENDPOINT, {
      ...init,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    });
  } catch {
    return null;
  }
}

/** The current limit when this account is an owner; { admin: false } for everyone else. */
export async function loadOwnerLimit(): Promise<OwnerLimit> {
  const res = await send({ method: 'GET' });
  if (!res || !res.ok) return { admin: false };
  const data = (await res.json().catch(() => null)) as { admin?: unknown; limit?: unknown } | null;
  if (data?.admin === true && (data.limit === 20 || data.limit === 50)) return { admin: true, limit: data.limit };
  return { admin: false };
}

export async function changeOwnerLimit(limit: LimitChoice, password: string): Promise<ChangeResult> {
  const res = await send({ method: 'POST', body: JSON.stringify({ limit, password }) });
  if (!res) return 'network';
  if (res.ok) return 'ok';
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (res.status === 429) return 'locked';
  if (res.status === 503) return 'not_set';
  if (res.status === 403 && data?.error === 'wrong_password') return 'wrong_password';
  return 'forbidden';
}
