import assert from 'node:assert/strict';
import { test } from 'node:test';

import { organize } from './organize.ts';

const label = (n: number) => `صفحة ${n}`;

test('headings start lessons and marked questions become cards', () => {
  const pages = [
    `المحاضرة الأولى: العرض والطلب
الطلب هو الكميات التي يرغب المستهلك في شرائها ويقدر على دفع ثمنها عند الأسعار المختلفة.
وينص قانون الطلب على وجود علاقة عكسية بين السعر والكمية المطلوبة.

س1: ما هو قانون الطلب؟
ج: علاقة عكسية بين السعر والكمية المطلوبة.`,
    `المحاضرة الثانية: المرونة
المرونة تقيس مدى استجابة الكمية المطلوبة للتغير في السعر، وتكون مرنة إذا كانت أكبر من واحد.
س2: متى يكون الطلب مرناً؟
ج: إذا كانت المرونة أكبر من واحد.`,
  ];
  const r = organize(pages, label);
  assert.deepEqual(
    r.lessons.map((l) => l.title),
    ['المحاضرة الأولى: العرض والطلب', 'المحاضرة الثانية: المرونة'],
  );
  assert.equal(r.questions.length, 2);
  assert.deepEqual(r.questions[0], {
    question: 'ما هو قانون الطلب؟',
    answer: 'علاقة عكسية بين السعر والكمية المطلوبة.',
    lesson: 'المحاضرة الأولى: العرض والطلب',
    page: 1,
  });
  assert.equal(r.questions[1].lesson, 'المحاضرة الثانية: المرونة');
  assert.equal(r.questions[1].page, 2);
  // Questions are taken out of the lesson text.
  assert.ok(!r.lessons[0].text.includes('س1'));
  assert.ok(r.lessons[0].parts.length >= 1);
});

test('a numbered question line followed by its answer', () => {
  const r = organize(['أسئلة مهمة للاختبار\n1- عرّف السعر التوازني؟\nهو السعر الذي تتساوى عنده الكمية المطلوبة والمعروضة.\n\n2- ما أثر الإحلال؟\nانتقال المستهلك إلى سلعة أرخص.'], label);
  assert.equal(r.questions.length, 2);
  assert.equal(r.questions[0].question, 'عرّف السعر التوازني؟');
  assert.equal(r.questions[1].answer, 'انتقال المستهلك إلى سلعة أرخص.');
});

test('without headings each page is a lesson', () => {
  const long = 'هذا نص طويل بما يكفي ليصبح درساً كاملاً ويقسم إلى أجزاء صغيرة للمذاكرة اليومية.';
  const r = organize([long, long, ''], label);
  assert.deepEqual(
    r.lessons.map((l) => l.title),
    ['صفحة 1', 'صفحة 2'],
  );
});

test('English lecture notes with Q/A', () => {
  const r = organize(
    ['Lecture 4: Cells\nThe mitochondria produce energy for the cell through respiration.\nQ: What do mitochondria do?\nA: They produce energy.'],
    label,
  );
  assert.equal(r.lessons[0].title, 'Lecture 4: Cells');
  assert.deepEqual(r.questions[0], { question: 'What do mitochondria do?', answer: 'They produce energy.', lesson: 'Lecture 4: Cells', page: 1 });
});

test('a question that wraps over lines is taken whole, not cut', () => {
  const r = organize(
    [
      `الدرس الأول: التوحيد
العبادة اسم جامع لكل ما يحبه الله ويرضاه من الأقوال والأعمال.

فإن قال: أنا أطعت الله ونحرت له وسألته وحده
فقل له: إذا ذبحت لمخلوق هل هذا عبادة؟
فلابد أن يقول: نعم، فقل له: فقد أشركت في هذه العبادة غير الله.`,
    ],
    label,
  );
  assert.equal(r.questions.length, 1);
  assert.equal(
    r.questions[0].question,
    'فإن قال: أنا أطعت الله ونحرت له وسألته وحده فقل له: إذا ذبحت لمخلوق هل هذا عبادة؟',
  );
  // The first line of the question is no longer left in the lesson.
  assert.ok(!r.lessons[0].text.includes('ونحرت له'));
});

test('a question line that starts on its own does not take the line before it', () => {
  const r = organize(['أسئلة\nهذا سطر من الشرح بدون نقطة\nما هو التوحيد؟\nإفراد الله بالعبادة.'], label);
  assert.equal(r.questions[0].question, 'ما هو التوحيد؟');
});

test("OCR's stray symbols are dropped from questions and answers", () => {
  const r = organize(['أسئلة\n# © هل الذبح عبادة؟\nنعم © الذبح عبادة #.'], label);
  assert.equal(r.questions[0].question, 'هل الذبح عبادة؟');
  assert.equal(r.questions[0].answer, 'نعم الذبح عبادة.');
});

test('"سؤال:" and "الجواب:" are found under direction marks and tatweel', () => {
  const r = organize(['أسئلة\n‏سـؤال: هل الذبح عبادة؟\n‏الجـواب: نعم، الذبح عبادة.'], label);
  assert.equal(r.questions[0].question, 'هل الذبح عبادة؟');
  assert.equal(r.questions[0].answer, 'نعم، الذبح عبادة.');
});

