/**
 * Claude helper through the site's Netlify Function (main's design), kept next to the built-in AI in ai.ts.
 */
import { Platform } from 'react-native';

/**
 * Talks to Claude through the site's own Netlify Function (netlify/functions/claude.mts),
 * which holds the Anthropic API key. The app never sees the key: it only sends the
 * access code the user typed in settings.
 *
 * On the web the function lives on the same site. A phone build needs the full
 * address in EXPO_PUBLIC_AI_URL (for example https://your-site.netlify.app/.netlify/functions/claude).
 */
const ENDPOINT = process.env.EXPO_PUBLIC_AI_URL || (Platform.OS === 'web' ? '/.netlify/functions/claude' : '');

export type AiPart = { text: string; keywords: string; question: string };

/** Why a request failed, so the screen can say something useful. */
export type HelperErrorCode = 'no_code' | 'code' | 'not_configured' | 'bad_key' | 'too_long' | 'busy' | 'refused' | 'network' | 'failed';

export class HelperError extends Error {
  constructor(public code: HelperErrorCode) {
    super(code);
  }
}

export function aiAvailable(): boolean {
  return ENDPOINT !== '';
}

async function call<T>(mode: 'split' | 'notes' | 'judge', text: string, accessCode: string, extra: Record<string, string> = {}): Promise<T> {
  if (!accessCode.trim()) throw new HelperError('no_code');
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-muthakara-code': accessCode.trim() },
      body: JSON.stringify({ mode, text, ...extra }),
    });
  } catch {
    throw new HelperError('network');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const known: HelperErrorCode[] = ['code', 'not_configured', 'bad_key', 'too_long', 'busy', 'refused'];
    const code = data?.error;
    throw new HelperError(known.includes(code) ? code : res.status === 404 ? 'not_configured' : 'failed');
  }
  return data as T;
}

/** Fixes OCR slips and splits a passage into parts, each with key words and a question. */
export async function aiSplit(text: string, accessCode: string): Promise<AiPart[]> {
  const { parts } = await call<{ parts: AiPart[] }>('split', text, accessCode);
  return parts;
}

/** Key words and a self-test question for one passage. */
export function aiNotes(text: string, accessCode: string): Promise<{ keywords: string; question: string }> {
  return call('notes', text, accessCode);
}

export type MeaningVerdict = { correct: boolean; percent: number; note: string };

/**
 * Asks Claude whether a line recalled in the student's own words keeps the original's meaning.
 * Only used in 'meaning' mode when the on-device score is unclear; never for word-for-word texts.
 */
export function aiJudgeMeaning(original: string, answer: string, accessCode: string): Promise<MeaningVerdict> {
  return call('judge', original, accessCode, { answer });
}
