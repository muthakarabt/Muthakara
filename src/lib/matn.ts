/**
 * "The author's text" for a book of commentary (شرح على متن): the AI looks at photos of the
 * pages and copies the author's own words (المتن) to memorise, each passage with the
 * commentator's explanation of it (الشرح) to read for understanding under it.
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

/** A passage of the author's text and the commentator's explanation of it ('' when none). */
export type AuthorPassage = { text: string; sharh: string };

/** The author's passages from the reply, in order, each with its commentary; [] when there are none. */
export function readMatnReply(data: unknown): AuthorPassage[] {
  const passages = (data as { passages?: unknown } | null)?.passages;
  if (!Array.isArray(passages)) return [];
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return passages.map((p) => ({ text: str(p?.text), sharh: str(p?.sharh) })).filter((p) => p.text);
}
