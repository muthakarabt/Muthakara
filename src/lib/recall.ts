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

/**
 * First letter of each word followed by dots: the hint shown at the middle level.
 * Arabic words keep their article (ال، وال، بال، فال، كال، لل) plus one letter,
 * otherwise most hints would be a bare "ا".
 */
export function firstLetters(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const letters = [...w];
      const first = letters.findIndex((c) => /[\p{L}\p{N}]/u.test(c));
      if (first < 0) return w;
      const bare = letters.slice(first).join('').replace(/[\u064b-\u0652\u0670\u0640]/g, '');
      const article = bare.match(/^(?:[وفبك]?ال|لل)(?=\p{L})/u)?.[0] ?? '';
      // Never give the whole word away.
      const keep = [...article].length + 1 < [...bare].length ? [...article].length + 1 : 1;
      return letters.slice(0, first).join('') + [...bare].slice(0, keep).join('') + '…';
    })
    .join(' ');
}

/** The three levels of a line: copy it while visible, type it from first letters, type it from memory. */
export type Level = 'copy' | 'hint' | 'recall';
export const LEVELS: readonly Level[] = ['copy', 'hint', 'recall'];

/** Default score needed to move up a level, and to count a line as learnt at the 'recall' level. */
export const PASS = 90;

/** Default mastery bar per mode: word-for-word texts need more than definitions. Each subject can change it. */
export const DEFAULT_PASS: Record<RecallMode, number> = { verbatim: 90, meaning: 80 };

export function nextLevel(level: Level, percent: number, pass = PASS): { level: Level; learnt: boolean } {
  const idx = LEVELS.indexOf(level);
  if (percent >= pass) {
    if (level === 'recall') return { level, learnt: true };
    return { level: LEVELS[idx + 1], learnt: false };
  }
  // Under 60% means the line is not there yet: step back one level (not below copy).
  if (percent < 60 && idx > 0) return { level: LEVELS[idx - 1], learnt: false };
  return { level, learnt: false };
}

/** Self-grade for spaced repetition, taken from the score instead of asking the student. */
export function gradeFromPercent(percent: number, pass = PASS): 'good' | 'hard' | 'again' {
  if (percent >= pass) return 'good';
  if (percent >= pass - 20) return 'hard';
  return 'again';
}

/** A review's grade from its final score; a part looked at before answering is "hard" at best. */
export function reviewGrade(percent: number, pass: number, looked: boolean): 'good' | 'hard' | 'again' {
  const g = gradeFromPercent(percent, pass);
  return looked && g === 'good' ? 'hard' : g;
}

/**
 * In 'meaning' mode a score in this band is unclear enough that Claude is asked whether the meaning is right.
 * Below it the answer is clearly off; at or above the pass bar it is clearly fine. Nothing is sent otherwise.
 */
export const GRAY_ZONE_FLOOR = 40;

export function needsMeaningCheck(
  mode: RecallMode,
  percent: number,
  pass = DEFAULT_PASS.meaning,
  spoken = false,
): boolean {
  if (mode !== 'meaning') return false;
  // A spoken answer is graded by meaning: speech recognition spells words its own way,
  // so the word score alone can't be trusted unless it is already full.
  if (spoken) return percent < 100;
  return percent >= GRAY_ZONE_FLOOR && percent < pass;
}

/**
 * The score that counts after Claude's meaning check. Claude can raise a gray-zone score
 * (never above 100) but never lower it below what the words already earned, and an answer
 * it calls correct reaches the pass bar.
 */
export function combinedPercent(local: number, ai: { correct: boolean; percent: number } | null, pass: number): number {
  if (!ai) return local;
  const raised = Math.max(local, Math.min(100, ai.percent));
  return ai.correct ? Math.max(raised, pass) : Math.min(raised, pass - 1);
}

/**
 * Splits a passage into short lines to type. A line never runs across a sentence end;
 * a long sentence is broken at its commas/colons, then into even pieces of at most `maxWords`.
 * A sentence of one or two words is joined to the next so no line is trivial.
 */
export function splitIntoLines(text: string, maxWords = 12): string[] {
  const sentences = text
    .replace(/\r/g, '')
    .split(/\n+|(?<=[.!?؟])\s+/u)
    .map((x) => x.trim())
    .filter(Boolean);
  const wordsOf = (x: string) => x.split(/\s+/).filter(Boolean);
  const evenPieces = (w: string[]) => {
    const pieces = Math.ceil(w.length / maxWords);
    const size = Math.ceil(w.length / pieces);
    const out: string[] = [];
    for (let k = 0; k < w.length; k += size) out.push(w.slice(k, k + size).join(' '));
    return out;
  };
  const lines: string[] = [];
  let carry = '';
  for (const raw of sentences) {
    const sentence = carry ? `${carry} ${raw}` : raw;
    carry = '';
    const w = wordsOf(sentence);
    if (w.length <= 2 && raw !== sentences[sentences.length - 1]) {
      carry = sentence;
      continue;
    }
    if (w.length <= maxWords) {
      lines.push(sentence);
      continue;
    }
    // Long sentence: group its clauses up to maxWords, cutting a clause that is itself too long.
    let current: string[] = [];
    for (const clause of sentence.split(/(?<=[،,;؛:])\s+/u)) {
      const cw = wordsOf(clause);
      if (cw.length > maxWords) {
        if (current.length) lines.push(current.join(' '));
        current = [];
        lines.push(...evenPieces(cw));
        continue;
      }
      if (current.length + cw.length > maxWords) {
        lines.push(current.join(' '));
        current = [];
      }
      current.push(...cw);
    }
    if (current.length) lines.push(current.join(' '));
  }
  if (carry) lines.push(carry);
  return lines;
}
