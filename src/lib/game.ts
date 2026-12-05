/**
 * Points, levels, achievements and the puzzle generators for the memory games.
 * Everything here is pure so it can be unit tested.
 */

import { firstLetters, splitIntoLines, type RecallMode } from './recall.ts';

export const XP = {
  study: 10,
  testCorrect: 5,
  reviewGood: 8,
  reviewHard: 5,
  reviewAgain: 2,
  gameCorrect: 5,
  gamePerfectBonus: 15,
} as const;

/** Level n starts at 50·(n−1)² XP: 0, 50, 200, 450, 800 … */
export function levelFor(xp: number): { level: number; current: number; next: number; progress: number } {
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
  const current = 50 * (level - 1) ** 2;
  const next = 50 * level ** 2;
  return { level, current, next, progress: (xp - current) / (next - current) };
}

export type AchievementId =
  | 'first_page'
  | 'ten_pages'
  | 'fifty_pages'
  | 'streak3'
  | 'streak7'
  | 'streak30'
  | 'reviews25'
  | 'reviews100'
  | 'first_game'
  | 'perfect_game'
  | 'mastered10'
  | 'level5';

export type StatsLike = {
  xp: number;
  studied: number;
  reviews: number;
  mastered: number;
  games: number;
  perfectGames: number;
  streak: number;
};

export const ACHIEVEMENTS: { id: AchievementId; icon: string; test: (s: StatsLike) => boolean }[] = [
  { id: 'first_page', icon: 'leaf-outline', test: (s) => s.studied >= 1 },
  { id: 'ten_pages', icon: 'book-outline', test: (s) => s.studied >= 10 },
  { id: 'fifty_pages', icon: 'library-outline', test: (s) => s.studied >= 50 },
  { id: 'streak3', icon: 'flame-outline', test: (s) => s.streak >= 3 },
  { id: 'streak7', icon: 'flash-outline', test: (s) => s.streak >= 7 },
  { id: 'streak30', icon: 'trophy-outline', test: (s) => s.streak >= 30 },
  { id: 'reviews25', icon: 'repeat-outline', test: (s) => s.reviews >= 25 },
  { id: 'reviews100', icon: 'bulb-outline', test: (s) => s.reviews >= 100 },
  { id: 'first_game', icon: 'game-controller-outline', test: (s) => s.games >= 1 },
  { id: 'perfect_game', icon: 'locate-outline', test: (s) => s.perfectGames >= 1 },
  { id: 'mastered10', icon: 'diamond-outline', test: (s) => s.mastered >= 10 },
  { id: 'level5', icon: 'ribbon-outline', test: (s) => levelFor(s.xp).level >= 5 },
];

// ---------- randomness ----------

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Deterministic RNG for tests. */
export function seeded(seed: number): Rng {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 1_000_000) / 1_000_000;
  };
}

// ---------- puzzles ----------

/** Anything that can be played: its passage, or the user's own notes when there is no passage. */
export type PlayCard = {
  id: number;
  text: string;
  keywords: string;
  question: string;
  label: string;
  subject_title: string;
  kind: 'image' | 'pdf' | 'text' | 'read';
  uri: string;
  /** 1 = question card: `question` is asked, `text` is the answer. */
  qa?: number;
  /** The subject's checking mode ("verbatim" or "meaning"); word for word when missing. */
  subject_mode?: string;
};

export function isQa(card: Pick<PlayCard, 'qa' | 'question' | 'text'>): boolean {
  return card.qa === 1 && !!card.question.trim() && !!card.text.trim();
}

export function passageOf(card: Pick<PlayCard, 'text' | 'keywords'>): string {
  return (card.text.trim() || card.keywords.trim()).replace(/\s+/g, ' ');
}

// Write it from memory (typed answer)

export type TypeRound = {
  type: 'type';
  cardId: number;
  subject: string;
  prompt?: string;
  before: string;
  after: string;
  answer: string;
  /** "Finish it": only the opening words are shown and the rest is typed word for word. */
  finish?: boolean;
  /** Hint ladder: the student may ask for hints, and each one lowers the points. */
  ladder?: boolean;
  /** How a long answer is checked: word for word, or by meaning. */
  mode?: RecallMode;
};

/**
 * How much of a passage "Finish it" shows, by the page's review stage: a little less each
 * time it is remembered, down to a tenth (at least the first word).
 */
export function finishShare(stage: number): number {
  return [0.4, 0.3, 0.2][Math.max(0, stage)] ?? 0.1;
}

