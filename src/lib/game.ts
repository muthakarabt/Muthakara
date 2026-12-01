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
  kind: 'image' | 'pdf' | 'text';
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

// Fill the gap (multiple choice)

export type ClozeRound = {
  type: 'cloze';
  cardId: number;
  subject: string;
  /** The question on a question card; the blank is in its answer. */
  prompt?: string;
  before: string;
  after: string;
  answer: string;
  options: string[];
};

export function makeCloze(card: PlayCard, pool: readonly PlayCard[], rng: Rng = Math.random): ClozeRound | null {
  const text = passageOf(card);
  const candidates = candidateWords(text);
  if (candidates.length < 2) return null; // a single word leaves no context to recall from
  const pick = pickKeyWord(candidates, rng);

  const seen = new Set([pick.word.toLowerCase()]);
  const distractors: string[] = [];
  const others = shuffle(
    pool.filter((p) => p.id !== card.id).flatMap((p) => candidateWords(passageOf(p)).map((c) => c.word)),
    rng,
  );
  const sameText = shuffle(candidates.map((c) => c.word), rng);
  for (const w of [...others, ...sameText]) {
    if (distractors.length === 3) break;
    const key = w.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    distractors.push(w);
  }
  if (distractors.length < 1) return null;

  return {
    type: 'cloze',
    cardId: card.id,
    subject: card.subject_title,
    before: text.slice(0, pick.index),
    after: text.slice(pick.index + pick.word.length),
    answer: pick.word,
    options: shuffle([pick.word, ...distractors], rng),
  };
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
  const start = all.findIndex((w) => w.index >= pick.index);
  const extra = all.length >= 12 ? Math.floor(rng() * 3) : 0; // 0–2 extra words
  const end = Math.min(all.length - 1, start + extra);
  const from = all[start].index;
  const lastWord = all[end].word.replace(/[.,،؛;:!?؟]+$/u, '');
  const to = all[end].index + lastWord.length;
  return {
    type: 'type',
    cardId: card.id,
    subject: card.subject_title,
    before: text.slice(0, from),
    after: text.slice(to),
    answer: text.slice(from, to),
  };
}

// Put the words in order

export type OrderRound = {
  type: 'order';
  cardId: number;
  subject: string;
  prompt?: string;
  /** The words in the right order. */
  answer: string[];
  /** Indexes into `answer`, shuffled. */
  shuffled: number[];
};

export function makeOrderRound(card: PlayCard, rng: Rng = Math.random, maxWords = 9): OrderRound | null {
  const all = passageOf(card).split(/\s+/).filter(Boolean);
  if (all.length < 3) return null;
  let start = 0;
  if (all.length > maxWords) {
    // Prefer starting right after a sentence end so the piece makes sense on its own.
    const starts = [0, ...all.flatMap((w, i) => (/[.!?؟؛]$/u.test(w) && i + 1 < all.length - 2 ? [i + 1] : []))].filter(
      (i) => i <= all.length - 3,
    );
    start = starts[Math.floor(rng() * starts.length)];
  }
  const answer = all.slice(start, start + maxWords);
  let shuffled = shuffle(
    answer.map((_, i) => i),
    rng,
  );
  // Never hand over the answer already solved.
  if (shuffled.every((v, i) => v === i)) shuffled = [...shuffled.slice(1), shuffled[0]];
  return { type: 'order', cardId: card.id, subject: card.subject_title, answer, shuffled };
}

/** Share of words in the right place. */
export function orderScore(answer: readonly string[], attempt: readonly string[]): number {
  if (!answer.length) return 0;
  return answer.filter((w, i) => attempt[i] === w).length / answer.length;
}

// Match the pairs

export type MatchCard = {
  key: string;
  pairId: number;
  side: 'prompt' | 'answer';
  text: string;
  imageUri?: string;
};

export type MatchRound = { type: 'match'; prompts: MatchCard[]; answers: MatchCard[] };

function clip(text: string, max = 70): string {
  const t = text.trim().replace(/\s+/g, ' ');
  return [...t].length > max ? [...t].slice(0, max - 1).join('') + '…' : t;
}

/**
 * Pairs the start of each passage with its ending (or a question with its notes).
 * Needs at least two cards; prompts and answers are shuffled independently.
 */
export function makeMatch(pool: readonly PlayCard[], size = 4, rng: Rng = Math.random): MatchRound | null {
  const usable = shuffle(
    pool.filter((p) => isQa(p) || passageOf(p).split(/\s+/).length >= 4 || (p.question.trim() && p.keywords.trim())),
    rng,
  ).slice(0, size);
  if (usable.length < 2) return null;
  const prompts: MatchCard[] = [];
  const answers: MatchCard[] = [];
  for (const p of usable) {
    if (isQa(p)) {
      prompts.push({ key: `q${p.id}`, pairId: p.id, side: 'prompt', text: clip(p.question) });
      answers.push({ key: `a${p.id}`, pairId: p.id, side: 'answer', text: clip(p.text) });
      continue;
    }
    if (!p.text.trim() && p.question.trim() && p.keywords.trim()) {
      prompts.push({ key: `q${p.id}`, pairId: p.id, side: 'prompt', text: clip(p.question) });
      answers.push({ key: `a${p.id}`, pairId: p.id, side: 'answer', text: clip(p.keywords) });
      continue;
    }
    const w = passageOf(p).split(/\s+/);
    const cut = Math.max(2, Math.min(w.length - 2, Math.round(w.length / 2)));
    prompts.push({ key: `q${p.id}`, pairId: p.id, side: 'prompt', text: clip(w.slice(0, cut).join(' ')) + ' …' });
    answers.push({ key: `a${p.id}`, pairId: p.id, side: 'answer', text: '… ' + clip(w.slice(cut).join(' ')) });
  }
  return { type: 'match', prompts: shuffle(prompts, rng), answers: shuffle(answers, rng) };
}

