import assert from 'node:assert/strict';
import { test } from 'node:test';

import { combinedPercent, firstLetters, gradeFromPercent, needsMeaningCheck, reviewGrade, nextLevel, scoreRecall, splitIntoLines } from './recall.ts';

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
  assert.equal(firstLetters('الحمد لله رب'), 'الح… ل… ر…');
  assert.equal(firstLetters('الكلام هو اللفظ بالوضع'), 'الك… ه… الل… بالو…');
  assert.equal(firstLetters('"Hello" world'), '"H… w…');
});

test('splitIntoLines keeps each sentence on its own line and caps line length', () => {
  const lines = splitIntoLines('الكلام هو اللفظ المركب المفيد بالوضع. وأقسامه ثلاثة: اسم وفعل وحرف جاء لمعنى. ' + 'كلمة '.repeat(30));
  assert.equal(lines[0], 'الكلام هو اللفظ المركب المفيد بالوضع.');
  assert.equal(lines[1], 'وأقسامه ثلاثة: اسم وفعل وحرف جاء لمعنى.');
  assert.ok(lines.every((l) => l.split(' ').length <= 12));
});

test('splitIntoLines breaks a long sentence at its commas', () => {
  const long = 'العلم نور يهدي صاحبه في ظلمات الجهل والحيرة، والعمل به ثمرته التي يجنيها في الدنيا والآخرة معا';
  const lines = splitIntoLines(long);
  assert.equal(lines.length, 2);
  assert.ok(lines[0].endsWith('والحيرة،'));
});

test('splitIntoLines joins a one-word sentence to the next', () => {
  assert.deepEqual(splitIntoLines('نعم. هذا هو الجواب الصحيح.'), ['نعم. هذا هو الجواب الصحيح.']);
});

test('pass bar is adjustable per subject', () => {
  assert.deepEqual(nextLevel('copy', 82, 80), { level: 'hint', learnt: false });
  assert.deepEqual(nextLevel('copy', 82, 90), { level: 'copy', learnt: false });
  assert.equal(gradeFromPercent(82, 80), 'good');
});

test('meaning check only in meaning mode and only in the gray zone', () => {
  assert.equal(needsMeaningCheck('verbatim', 60), false);
  assert.equal(needsMeaningCheck('meaning', 30), false);
  assert.equal(needsMeaningCheck('meaning', 60), true);
  assert.equal(needsMeaningCheck('meaning', 80), false);
});

test('combined score: Claude can lift a gray-zone answer but not sink the words already right', () => {
  assert.equal(combinedPercent(60, null, 80), 60);
  assert.equal(combinedPercent(60, { correct: true, percent: 70 }, 80), 80);
  assert.equal(combinedPercent(60, { correct: false, percent: 30 }, 80), 60);
  assert.equal(combinedPercent(60, { correct: false, percent: 95 }, 80), 79);
});

test('a spoken answer in meaning mode always goes to Claude unless the words are already perfect', () => {
  assert.equal(needsMeaningCheck('meaning', 10, 80, true), true);
  assert.equal(needsMeaningCheck('meaning', 95, 80, true), true);
  assert.equal(needsMeaningCheck('meaning', 100, 80, true), false);
  // Word-for-word texts are still scored on the device only.
  assert.equal(needsMeaningCheck('verbatim', 60, 90, true), false);
});

test('review grade: a part looked at first is "hard" at best', () => {
  assert.equal(reviewGrade(95, 80, false), 'good');
  assert.equal(reviewGrade(95, 80, true), 'hard');
  assert.equal(reviewGrade(70, 80, true), 'hard');
  assert.equal(reviewGrade(30, 80, false), 'again');
});
