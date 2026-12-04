/**
 * Shared AI types and errors. Every AI call goes through the site's own functions
 * (netlify/functions), which hold the keys; the app never calls an AI service itself.
 */

export type AiQuestion = { question: string; answer: string };

export type AiErrorKind = 'key' | 'limit' | 'credit' | 'network' | 'sign_in' | 'free_used' | 'daily_limit' | 'other';

export class AiError extends Error {
  kind: AiErrorKind;
  constructor(kind: AiErrorKind) {
    super(kind);
    this.kind = kind;
  }
}

/** Reads the model's JSON answer into clean question/answer pairs. */
export function parseQuestions(raw: string): AiQuestion[] {
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  try {
    const list = JSON.parse(raw.slice(start, end + 1)) as unknown[];
    return list
      .map((q) => {
        const o = (q ?? {}) as Record<string, unknown>;
        return { question: String(o.question ?? '').trim(), answer: String(o.answer ?? '').trim() };
      })
      .filter((q) => q.question && q.answer);
  } catch {
    return [];
  }
}