// Question cards

/** Pick the right answer to the question among answers of other question cards. */
export type ChoiceRound = {
  type: 'choice';
  cardId: number;
  subject: string;
  prompt: string;
  answer: string;
  options: string[];
};

/** Is this the answer to the question? */
export type TrueFalseRound = {
  type: 'truefalse';
  cardId: number;
  subject: string;
  prompt: string;
  shown: string;
  /** The real answer, shown afterwards. */
  answer: string;
  isTrue: boolean;
};

function otherAnswers(card: PlayCard, pool: readonly PlayCard[], rng: Rng): string[] {
  const own = card.text.trim().replace(/\s+/g, ' ');
  const seen = new Set([own]);
  const out: string[] = [];
  // Same subject first: those answers look most alike.
  const sorted = shuffle(pool.filter((p) => p.id !== card.id && isQa(p)), rng).sort(
    (a, b) => Number(b.subject_title === card.subject_title) - Number(a.subject_title === card.subject_title),
  );
  for (const p of sorted) {
    const t = p.text.trim().replace(/\s+/g, ' ');
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function makeChoice(card: PlayCard, pool: readonly PlayCard[], rng: Rng = Math.random): ChoiceRound | null {
  if (!isQa(card)) return null;
  const others = otherAnswers(card, pool, rng).slice(0, 3);
  if (others.length < 1) return null;
  const answer = card.text.trim().replace(/\s+/g, ' ');
  return {
    type: 'choice',
    cardId: card.id,
    subject: card.subject_title,
    prompt: card.question.trim(),
    answer,
    options: shuffle([answer, ...others], rng),
  };
}

export function makeTrueFalse(card: PlayCard, pool: readonly PlayCard[], rng: Rng = Math.random): TrueFalseRound | null {
  if (!isQa(card)) return null;
  const others = otherAnswers(card, pool, rng);
  if (others.length < 1) return null;
  const answer = card.text.trim().replace(/\s+/g, ' ');
  const isTrue = rng() < 0.5;
  return {
    type: 'truefalse',
    cardId: card.id,
    subject: card.subject_title,
    prompt: card.question.trim(),
    shown: isTrue ? answer : others[0],
    answer,
    isTrue,
  };
}

/** Type the whole answer: only for short answers, long ones are tested in parts. */
export function makeAnswerRound(card: PlayCard): TypeRound | null {
  if (!isQa(card)) return null;
  const answer = card.text.trim().replace(/\s+/g, ' ');
  if (answer.split(' ').length > 4) return null;
  return { type: 'type', cardId: card.id, subject: card.subject_title, prompt: card.question.trim(), before: '', after: '', answer };
}

type QaGame = 'choice' | 'truefalse' | 'answer' | 'cloze' | 'type' | 'order';

/** A question card gets a different kind of question each time. */
export function makeQaRound(
  card: PlayCard,
  pool: readonly PlayCard[],
  game: SingleGame | 'mix',
  rng: Rng = Math.random,
): SingleRound | null {
  const prompt = card.question.trim();
  const answerCard = { ...card, keywords: '' };
  const all: QaGame[] = shuffle(['choice', 'truefalse', 'answer', 'cloze', 'type', 'order'] as QaGame[], rng);
  const order: QaGame[] = game === 'mix' ? all : [game, ...all.filter((g) => g !== game)];
  for (const g of order) {
    let r: SingleRound | null = null;
    if (g === 'choice') r = makeChoice(card, pool, rng);
    else if (g === 'truefalse') r = makeTrueFalse(card, pool, rng);
    else if (g === 'answer') r = makeAnswerRound(card);
    else if (g === 'cloze') r = makeCloze(answerCard, pool.filter((p) => p.id !== card.id), rng);
    else if (g === 'type') r = makeTypeRound(answerCard, rng);
    else r = makeOrderRound(answerCard, rng);
    if (r) return r.type === 'choice' || r.type === 'truefalse' ? r : { ...r, prompt };
  }
  return null;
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
export function ladderHint(answer: string, level: number): string {
  const words = answer.trim().split(/\s+/).filter(Boolean);
  if (!words.length || level <= 0) return '';
  if (level >= LADDER_STEPS) return words.join(' ');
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
  return r ? { ...r, ladder: true } : null;
}

// Choosing a round

export type SingleRound = ClozeRound | TypeRound | OrderRound | ChoiceRound | TrueFalseRound;
export type SingleGame = 'cloze' | 'type' | 'order';

/** Builds one round for a card, trying the requested game first and falling back to any that fits. */
export function makeRound(
  card: PlayCard,
  pool: readonly PlayCard[],
  requested: SingleGame | 'mix' | 'ladder',
  rng: Rng = Math.random,
): SingleRound | null {
  if (requested === 'ladder') {
    const r = makeLadderRound(card, rng);
    if (r) return r;
  }
  const game = requested === 'ladder' ? 'mix' : requested;
  if (isQa(card)) return makeQaRound(card, pool, game, rng);
  const order: SingleGame[] =
    game === 'mix' ? shuffle(['cloze', 'type', 'order'] as SingleGame[], rng) : [game, 'cloze', 'type', 'order'];
  for (const g of order) {
    const r = g === 'cloze' ? makeCloze(card, pool, rng) : g === 'type' ? makeTypeRound(card, rng) : makeOrderRound(card, rng);
    if (r) return r;
  }
  return null;
}
