/**
 * Pieces of a passage for the cloud voice: a short first piece so reading starts within a
 * second, then longer ones fetched while the first plays. No imports: tested with node.
 */

/** The first piece: one short sentence or so, quick to make. */
export const FIRST_CHARS = 140;
/** Later pieces (the voice function takes up to 1500). */
export const NEXT_CHARS = 600;

/** A cut at a sentence end, or failing that at a comma or a space, never inside a word. */
function cut(text: string, max: number): number {
  if (text.length <= max) return text.length;
  const head = text.slice(0, max + 1);
  for (const re of [/[.!?؟؛;:\n](?=\s)/gu, /[،,](?=\s)/gu, /\s/gu]) {
    let at = -1;
    for (const m of head.matchAll(re)) if (m.index > max * 0.3) at = m.index + 1;
    if (at > 0) return at;
  }
  return max;
}

/** The passage in pieces, in order; joined they give back every word. */
export function voiceChunks(text: string, first = FIRST_CHARS, next = NEXT_CHARS): string[] {
  const out: string[] = [];
  let rest = text.replace(/\s+/g, ' ').trim();
  while (rest) {
    const at = cut(rest, out.length ? next : first);
    const piece = rest.slice(0, at).trim();
    if (piece) out.push(piece);
    rest = rest.slice(at).trim();
  }
  return out;
}

/** A short, stable key for a piece of text (not for security: only to name stored audio). */
export function textKey(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36) + text.length.toString(36);
}
