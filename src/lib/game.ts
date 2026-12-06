/**
 * Points, levels, achievements and the puzzle generators for the memory games.
 * Everything here is pure so it can be unit tested.
 */

import { firstLetters } from './recall.ts';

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
};

export function isQa(card: Pick<PlayCard, 'qa' | 'question' | 'text'>): boolean {
  return card.qa === 1 && !!card.question.trim() && !!card.text.trim();
}

export function passageOf(card: Pick<PlayCard, 'text' | 'keywords'>): string {
  return (card.text.trim() || card.keywords.trim()).replace(/\s+/g, ' ');
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’-]*/gu;
// Very common words make poor blanks.
const STOP = new Set([
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هو', 'هي', 'ثم', 'أو', 'او', 'التي', 'الذي', 'هذا', 'هذه', 'كان', 'أن', 'ان', 'لا', 'ما', 'كل', 'قد', 'لقد', 'وهو', 'وهي', 'ذلك', 'تلك', 'بين', 'عند', 'حتى', 'إذا', 'اذا',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'into', 'its', 'has', 'have', 'not', 'but', 'you', 'your', 'they', 'their', 'which', 'were', 'been', 'will', 'can',
]);

export function candidateWords(text: string): { word: string; index: number }[] {
  const out: { word: string; index: number }[] = [];
  for (const m of text.matchAll(WORD)) {
    const w = m[0];
    if ([...w].length < 3 || STOP.has(w.toLowerCase()) || /^\d+$/.test(w)) continue;
    out.push({ word: w, index: m.index ?? 0 });
  }
  return out;
}

function pickKeyWord(candidates: { word: string; index: number }[], rng: Rng) {
  // Longer words tend to be the key terms; pick among the top three.
  const ranked = shuffle(candidates, rng).sort((a, b) => [...b.word].length - [...a.word].length);
  return ranked[Math.floor(rng() * Math.min(3, ranked.length))];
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
  /** The whole passage the phrase comes from: the first hint shows one placeholder per word of it. */
  passage?: string;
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

/** Hides a short phrase (1–3 words starting at a key word) for the user to type. */
export function makeTypeRound(card: PlayCard, rng: Rng = Math.random): TypeRound | null {
  const text = passageOf(card);
  const candidates = candidateWords(text);
  if (candidates.length < 2) return null;
  const pick = pickKeyWord(candidates, rng);
  // Extend the blank to the following word(s) when the passage is long enough to keep context.
  const all = [...text.matchAll(/\S+/g)].map((m) => ({ word: m[0], index: m.index ?? 0 }));
  // The token that holds the key word. It can start earlier than the word itself
  // when punctuation is attached, e.g. «word» or (word.
  let start = 0;
  while (start + 1 < all.length && all[start + 1].index <= pick.index) start++;
  const extra = all.length >= 12 ? Math.floor(rng() * 3) : 0; // 0–2 extra words
  const end = Math.min(all.length - 1, start + extra);
  const from = pick.index;
  const to =
    end === start
      ? pick.index + pick.word.length
      : all[end].index + all[end].word.replace(/[^\p{L}\p{N}\p{M}]+$/u, '').length;
  return {
    type: 'type',
    cardId: card.id,
    subject: card.subject_title,
    before: text.slice(0, from),
    after: text.slice(to),
    answer: text.slice(from, to),
  };
}

// Question cards

/** Type the whole answer: only for short answers, long ones are tested in parts. */
export function makeAnswerRound(card: PlayCard): TypeRound | null {
  if (!isQa(card)) return null;
  const answer = card.text.trim().replace(/\s+/g, ' ');
  if (answer.split(' ').length > 4) return null;
  return { type: 'type', cardId: card.id, subject: card.subject_title, prompt: card.question.trim(), before: '', after: '', answer };
}

// Hint ladder

/** Hints in the ladder: the first letter, then the first word, then the whole answer. */
export const LADDER_STEPS = 3;

/** Points for a right answer after `hints` hints (the last step shows the answer: no points). */
export function ladderPoints(hints: number): number {
  return [10, 6, 3, 0][Math.min(Math.max(0, hints), LADDER_STEPS)];
}

/**
 * What the ladder shows after `level` hints: 1 = the start of the first word,
 * 2 = the first word (or half of a single word), 3 = the whole answer.
 * Words still hidden are shown as blanks.
 */
export function ladderHint(answer: string, level: number, passage?: string): string {
  const words = answer.trim().split(/\s+/).filter(Boolean);
  if (!words.length || level <= 0) return '';
  if (level >= LADDER_STEPS) return words.join(' ');
  // With the passage: the first letter of its first word, then one dash per remaining word, so the length shows.
  if (level === 1 && passage) {
    const all = passage.trim().split(/\s+/).filter(Boolean);
    if (all.length > 0) return [firstLetters(all[0]), ...all.slice(1).map(() => '___')].join(' ');
  }
  // Every hidden word stays a blank, so the student also sees how many words are missing.
  const blanks = words.slice(1).map(() => '___');
  if (level === 1) return [firstLetters(words[0]), ...blanks].join(' ');
  if (words.length > 1) return [words[0], ...blanks].join(' ');
  // A single word: show its first half, never the whole word.
  const letters = [...words[0]];
  const keep = Math.max(1, Math.min(letters.length - 1, Math.ceil(letters.length / 2)));
  return `${letters.slice(0, keep).join('')}…`;
}

/** A typed round with the hint ladder: the whole answer on a question card, a missing phrase otherwise. */
export function makeLadderRound(card: PlayCard, rng: Rng = Math.random): TypeRound | null {
  if (isQa(card)) {
    const whole = makeAnswerRound(card);
    if (whole) return { ...whole, ladder: true };
    const part = makeTypeRound({ ...card, keywords: '' }, rng);
    return part ? { ...part, prompt: card.question.trim(), ladder: true } : null;
  }
  const r = makeTypeRound(card, rng);
  return r ? { ...r, ladder: true, passage: passageOf(card) } : null;
}

// Choosing a round

/** The only kind of round left: typed from memory, with the hint ladder or (exam cram) "finish it". */
export type SingleRound = TypeRound;

/** Builds the hint-ladder round for a card, or null when the passage is too short to test. */
export function makeRound(card: PlayCard, rng: Rng = Math.random): SingleRound | null {
  return makeLadderRound(card, rng);
}
