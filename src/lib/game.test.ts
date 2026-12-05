import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ACHIEVEMENTS,
  candidateWords,
  levelFor,
  makeRound,
  makeTypeRound,
  seeded,
} from './game.ts';

const card = (id: number, text: string, extra: Partial<{ keywords: string; question: string }> = {}) => ({
  id,
  text,
  keywords: extra.keywords ?? '',
  question: extra.question ?? '',
  label: `Page ${id}`,
  subject_title: 'Bio',
  kind: 'image' as const,
  uri: `file:///p${id}.jpg`,
});

const P1 = 'الميتوكوندريا مصنع الطاقة في الخلية وتنتج جزيئات الطاقة عبر التنفس الخلوي.';
const P2 = 'النواة تحتوي المادة الوراثية وتتحكم في نشاط الخلية.';

test('levels grow quadratically', () => {
  assert.equal(levelFor(0).level, 1);
  assert.equal(levelFor(50).level, 2);
  assert.equal(levelFor(200).level, 3);
  assert.equal(levelFor(125).progress, 0.5);
});

test('candidate words skip short and stop words, keep Arabic', () => {
  const w = candidateWords('الميتوكوندريا هي مصنع الطاقة في الخلية').map((x) => x.word);
  assert.deepEqual(w, ['الميتوكوندريا', 'مصنع', 'الطاقة', 'الخلية']);
});

test('typed round hides 1–3 words and rebuilds the passage', () => {
  for (let seed = 1; seed < 25; seed++) {
    const r = makeTypeRound(card(1, P1), seeded(seed));
    assert.ok(r);
    const n = r.answer.split(/\s+/).length;
    assert.ok(n >= 1 && n <= 3, r.answer);
    assert.equal(r.before + r.answer + r.after, P1);
  }
});

test('type round handles key words wrapped in quotes or brackets', () => {
  const texts = ['قال المعلم «الضوئي»', 'The cell has a (nucleus)', '«البناء» الضوئي في الخلايا النباتية الخضراء'];
  for (const text of texts) {
    for (let seed = 1; seed < 40; seed++) {
      const r = makeTypeRound(card(1, text), seeded(seed));
      assert.ok(r);
      assert.equal(r.before + r.answer + r.after, text);
      // The blank is the word itself, never the punctuation around it.
      assert.match(r.answer, /^[\p{L}\p{N}]/u);
      assert.match(r.answer, /[\p{L}\p{N}\p{M}]$/u);
    }
  }
});

test('achievements unlock from stats', () => {
  const stats = { xp: 900, studied: 12, reviews: 3, mastered: 0, games: 1, perfectGames: 0, streak: 3 };
  const unlocked = ACHIEVEMENTS.filter((a) => a.test(stats)).map((a) => a.id);
  assert.deepEqual(unlocked, ['first_page', 'ten_pages', 'streak3', 'first_game', 'level5']);
});

const qa = (id: number, question: string, answer: string) => ({ ...card(id, answer, { question }), qa: 1 });
const Q1 = qa(11, 'وش وظيفة الميتوكوندريا؟', 'إنتاج الطاقة');
const Q3 = qa(13, 'وش يسوي البلاستيد الأخضر؟', 'البناء الضوئي في الخلايا النباتية وتخزين النشا');

test('finish it: shows the opening words and asks for the rest, less each stage', async () => {
  const { makeFinishRound, finishShare } = await import('./game.ts');
  const card = { id: 1, text: 'اللهم إني أسألك علمًا نافعًا ورزقًا طيبًا وعملًا متقبلًا يا رب العالمين', keywords: '', question: '', label: '', subject_title: 'أدعية', kind: 'text' as const, uri: '' };
  const first = makeFinishRound(card, 0)!;
  assert.equal(first.finish, true);
  assert.equal(`${first.before}${first.answer}`, card.text);
  assert.equal(first.before.trim().split(' ').length, 5); // 40% of 12 words
  const later = makeFinishRound(card, 5)!;
  assert.equal(later.before.trim().split(' ').length, 1);
  assert.ok(finishShare(0) > finishShare(1) && finishShare(1) > finishShare(2) && finishShare(2) > finishShare(3));
  assert.equal(makeFinishRound({ ...card, text: 'قصير جدا' }, 0), null);
});

test('first-letter hint shows one placeholder per word of the passage', async () => {
  const { ladderHint } = await import('./game.ts');
  const passage = Array.from({ length: 26 }, (_, i) => `كلمة${i}`).join(' ');
  const hint = ladderHint('كلمة5 كلمة6', 1, passage);
  assert.equal(hint.split(' ').length, 26);
  assert.ok(hint.endsWith('___'));
});

test('hint ladder: first letter, then first word, then the answer; points drop each step', async () => {
  const { ladderHint, ladderPoints, makeLadderRound, LADDER_STEPS } = await import('./game.ts');
  assert.equal(LADDER_STEPS, 3);
  assert.equal(ladderHint('التنفس الخلوي', 1), 'الت… ___');
  assert.equal(ladderHint('التنفس الخلوي', 2), 'التنفس ___');
  assert.equal(ladderHint('التنفس الخلوي', 3), 'التنفس الخلوي');
  // A single word never shows whole before the last step.
  assert.equal(ladderHint('الطاقة', 2), 'الط…');
  assert.equal(ladderHint('energy', 1), 'e…');
  assert.deepEqual([0, 1, 2, 3].map(ladderPoints), [10, 6, 3, 0]);

  const r = makeLadderRound(card(1, P1), seeded(4));
  assert.ok(r && r.ladder && r.type === 'type');
  assert.equal(r.before + r.answer + r.after, P1);
  const q = makeLadderRound(Q1, seeded(4));
  assert.ok(q && q.ladder);
  assert.equal(q.answer, 'إنتاج الطاقة');
  assert.equal(q.prompt, 'وش وظيفة الميتوكوندريا؟');
  const long = makeLadderRound(Q3, seeded(4));
  assert.ok(long && long.ladder && long.prompt === 'وش يسوي البلاستيد الأخضر؟');
});

test('makeRound always builds a hint-ladder round, with the question on question cards', () => {
  for (let seed = 1; seed < 10; seed++) {
    const r = makeRound(card(1, P2), seeded(seed));
    assert.ok(r && r.type === 'type' && r.ladder);
    const q = makeRound(Q3, seeded(seed));
    assert.ok(q && q.ladder && q.prompt === 'وش يسوي البلاستيد الأخضر؟');
  }
  // Too short to test: no round, the part is counted as studied.
  assert.equal(makeRound(card(1, 'قصير'), seeded(1)), null);
});
