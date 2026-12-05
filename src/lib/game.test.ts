import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ACHIEVEMENTS, levelFor, makeRound, seeded } from './game.ts';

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

test('hint ladder: first letter, then first word, then the answer; points drop each step', async () => {
  const { ladderHint, ladderPoints, LADDER_STEPS } = await import('./game.ts');
  assert.equal(LADDER_STEPS, 3);
  assert.equal(ladderHint('التنفس الخلوي', 1), 'الت… ___');
  assert.equal(ladderHint('التنفس الخلوي', 2), 'التنفس ___');
  assert.equal(ladderHint('التنفس الخلوي', 3), 'التنفس الخلوي');
  // A single word never shows whole before the last step.
  assert.equal(ladderHint('الطاقة', 2), 'الط…');
  assert.equal(ladderHint('energy', 1), 'e…');
  // A long passage shows a few blanks, not one per word.
  assert.equal(ladderHint(P1, 2), 'الميتوكوندريا ___ ___ ___ ___ ___ …');
  assert.deepEqual([0, 1, 2, 3].map(ladderPoints), [10, 6, 3, 0]);
});

test('hint ladder: the whole text is written from memory, never a fill-the-gap', async () => {
  const { makeLadderRound } = await import('./game.ts');
  const r = makeLadderRound(card(1, P1), seeded(4));
  assert.ok(r && r.ladder && r.type === 'type');
  assert.equal(r.before, '');
  assert.equal(r.after, '');
  assert.equal(r.answer, P1);
  assert.equal(r.prompt, undefined);
  assert.equal(r.mode, 'verbatim');
  assert.equal(makeLadderRound({ ...card(1, P1), subject_mode: 'meaning' }, seeded(4))?.mode, 'meaning');

  // Question cards: the question is asked and the whole answer written, whatever its length.
  const q = makeLadderRound(Q1, seeded(4));
  assert.ok(q && q.ladder);
  assert.equal(q.answer, 'إنتاج الطاقة');
  assert.equal(q.prompt, 'وش وظيفة الميتوكوندريا؟');
  const long = makeLadderRound(Q3, seeded(4));
  assert.ok(long && long.ladder);
  assert.equal(long.answer, Q3.text);
  assert.equal(long.prompt, 'وش يسوي البلاستيد الأخضر؟');
});

test('hint ladder: a long page is tested a few whole sentences at a time', async () => {
  const { makeLadderRound, LADDER_MAX_WORDS } = await import('./game.ts');
  const sentence = (n: number) => `الجملة رقم ${n} فيها كلام مهم عن الخلية والطاقة وتكملة الشرح هنا.`;
  const page = Array.from({ length: 12 }, (_, k) => sentence(k + 1)).join(' ');
  for (let seed = 1; seed < 20; seed++) {
    const r = makeLadderRound(card(1, page), seeded(seed));
    assert.ok(r);
    const words = r.answer.split(' ').length;
    assert.ok(words > 0 && words <= LADDER_MAX_WORDS, `${words}`);
    assert.ok(page.includes(r.answer), r.answer);
    assert.match(r.answer, /^الجملة رقم/);
  }
});

test('hint ladder: more time to write a long text', async () => {
  const { answerSecondsFor } = await import('./game.ts');
  assert.equal(answerSecondsFor('إنتاج الطاقة', 60), 60);
  assert.equal(answerSecondsFor(Array(30).fill('كلمة').join(' '), 60), 120);
  assert.equal(answerSecondsFor(Array(500).fill('كلمة').join(' '), 60), 480);
});

test('makeRound always builds a hint-ladder round, with the question on question cards', () => {
  for (let seed = 1; seed < 10; seed++) {
    const r = makeRound(card(1, P2), seeded(seed));
    assert.ok(r && r.type === 'type' && r.ladder && r.answer === P2);
    const q = makeRound(Q3, seeded(seed));
    assert.ok(q && q.ladder && q.prompt === 'وش يسوي البلاستيد الأخضر؟');
  }
  // Too short to test: no round, the part is counted as studied.
  assert.equal(makeRound(card(1, 'قصير'), seeded(1)), null);
});
