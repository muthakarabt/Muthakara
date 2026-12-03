import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyFix, guessKind, memorizeText, readFixQaReply } from './found-kind.ts';

// The pair from the book that should be memorised, not asked: the author's own dialogue.
const dialogue = {
  question: '«وأطعت الله ونحرت له» هل هذا عبادة؟',
  answer:
    'فلابد أن يقول: نعم» فقل له: نحرت لمخلوق نبي أو جني أو غيرهما هل أشركت في هؤلاء الأشخاص غير الله؟ فلابد أن يقر ويقول: نعم» وهذا ظاهر جداً.',
};
const realQuestion = { question: 'ما هو قانون الطلب؟', answer: 'علاقة عكسية بين السعر والكمية المطلوبة.' };

test('an answer that asks its own questions reads as explanation: ask the student', () => {
  assert.equal(guessKind(dialogue), 'unsure');
});

test('a plain question with its answer stays a question', () => {
  assert.equal(guessKind(realQuestion), 'question');
  assert.equal(guessKind({ question: 'What is demand?', answer: 'The amount buyers want at each price.' }), 'question');
});

test('the AI reply sets the kind and a warning for each pair, in order', () => {
  const out = readFixQaReply(
    [dialogue, realQuestion],
    [
      { question: dialogue.question, answer: dialogue.answer, kind: 'memorize', warning: 'ignored for memorising' },
      { question: ' ما هو قانون الطلب؟ ', answer: realQuestion.answer, kind: 'question', warning: ' قد يُفهم خطأ ' },
    ],
  );
  assert.deepEqual(out, [
    { ...dialogue, kind: 'memorize', warning: '' },
    { ...realQuestion, kind: 'question', warning: 'قد يُفهم خطأ' },
  ]);
});

test('a missing or broken reply keeps the original pair and does not move it', () => {
  const out = readFixQaReply([dialogue, realQuestion], [{ question: '', answer: '', kind: 'poem' }]);
  assert.deepEqual(out, [
    { ...dialogue, kind: 'question', warning: '' },
    { ...realQuestion, kind: 'question', warning: '' },
  ]);
});

test('the AI never replaces the kind the student already chose', () => {
  const chosen = { ...dialogue, kind: 'memorize' as const, decided: true };
  const fixed = applyFix(chosen, { question: 'q', answer: 'a', kind: 'question', warning: 'w' });
  assert.equal(fixed.kind, 'memorize');
  assert.equal(fixed.warning, '');
  assert.equal(fixed.question, 'q');
  const open = applyFix({ ...dialogue, kind: 'unsure' as const }, { question: 'q', answer: 'a', kind: 'memorize', warning: '' });
  assert.equal(open.kind, 'memorize');
});

test('a passage to memorise keeps the author’s words: question then answer', () => {
  assert.equal(memorizeText(dialogue), `${dialogue.question}\n${dialogue.answer}`);
  assert.equal(memorizeText({ question: '', answer: 'نص' }), 'نص');
});
