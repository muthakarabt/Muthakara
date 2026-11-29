/**
 * Scores a line the student typed from memory against the original, word by word.
 *
 * The percentage has one plain meaning: how many of the original's words the
 * student wrote, in the right order. Extra words lower it too, so typing
 * everything you can think of does not reach 100%.
 *
 * Two modes:
 * - 'verbatim' (Quran, poetry, texts learnt word for word): only diacritics,
 *   hamza forms, ta marbuta/ha, alif maqsura/ya and punctuation are forgiven.
 *   "المستهلكون" for "المستهلكين" is a real mistake here and counts as one.
 * - 'meaning' (definitions, concepts): also forgives grammatical endings,
 *   the article, a leading و/ف/ب/ل and one-letter typos in longer words.
 *
 * Everything here is pure and runs on the device; no network call.
 */
import { levenshtein, normalize } from './text.ts';

export type RecallMode = 'verbatim' | 'meaning';

export type TokenStatus = 'right' | 'near' | 'wrong' | 'missing' | 'extra';

/** One piece of the feedback shown after an attempt. `text` is the student's word, or the original's for 'missing'. */
export type Token = { text: string; status: TokenStatus; expected?: string };

export type RecallResult = {
  /** 0–100, rounded. */
  percent: number;
  /** Original words the student got (a 'near' word counts as half in verbatim, whole in meaning). */
  matched: number;
  /** Number of words in the original. */
  total: number;
  /** Words the student added that are not in the original. */
  extra: number;
  tokens: Token[];
};

const PREFIX = /^(?:و|ف|ب|ل|ك)?(?:ال)?/;
const SUFFIX = /(?:ون|ين|ان|ات|وا|ها|هم|هن|كم|نا|ه|ي)$/;

/** A rough Arabic stem for 'meaning' mode: strips the article, one clitic and a common ending. */
export function looseKey(word: string): string {
  if (!/[؀-ۿ]/.test(word)) return word.replace(/(?:ies|es|s|ed|ing)$/, '');
  let w = word;
  const p = w.replace(PREFIX, '');
  if ([...p].length >= 3) w = p;
  const s = w.replace(SUFFIX, '');
  if ([...s].length >= 3) w = s;
  return w;
}

function split(text: string): { raw: string[]; norm: string[] } {
  const raw = text.split(/\s+/).filter(Boolean);
  const pairs = raw.map((w) => ({ w, n: normalize(w) })).filter((p) => p.n !== '');
  // normalize() may turn "word," into "word" but also "a-b" into "a b"; keep one key per raw word.
  return { raw: pairs.map((p) => p.w), norm: pairs.map((p) => p.n.replace(/\s+/g, '')) };
}

/** How well two normalised words match: 1 = same, 0.5 = near (counts in the score depending on mode), 0 = different. */
function wordMatch(a: string, b: string, mode: RecallMode): 0 | 0.5 | 1 {
  if (a === b) return 1;
  if (mode === 'meaning') {
    if (looseKey(a) === looseKey(b)) return 1;
    const len = Math.max([...a].length, [...b].length);
    if (len >= 5 && levenshtein(a, b) <= 1) return 1;
    return 0;
  }
  // Verbatim: a one-letter slip in a long word is shown as "near" and counts half.
  const len = Math.max([...a].length, [...b].length);
  if (len >= 5 && levenshtein(a, b) === 1) return 0.5;
  return 0;
}

/**
 * Word-level alignment (weighted longest common subsequence), then a score of
 * matched / max(original words, typed words).
 */
