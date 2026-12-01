/**
 * Spots text that came out as nonsense: some Arabic PDFs carry a hidden text layer
 * whose font maps the letters to the wrong characters, so copying it gives
 * "gLY8 Jq ,..!>&0 Jq %1!b" instead of Arabic. Such pages are read again as pictures.
 *
 * The same check runs in public/ocr-pipeline.js (plain JavaScript, served as is):
 * keep the two in step.
 */

const EDGE_PUNCT = /^[\s.,،؛;:!?؟()[\]{}«»"'“”‘’\-–—…*•·]+|[\s.,،؛;:!?؟()[\]{}«»"'“”‘’\-–—…*•·]+$/g;
const ARABIC_WORD = /^[ء-غف-يٮ-ۓەۺ-ۿـً-ٰٟ]+$/;
const LATIN_WORD = /^[A-Za-z]+(?:['’-][A-Za-z]+)*$/;
const NUMBER = /^[0-9٠-٩۰-۹]+(?:[.,/:-][0-9٠-٩۰-۹]+)*%?$/;

/** A word that reads like a word: one script, no symbols inside, no "gLY"-style case mix. */
function isCleanWord(token: string): boolean {
  const t = token.replace(EDGE_PUNCT, '');
  if (!t) return true; // punctuation on its own
  if (ARABIC_WORD.test(t) || NUMBER.test(t)) return true;
  if (!LATIN_WORD.test(t)) return false;
  if (t.length === 1) return /^[aAI]$/.test(t);
  // Real words are lower case, Capitalised or ALL CAPS; "gLY", "AGQh" are not.
  return /^[a-z'’-]+$/.test(t) || /^[A-Z][a-z'’-]+$/.test(t) || /^[A-Z'’-]+$/.test(t);
}

/** Share of words that read like words, 0..1 (1 for empty text). */
export function cleanShare(text: string): number {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 1;
  return tokens.filter(isCleanWord).length / tokens.length;
}

/** True when the text is mostly nonsense characters rather than words. */
export function looksGarbled(text: string): boolean {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length < 4) return false;
  return cleanShare(text) < 0.6;
}
