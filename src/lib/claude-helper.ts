/**
 * Claude helper through the site's Netlify Function (netlify/functions/claude.mts),
 * kept next to the built-in AI in ai.ts.
 */
import { Platform } from 'react-native';

import { readFixQaReply, type FixedPair } from '@/lib/found-kind';
import { readKeyPointsReply, type KeySection } from '@/lib/key-points';
import { readMatnReply, type AuthorPassage } from '@/lib/matn';
import { accessToken } from '@/lib/supabase';

/**
 * Talks to Claude through the site's own Netlify Function, which holds the
 * Anthropic API key. The app never sees the key: it sends the person's sign-in
 * token, and the function checks their free AI uses and the daily limits.
 *
 * On the web the function lives on the same site. A phone build needs the full
 * address in EXPO_PUBLIC_AI_URL (for example https://your-site.netlify.app/.netlify/functions/claude).
 */
const ENDPOINT = process.env.EXPO_PUBLIC_AI_URL || (Platform.OS === 'web' ? '/.netlify/functions/claude' : '');

export type AiPart = { text: string; keywords: string; question: string };

/** Why a request failed, so the screen can say something useful. */
export type HelperErrorCode =
  | 'sign_in'
  | 'free_used'
  | 'limit'
  | 'daily_limit'
  | 'not_configured'
  | 'bad_key'
  | 'too_long'
  | 'busy'
  | 'refused'
  | 'network'
  | 'failed';

export class HelperError extends Error {
  constructor(public code: HelperErrorCode) {
    super(code);
  }
}

export function aiAvailable(): boolean {
  return ENDPOINT !== '';
}

async function call<T>(
  mode: 'split' | 'notes' | 'judge' | 'exam' | 'fix' | 'fixqa' | 'matn' | 'points',
  text: string,
  extra: Record<string, unknown> = {},
): Promise<T> {
  const token = await accessToken();
  if (!token) throw new HelperError('sign_in');
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ mode, text, ...extra }),
    });
  } catch {
    throw new HelperError('network');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const known: HelperErrorCode[] = ['sign_in', 'free_used', 'limit', 'daily_limit', 'not_configured', 'bad_key', 'too_long', 'busy', 'refused'];
    const code = data?.error;
    throw new HelperError(known.includes(code) ? code : res.status === 404 ? 'not_configured' : 'failed');
  }
  return data as T;
}

/** Fixes OCR slips and splits a passage into parts, each with key words and a question. Spends one free use. */
export async function aiSplit(text: string): Promise<AiPart[]> {
  const { parts } = await call<{ parts: AiPart[] }>('split', text);
  return parts;
}

/** Key words and a self-test question for one passage. Spends one free use. */
export function aiNotes(text: string): Promise<{ keywords: string; question: string }> {
  return call('notes', text);
}

export type MeaningVerdict = { correct: boolean; percent: number; note: string };

/**
 * Asks Claude whether a line recalled in the student's own words keeps the original's meaning.
 * Only used in 'meaning' mode (when the on-device score is unclear, or for every spoken
 * answer); never for word-for-word texts. `spoken` tells Claude the answer came from speech
 * recognition, so it forgives recognition slips. Needs a signed-in account but does not
 * spend the free uses.
 */
export function aiJudgeMeaning(original: string, answer: string, spoken = false): Promise<MeaningVerdict> {
  return call('judge', original, spoken ? { answer, spoken: true } : { answer });
}

export type ExamPoint = { term: string; definition: string; parts: number[] };

/** Room for the exam papers and the subject's parts in one request (the server allows 24 000 characters). */
export const EXAM_TEXT_MAX = 8000;
export const EXAM_MATERIAL_MAX = 15000;

/**
 * Reads sample exam papers against the subject's parts and returns the points the exam
 * focuses on, each written in full with a clear definition, and the parts that cover it.
 * `parts` are sent as "[id] text", each cut short so the whole subject fits. Spends one free use.
 */
export async function aiExamPoints(examText: string, parts: { id: number; text: string }[]): Promise<ExamPoint[]> {
  const each = Math.max(120, Math.floor(EXAM_MATERIAL_MAX / Math.max(1, parts.length)) - 10);
  const material = parts
    .map((p) => `[${p.id}] ${p.text.replace(/\s+/g, ' ').trim().slice(0, each)}`)
    .join('\n')
    .slice(0, EXAM_MATERIAL_MAX);
  const { points } = await call<{ points: ExamPoint[] }>('exam', examText.slice(0, EXAM_TEXT_MAX), { material });
  return points;
}

/**
 * Fixes reading mistakes in one lesson (and its question, for a question-and-answer lesson),
 * keeping the wording. The screen shows the result for the student to review before saving.
 * Spends one free use.
 */
export function aiFixReading(text: string, question = ''): Promise<{ text: string; question: string }> {
  return call('fix', text, question ? { question } : {});
}

/** Pages per request for aiFixQuestions (the function accepts up to 3 photos). */
export const FIX_QA_PAGES = 3;

/**
 * Copies question-and-answer pairs exactly from photos of the book pages they came from
 * (base64 JPEG), fixing OCR mistakes and questions that were cut, and says for each whether
 * it is a real question, explanation to memorise, or unclear (with a warning when the question
 * is unclear on its own). Returns the pairs in the same order. Spends one free use per request.
 */
export async function aiFixQuestions(
  items: { question: string; answer: string }[],
  images: string[],
): Promise<FixedPair[]> {
  const { items: fixed } = await call<{ items: unknown[] }>('fixqa', '', { items, images });
  return readFixQaReply(items, Array.isArray(fixed) ? fixed : []);
}

/**
 * Copies the original author's text (المتن) from photos of pages of a commentary (base64 JPEG,
 * up to MATN_PAGES), each passage with the commentator's explanation of it. [] when the pages
 * hold none. Spends one free use per request.
 */
export async function aiAuthorText(images: string[], context = ''): Promise<AuthorPassage[]> {
  return readMatnReply(await call<unknown>('matn', '', { images, context }));
}

/**
 * The important points of book pages from their photos (base64 JPEG, up to POINTS_PAGES): per
 * heading its evidence and points. `context` is the last heading read before, so one that runs
 * on is continued. Spends one free use per request.
 */
export async function aiKeyPoints(images: string[], context = ''): Promise<KeySection[]> {
  return readKeyPointsReply(await call<unknown>('points', '', { images, context }));
}