/** Shows the opening words of a passage; the student types the rest from memory. */
export function makeFinishRound(card: PlayCard, stage: number): TypeRound | null {
  const words = passageOf(card).split(' ').filter(Boolean);
  if (words.length < 4) return null;
  const shown = Math.min(words.length - 2, Math.max(1, Math.round(words.length * finishShare(stage))));
  return {
    type: 'type',
    finish: true,
    cardId: card.id,
    subject: card.subject_title,
    before: `${words.slice(0, shown).join(' ')} `,
    after: '',
    answer: words.slice(shown).join(' '),
  };
}

// Question cards

// Hint ladder

/** Hints in the ladder: the first letter, then the first word, then the whole answer. */
export const LADDER_STEPS = 3;

/** Blanks shown for hidden words in a hint before "…" takes over. */
const MAX_BLANKS = 5;

/** Points for a right answer after `hints` hints (the last step shows the answer: no points). */
export function ladderPoints(hints: number): number {
  return [10, 6, 3, 0][Math.min(Math.max(0, hints), LADDER_STEPS)];
}

/**
 * What the ladder shows after `level` hints: 1 = the start of the first word,
 * 2 = the first word (or half of a single word), 3 = the whole answer.
 * Words still hidden are shown as blanks.
 */
export function ladderHint(answer: string, level: number): string {
  const words = answer.trim().split(/\s+/).filter(Boolean);
  if (!words.length || level <= 0) return '';
  if (level >= LADDER_STEPS) return words.join(' ');
  // Every hidden word stays a blank, so the student also sees how many words are missing.
  // A long passage shows a few blanks and then "…", not one blank per word.
  const hidden = words.length - 1;
  const blanks = hidden > MAX_BLANKS ? [...Array(MAX_BLANKS).fill('___'), '…'] : Array(hidden).fill('___');
  if (level === 1) return [firstLetters(words[0]), ...blanks].join(' ');
  if (words.length > 1) return [words[0], ...blanks].join(' ');
  // A single word: show its first half, never the whole word.
  const letters = [...words[0]];
  const keep = Math.max(1, Math.min(letters.length - 1, Math.ceil(letters.length / 2)));
  return `${letters.slice(0, keep).join('')}…`;
}

/** Longest passage typed in one round; a longer page is tested a few sentences at a time. */
export const LADDER_MAX_WORDS = 40;

/**
 * The hint-ladder round: the student looks at the text, it is hidden, and the whole of it is
 * written from memory. A question card asks its question and the whole answer is written.
 * A long page is cut into lines and a run of them (up to LADDER_MAX_WORDS) is picked.
 */
export function makeLadderRound(card: PlayCard, rng: Rng = Math.random): TypeRound | null {
  const qa = isQa(card);
  const source = qa ? card.text.trim().replace(/\s+/g, ' ') : passageOf(card);
  if (!source) return null;
  const words = source.split(' ').filter(Boolean);
  // A question card can have a one-word answer; a passage needs a few words to be worth recalling.
  if (!qa && words.length < 4) return null;
  const answer = words.length <= LADDER_MAX_WORDS ? source : pickSpan(qa ? card.text : card.text.trim() || card.keywords, rng);
  return {
    type: 'type',
    ladder: true,
    cardId: card.id,
    subject: card.subject_title,
    prompt: qa ? card.question.trim() : undefined,
    before: '',
    after: '',
    answer,
    mode: card.subject_mode === 'meaning' ? 'meaning' : 'verbatim',
  };
}

/** A run of whole lines from a long text, together at most LADDER_MAX_WORDS words. */
function pickSpan(text: string, rng: Rng): string {
  const lines = splitIntoLines(text, 15);
  const count = (x: string) => x.split(/\s+/).filter(Boolean).length;
  const start = Math.floor(rng() * lines.length);
  const picked = [lines[start]];
  let total = count(lines[start]);
  for (let k = start + 1; k < lines.length && total + count(lines[k]) <= LADDER_MAX_WORDS; k++) {
    picked.push(lines[k]);
    total += count(lines[k]);
  }
  return picked.join(' ').replace(/\s+/g, ' ').trim();
}

/** Seconds to write the answer: the usual time, more for a long text (about 4 seconds a word, up to 8 minutes). */
export function answerSecondsFor(answer: string, base: number): number {
  const words = answer.split(/\s+/).filter(Boolean).length;
  return Math.max(base, Math.min(words * 4, 480));
}

// Choosing a round

/** The only kind of round left: typed from memory, with the hint ladder or (exam cram) "finish it". */
export type SingleRound = TypeRound;

/** Builds the hint-ladder round for a card, or null when the passage is too short to test. */
export function makeRound(card: PlayCard, rng: Rng = Math.random): SingleRound | null {
  return makeLadderRound(card, rng);
}
