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

/**
 * A passage of the author's text, the commentator's explanation of it, and, when the passage
 * points back to something the author said earlier ("هذه الشبه الثلاث"), that earlier text.
 * '' when there is none.
 */
export type AuthorPassage = { text: string; sharh: string; refers: string };

/** How much of the author's earlier text goes with each request, so "these three" can be found. */
export const MATN_CONTEXT_CHARS = 4000;

/** The author's text read so far, the latest part of it, to send as context with the next pages. */
export function matnContext(passages: AuthorPassage[], max = MATN_CONTEXT_CHARS): string {
  const all = passages.map((p) => p.text).join('\n\n');
  return all.length > max ? all.slice(all.length - max) : all;
}

/** What is saved under the author's text: what it points back to, then the commentary. */
export function explainOf(p: AuthorPassage, refersLabel: string): string {
  return [p.refers ? `${refersLabel}: ${p.refers}` : '', p.sharh].filter(Boolean).join('\n\n');
}

/** The author's passages from the reply, in order, each with its commentary; [] when there are none. */
export function readMatnReply(data: unknown): AuthorPassage[] {
  const passages = (data as { passages?: unknown } | null)?.passages;
  if (!Array.isArray(passages)) return [];
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return passages.map((p) => ({ text: str(p?.text), sharh: str(p?.sharh), refers: str(p?.refers) })).filter((p) => p.text);
}
