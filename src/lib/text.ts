/**
 * Text helpers for Arabic and English passages: splitting a page into short
 * parts, comparing a typed answer with the original, and guessing the language.
 */

const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g; // tashkeel + tatweel

/** Lower-cases and removes the spelling differences people don't care about when answering. */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .replace(DIACRITICS, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** Cleans OCR output: joins broken lines inside a paragraph, keeps blank-line paragraph breaks. */
export function cleanOcrText(raw: string): string {
  const text = raw
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '') // stray direction marks
    .replace(/\r/g, '')
    // Symbols that never appear in study text but OCR invents from specks and shadows.
    .replace(/[|\\[\]{}<>_~^@#$&*`¦§©®¶‹›•·]/g, ' ')
    // Lines that are only stray marks or single letters (page edges, specks).
    .split('\n')
    .filter((line) => !line.trim() || /[\p{L}\p{N}]{2,}/u.test(line))
    .join('\n')
    .split(/\n{2,}/)
    .map((para) =>
      para
        .split(/\s+/)
        // drop stray marks standing alone, keep real punctuation
        .filter((w) => /[\p{L}\p{N}]/u.test(w) || /^[.،,؛;:!?؟%+=-]$/.test(w))
        .join(' ')
        .replace(/\s+([.،,؛;:!?؟])/g, '$1')
        .trim(),
    )
    .filter((para) => para.length > 0)
    .join('\n\n');
  // Arabic text uses the Arabic comma.
  return detectLanguage(text) === 'ar' ? text.replace(/(\S),(?=\s|$)/g, '$1،') : text;
}

const SENTENCE_END = /(?<=[.!?؟؛;:])\s+|\n+/u;

/**
 * Where an objection starts in books written as objection and reply (كشف الشبهات and the like):
 * "فإن قال: …" or "فإن قيل: …", then its answer ("فقل له: …", "فالجواب: …").
 */
const OBJECTION = /(?:^|\s)(?=[فو](?:إن|ان)\s+(?:قال|قالوا|قيل|قلت)(?:\s|:|$))/u;
/** An objection kept with its answer can be long, but not a whole chapter. */
const MAX_OBJECTION_WORDS = 250;

/**
 * Cuts a text into parts of about `maxWords` words at sentence ends. In a book of objections
 * and replies, each "فإن قال: …" stays in one part with its answer, even when that part is
 * longer, so a part never ends at "فإن قال:" with the reply in the next one.
 */
export function splitIntoParts(text: string, maxWords = 30): string[] {
  const blocks = text.split(OBJECTION).map((b) => b.trim()).filter(Boolean);
  if (blocks.length < 2) return splitPlain(text, maxWords);
  const parts: string[] = [];
  blocks.forEach((block, i) => {
    const isObjection = i > 0 || OBJECTION.test(' ' + block);
    if (isObjection && words(block.replace(/\n+/g, ' ')).length <= MAX_OBJECTION_WORDS) parts.push(block.replace(/\s*\n+\s*/g, ' '));
    else parts.push(...splitPlain(block, isObjection ? MAX_OBJECTION_WORDS : maxWords));
  });
  return parts;
}

/**
 * A sentence that waits for what follows: a question ("…هل هذا عبادة؟") waits for its answer,
 * and "فلابد أن يقول:" or "نعم؛" for the rest of the reply. A part never ends there.
 */
const OPEN_END = /[؟?:：;؛]$/u;

/** Words in a passage of about three lines on a phone: longer passages get the repetition steps. */
const LONG_PASSAGE_WORDS = 35;

/** A passage longer than about three lines, to be memorised by repeating it aloud. */
export function isLongPassage(text: string): boolean {
  const t = text.trim();
  return words(t).length > LONG_PASSAGE_WORDS || t.split(/\n+/).filter((l) => l.trim()).length > 3;
}

/**
 * Splits a passage into study parts of roughly `maxWords` words, breaking at
 * sentence ends where possible so each part reads on its own. A connected
 * explanation (a question and its answer, a dialogue) is not cut: the part grows
 * until the thought ends, up to MAX_OBJECTION_WORDS.
 */
function splitPlain(text: string, maxWords: number): string[] {
  const sentences = text
    .split(SENTENCE_END)
    .map((s) => s.trim())
    .filter(Boolean);
  const parts: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length) parts.push(current.join(' '));
    current = [];
  };
  for (const sentence of sentences) {
    const w = words(sentence);
    const size = words(current.join(' ')).length;
    const open = current.length > 0 && OPEN_END.test(current[current.length - 1]);
    if (w.length > maxWords && !(open && size + w.length <= MAX_OBJECTION_WORDS)) {
      // A very long sentence: cut it into even pieces.
      flush();
      const pieces = Math.ceil(w.length / maxWords);
      const piece = Math.ceil(w.length / pieces);
      for (let i = 0; i < w.length; i += piece) parts.push(w.slice(i, i + piece).join(' '));
      continue;
    }
    if (size + w.length > (open ? MAX_OBJECTION_WORDS : maxWords)) flush();
    current.push(sentence);
  }
  flush();
  return parts;
}

/** Edit distance between two strings (by character). */
export function levenshtein(a: string, b: string): number {
  const A = [...a];
  const B = [...b];
  if (!A.length) return B.length;
  if (!B.length) return A.length;
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[B.length];
}

/** 1 = identical after normalising, 0 = nothing in common. */
export function similarity(answer: string, expected: string): number {
  const a = normalize(answer);
  const b = normalize(expected);
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const charScore = 1 - levenshtein(a, b) / Math.max([...a].length, [...b].length);
  // Word overlap rewards the right words in a slightly different order, but extra
  // words count against it so pasting a whole paragraph is not "correct".
  const wa = words(a);
  const wb = words(b);
  const setA = new Set(wa);
  const setB = new Set(wb);
  const recall = wb.filter((w) => setA.has(w)).length / wb.length;
  const precision = wa.filter((w) => setB.has(w)).length / wa.length;
  const f1 = recall + precision > 0 ? (2 * recall * precision) / (recall + precision) : 0;
  return Math.max(charScore, f1 * 0.95);
}

export type Verdict = 'correct' | 'close' | 'wrong';

export function judge(answer: string, expected: string): Verdict {
  const score = similarity(answer, expected);
  if (score >= 0.85) return 'correct';
  if (score >= 0.4) return 'close';
  return 'wrong';
}

/** 'ar' when most letters are Arabic, otherwise 'en'. */
export function detectLanguage(text: string): 'ar' | 'en' {
  const arabic = (text.match(/[؀-ۿ]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return arabic >= latin ? 'ar' : 'en';
}