export function scoreRecall(typed: string, original: string, mode: RecallMode = 'verbatim'): RecallResult {
  const T = split(typed);
  const O = split(original);
  const n = T.norm.length;
  const m = O.norm.length;
  if (m === 0) return { percent: n === 0 ? 100 : 0, matched: 0, total: 0, extra: n, tokens: T.raw.map((text) => ({ text, status: 'extra' })) };

  // dp[i][j] = best weight aligning T[i..] with O[j..]
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  const w: number[][] = Array.from({ length: n }, (_, i) => O.norm.map((o) => wordMatch(T.norm[i], o, mode)));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const diag = w[i][j] > 0 ? w[i][j] + dp[i + 1][j + 1] : -Infinity;
      dp[i][j] = Math.max(diag, dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const tokens: Token[] = [];
  let matched = 0;
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const s = w[i][j];
    if (s > 0 && dp[i][j] === s + dp[i + 1][j + 1]) {
      matched += s;
      tokens.push({ text: T.raw[i], status: s === 1 ? 'right' : 'near', expected: O.raw[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ text: T.raw[i], status: 'extra' });
      i++;
    } else {
      tokens.push({ text: O.raw[j], status: 'missing' });
      j++;
    }
  }
  for (; i < n; i++) tokens.push({ text: T.raw[i], status: 'extra' });
  for (; j < m; j++) tokens.push({ text: O.raw[j], status: 'missing' });

  // A typed word next to a skipped original word is a wrong word, not one extra plus one missing.
  const merged: Token[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const a = tokens[k];
    const b = tokens[k + 1];
    if (b && ((a.status === 'extra' && b.status === 'missing') || (a.status === 'missing' && b.status === 'extra'))) {
      const typedTok = a.status === 'extra' ? a : b;
      const origTok = a.status === 'missing' ? a : b;
      merged.push({ text: typedTok.text, status: 'wrong', expected: origTok.text });
      k++;
    } else {
      merged.push(a);
    }
  }
  const extra = merged.filter((t) => t.status === 'extra').length;

  const percent = Math.round((100 * matched) / Math.max(m, n));
  return { percent, matched, total: m, extra, tokens: merged };
}

/** First letter of each word followed by dots: the hint shown at the middle level. */
export function firstLetters(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const letters = [...w];
      const first = letters.findIndex((c) => /[\p{L}\p{N}]/u.test(c));
      if (first < 0) return w;
      return letters.slice(0, first + 1).join('') + '…';
    })
    .join(' ');
}

/** The three levels of a line: copy it while visible, type it from first letters, type it from memory. */
export type Level = 'copy' | 'hint' | 'recall';
export const LEVELS: readonly Level[] = ['copy', 'hint', 'recall'];

/** Score needed to move up a level, and to count a line as learnt at the 'recall' level. */
export const PASS = 90;

export function nextLevel(level: Level, percent: number): { level: Level; learnt: boolean } {
  const idx = LEVELS.indexOf(level);
  if (percent >= PASS) {
    if (level === 'recall') return { level, learnt: true };
    return { level: LEVELS[idx + 1], learnt: false };
  }
  // Under 60% means the line is not there yet: step back one level (not below copy).
  if (percent < 60 && idx > 0) return { level: LEVELS[idx - 1], learnt: false };
  return { level, learnt: false };
}

/** Self-grade for spaced repetition, taken from the score instead of asking the student. */
export function gradeFromPercent(percent: number): 'good' | 'hard' | 'again' {
  if (percent >= PASS) return 'good';
  if (percent >= 70) return 'hard';
  return 'again';
}

/** In 'meaning' mode a score in this band is unclear enough that Claude is asked whether the meaning is right. */
export function needsMeaningCheck(mode: RecallMode, percent: number): boolean {
  return mode === 'meaning' && percent >= 40 && percent < 85;
}

/** Splits a passage into short lines to type, breaking at punctuation and capping the length. */
export function splitIntoLines(text: string, maxWords = 12): string[] {
  const chunks = text
    .replace(/\r/g, '')
    .split(/\n+|(?<=[.!?؟؛;:،,])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const lines: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length) lines.push(current.join(' '));
    current = [];
  };
  for (const chunk of chunks) {
    const w = chunk.split(/\s+/).filter(Boolean);
    if (w.length > maxWords) {
      flush();
      const pieces = Math.ceil(w.length / maxWords);
      const size = Math.ceil(w.length / pieces);
      for (let k = 0; k < w.length; k += size) lines.push(w.slice(k, k + size).join(' '));
      continue;
    }
    if (current.length + w.length > maxWords) flush();
    current.push(...w);
  }
  flush();
  return lines;
}
