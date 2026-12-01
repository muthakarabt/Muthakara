/**
 * Key terms of a part. Newer notes have one term per line, each with a short
 * definition ("التنفس الخلوي: عملية تنتج فيها الخلية الطاقة"); older ones are
 * a list of words joined by " · ", or whatever the student typed.
 */
export type KeyTerm = { term: string; definition: string };

/** Splits the notes into terms, with their definitions when there are any. */
export function parseKeywords(raw: string): KeyTerm[] {
  const text = raw.trim();
  if (!text) return [];
  const lines = text.includes('\n') ? text.split('\n') : text.split(/\s+·\s+/);
  return lines
    .map((line) => line.trim().replace(/^[-•*·]\s*/, ''))
    .filter(Boolean)
    .map((line) => {
      // "term: definition" (also the Arabic/full-width colon); a colon deep in a long line is not a term.
      const m = line.match(/^([^:：]{1,60})\s*[:：]\s*(.+)$/);
      return m ? { term: m[1].trim(), definition: m[2].trim() } : { term: line, definition: '' };
    });
}