test('a bullet before "سؤال:" still marks a question', () => {
  const r = organize(['أسئلة\n- سؤال: هل الذبح عبادة؟\n• الجواب: نعم.'], label);
  assert.equal(r.questions[0].question, 'هل الذبح عبادة؟');
  assert.equal(r.questions[0].answer, 'نعم.');
});

// A sheikh's explanation (شرح) with a student's question and a follow-up, from the book.
const sharh = `الدرس الثالث: نواقض الإسلام
والذين يقولون إن الكفر هو التكذيب فقط قولهم باطل عند أهل السنة.
ما حكم من يقول إنما الكفر التكذيب؟
ألا يخرج من الملة يا شيخ؟
بلى يصير كافرا، فالذين يرون أن الكفر هو التكذيب معناه أن الذي يصلي لغير الله أو يسجد لغير الله ولا يكذّب لا يصير كافرا حتى يكذّب، نسأل الله العافية.`;

test('explanation first: questions inside the explanation stay in it, in order', () => {
  const r = organize([sharh], label, { questions: 'marked' });
  assert.equal(r.questions.length, 0);
  assert.equal(r.lessons.length, 1);
  const text = r.lessons[0].text;
  assert.ok(text.includes('ما حكم من يقول إنما الكفر التكذيب؟'));
  assert.ok(text.indexOf('ألا يخرج من الملة يا شيخ؟') < text.indexOf('بلى يصير كافرا'));
});

test('explanation first: pairs the author marked "س" and "ج" are still questions', () => {
  const r = organize(['المحاضرة الأولى: الطلب\nنص الشرح هنا طويل بما يكفي ليكون درساً كاملاً للمذاكرة.\nس1: ما هو قانون الطلب؟\nج: علاقة عكسية بين السعر والكمية.'], label, {
    questions: 'marked',
  });
  assert.equal(r.questions.length, 1);
  assert.equal(r.questions[0].answer, 'علاقة عكسية بين السعر والكمية.');
});

test('a question followed straight by another is one question with one answer, not two', () => {
  const r = organize([sharh], label);
  assert.equal(r.questions.length, 1);
  assert.equal(r.questions[0].question, 'ما حكم من يقول إنما الكفر التكذيب؟ ألا يخرج من الملة يا شيخ؟');
  assert.ok(r.questions[0].answer.startsWith('بلى يصير كافرا'));
});

test('without headings, a page that stops mid-sentence runs on into the next page', () => {
  const r = organize(
    [
      'وأطعت الله ونحرت له، هل هذا عبادة؟ فلابد أن يقول: نعم، فقل له: فإذا نحرت لمخلوق نبي أو جني أو غيرهما هل أشركت في هذه العبادة غير الله؟',
      'فلابد أن يقر ويقول: نعم، وقل له أيضاً: المشركون الذين نزل فيهم القرآن هل كانوا يعبدون الملائكة والصالحين واللات؟ فلابد أن يقول: نعم.',
      'وهذه صفحة جديدة تبدأ كلاماً آخر بعد أن انتهى الكلام في الصفحة السابقة بنقطة.',
    ],
    label,
    { questions: 'marked' },
  );
  assert.deepEqual(
    r.lessons.map((l) => l.title),
    ['صفحة 1', 'صفحة 3'],
  );
  assert.ok(r.lessons[0].text.includes('غير الله؟ فلابد أن يقر') || r.lessons[0].text.includes('غير الله؟\nفلابد أن يقر'));
});

test('each lesson records the first and last page its text comes from', () => {
  const pages = [
    `المحاضرة الأولى: العرض والطلب
الطلب هو الكميات التي يرغب المستهلك في شرائها ويقدر على دفع ثمنها عند الأسعار المختلفة.`,
    `وينص قانون الطلب على وجود علاقة عكسية بين السعر والكمية المطلوبة في السوق كله.
المحاضرة الثانية: المرونة
المرونة تقيس مدى استجابة الكمية المطلوبة للتغير في السعر، وتكون مرنة إذا كانت أكبر من واحد.`,
    `المرونة تقيس مدى استجابة الكمية المطلوبة للتغير في السعر في الأسواق المختلفة كلها.`,
  ];
  const r = organize(pages, label);
  assert.deepEqual(
    r.lessons.map((l) => [l.from, l.to]),
    [
      [1, 2],
      [2, 3],
    ],
  );
});

test('a heading that opens a lesson on a new page does not stretch the lesson before it', () => {
  const pages = [
    `المحاضرة الأولى: العرض والطلب
الطلب هو الكميات التي يرغب المستهلك في شرائها ويقدر على دفع ثمنها عند الأسعار المختلفة.`,
    `المحاضرة الثانية: المرونة
المرونة تقيس مدى استجابة الكمية المطلوبة للتغير في السعر، وتكون مرنة إذا كانت أكبر من واحد.`,
  ];
  const r = organize(pages, label);
  assert.deepEqual(
    r.lessons.map((l) => [l.title, l.from, l.to]),
    [
      ['المحاضرة الأولى: العرض والطلب', 1, 1],
      ['المحاضرة الثانية: المرونة', 2, 2],
    ],
  );
});
