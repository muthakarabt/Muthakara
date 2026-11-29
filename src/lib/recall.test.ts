import assert from 'node:assert/strict';
import { test } from 'node:test';

import { firstLetters, gradeFromPercent, nextLevel, scoreRecall, splitIntoLines } from './recall.ts';

const VERSE = 'الحمد لله رب العالمين';

test('identical line scores 100, diacritics and hamza forms are forgiven', () => {
  assert.equal(scoreRecall('الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ', VERSE).percent, 100);
  assert.equal(scoreRecall('إن الإنسان', 'ان الانسان').percent, 100);
});

test('percent means words got out of words in the line', () => {
  const r = scoreRecall('الحمد لله العالمين', VERSE);
  assert.equal(r.matched, 3);
  assert.equal(r.total, 4);
  assert.equal(r.percent, 75);
  assert.deepEqual(
    r.tokens.map((t) => t.status),
    ['right', 'right', 'missing', 'right'],
  );
});

test('a wrong word is reported with what was expected', () => {
  const r = scoreRecall('الحمد لله رب الناس', VERSE);
  assert.equal(r.percent, 75);
  const wrong = r.tokens.find((t) => t.status === 'wrong');
  assert.equal(wrong?.text, 'الناس');
  assert.equal(wrong?.expected, 'العالمين');
});

test('extra words lower the score so typing everything is not 100%', () => {
  const r = scoreRecall('الحمد لله رب العالمين والصلاة والسلام على النبي', VERSE);
  assert.equal(r.matched, 4);
  assert.equal(r.extra, 4);
  assert.equal(r.percent, 50);
});

test('verbatim: changed grammatical ending is a mistake (half credit, shown as near)', () => {
  const r = scoreRecall('يحرص المستهلكون على الجودة', 'يحرص المستهلكين على الجودة');
  assert.equal(r.tokens[1].status, 'near');
  assert.ok(r.percent < 100);
});

test('meaning: grammatical endings and the article are forgiven', () => {
  assert.equal(scoreRecall('يحرص المستهلكون على الجودة', 'يحرص المستهلكين على الجودة', 'meaning').percent, 100);
  assert.equal(scoreRecall('خلية', 'الخلية', 'meaning').percent, 100);
  assert.equal(scoreRecall('the cells divide', 'the cell divides', 'meaning').percent, 100);
});

test('word order matters', () => {
  assert.ok(scoreRecall('العالمين رب لله الحمد', VERSE).percent <= 25);
});

test('empty answer scores 0', () => {
  assert.equal(scoreRecall('', VERSE).percent, 0);
  assert.equal(scoreRecall('', VERSE).tokens.length, 4);
});

test('levels: pass moves up, a poor score steps back, recall pass is learnt', () => {
  assert.deepEqual(nextLevel('copy', 95), { level: 'hint', learnt: false });
  assert.deepEqual(nextLevel('hint', 80), { level: 'hint', learnt: false });
  assert.deepEqual(nextLevel('recall', 40), { level: 'hint', learnt: false });
  assert.deepEqual(nextLevel('recall', 92), { level: 'recall', learnt: true });
  assert.deepEqual(nextLevel('copy', 10), { level: 'copy', learnt: false });
});

test('grade from percent', () => {
  assert.equal(gradeFromPercent(100), 'good');
  assert.equal(gradeFromPercent(75), 'hard');
  assert.equal(gradeFromPercent(30), 'again');
});

test('first letters hint', () => {
  assert.equal(firstLetters('الحمد لله'), 'ا… ل…');
  assert.equal(firstLetters('"Hello" world'), '"H… w…');
});

test('splitIntoLines breaks at punctuation and caps line length', () => {
  const lines = splitIntoLines('قال: العلم نور، والجهل ظلام. ' + 'كلمة '.repeat(30));
  assert.ok(lines.every((l) => l.split(' ').length <= 12));
  assert.equal(lines[0], 'قال: العلم نور، والجهل ظلام.');
});
