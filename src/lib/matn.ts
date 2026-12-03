/**
 * "The author's text only" for a book of commentary (شرح على متن): the AI looks at photos of
 * the pages and copies only the author's own words (المتن), leaving out the commentator's
 * explanation, the students' questions, footnotes and page furniture.
 *
 * Shared by the app and the Claude function (netlify/functions/claude.mts): no imports.
 */

/** Pages per request: the function accepts up to 3 photos. */
export const MATN_PAGES = 3;

/** The page numbers from `from` to `to`, a few per request. */
export function matnBatches(from: number, to: number, size = MATN_PAGES): number[][] {
  const out: number[][] = [];
  for (let p = from; p <= to; p += size) {
    out.push(Array.from({ length: Math.min(size, to - p + 1) }, (_, i) => p + i));
  }
  return out;
}

/** The author's passages from the reply, in order, as paragraphs; '' when there are none. */
export function readMatnReply(data: unknown): string {
  const passages = (data as { passages?: unknown } | null)?.passages;
  if (!Array.isArray(passages)) return '';
  return passages
    .map((p) => (typeof p?.text === 'string' ? p.text.trim() : ''))
    .filter(Boolean)
    .join('\n\n');
}
