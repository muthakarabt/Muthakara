import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cleanOcrText, detectLanguage, isLongPassage, judge, normalize, splitIntoParts } from './text.ts';

test('normalize unifies Arabic spelling variants and strips diacritics', () => {
  assert.equal(normalize('إِنَّ المَدْرَسَةَ'), normalize('ان المدرسه'));
  assert.equal(normalize('مستشفى'), normalize('مستشفي'));
  assert.equal(normalize('Hello, World!'), 'hello world');
});

test('judge: correct, close and wrong', () => {
  assert.equal(judge('التنفس الخلوي', 'التنفّس الخلوي'), 'correct');
  assert.equal(judge('التنفس', 'التنفس الخلوي'), 'close');
  assert.equal(judge('النواة', 'التنفس الخلوي'), 'wrong');
  assert.equal(judge('photosynthesis', 'Photosynthesis.'), 'correct');
  assert.equal(judge('photosynthsis', 'photosynthesis'), 'correct');
});

test('splitIntoParts keeps sentences together and caps length', () => {
  const s = 'جملة أولى قصيرة. جملة ثانية قصيرة أيضاً. ' + 'كلمة '.repeat(70).trim() + '.';
  const parts = splitIntoParts(s, 30);
  assert.equal(parts[0], 'جملة أولى قصيرة. جملة ثانية قصيرة أيضاً.');
  for (const p of parts) assert.ok(p.split(/\s+/).length <= 30, p);
  assert.equal(parts.join(' ').split(/\s+/).length, s.split(/\s+/).length);
});

test('cleanOcrText joins wrapped lines and keeps paragraphs', () => {
  assert.equal(cleanOcrText('سطر أول\nيكمل هنا\n\nفقرة   ثانية\n'), 'سطر أول يكمل هنا\n\nفقرة ثانية');
});

test('detectLanguage', () => {
  assert.equal(detectLanguage('الخلية هي وحدة البناء'), 'ar');
  assert.equal(detectLanguage('The cell is the unit of life'), 'en');
});

test('cleanOcrText joins lines, drops direction marks and uses the Arabic comma', () => {
  const raw = 'الطلب هو الكمية\nالمطلوبة, وعندما ‎ينخفض‏ السعر.\n\nفقرة ثانية';
  assert.equal(cleanOcrText(raw), 'الطلب هو الكمية المطلوبة، وعندما ينخفض السعر.\n\nفقرة ثانية');
});

test('judge does not accept a whole paragraph for a short answer', () => {
  const answer = 'المستهلكون';
  const paragraph = 'الطلب في علم الاقتصاد هو الكمية التي يرغب المستهلكون في شرائها عند كل سعر';
  assert.equal(judge(paragraph, answer), 'wrong');
  assert.equal(judge('المستهلكين', answer), 'correct');
});

test('cleanOcrText drops stray symbols and speck lines that OCR invents', () => {
  const raw = '| ~\nالطلب هو الكمية | المطلوبة » ؛\n_ .\nعند السعر 5 + 3 = 8 .';
  assert.equal(cleanOcrText(raw), 'الطلب هو الكمية المطلوبة؛ عند السعر 5 + 3 = 8.');
});

test('an objection stays in one part with its answer', () => {
  const text =
    'واعلم أن هذه الشبه الثلاثة هي أكبر ما عندهم، فإذا عرفت أن الله وضحها في كتابه وفهمتها فهماً جيداً؛ فما بعدها أيسر منها. ' +
    'فإن قال: أنا لا أعبد إلا الله، وهذا الالتجاء إلى الصالحين ودعاؤهم ليس بعبادة. ' +
    'فقل له: أنت تقر أن الله افترض عليك إخلاص العبادة، وهو حقه عليك. فإذا قال: نعم، فقل له: بيّن لي هذا الذي فرضه عليك وهو إخلاص العبادة لله وحده، وهو حقه عليك. ' +
    'فإن قيل: فما الفرق؟ فالجواب: أن هذا شرك.';
  const parts = splitIntoParts(text, 30);
  // The text before the first objection, then one part per objection with its answer.
  assert.ok(parts[0].startsWith('واعلم'));
  assert.ok(!parts[0].includes('فإن قال'));
  const objection = parts.find((p) => p.startsWith('فإن قال'));
  assert.ok(objection?.includes('فقل له: أنت تقر'), 'the answer stays with the objection');
  // "فإذا قال: نعم" is part of the same exchange, not a new objection.
  assert.ok(objection?.includes('فإذا قال: نعم، فقل له: بيّن لي'));
  assert.ok(!parts.some((p) => /فإن قال:$/.test(p.trim())), 'no part ends at "فإن قال:"');
  assert.ok(parts.at(-1)?.startsWith('فإن قيل') && parts.at(-1)?.includes('فالجواب'));
});

test('text without objections splits as before', () => {
  const text = 'الطلب هو الكميات التي يرغب المستهلك في شرائها. ' + 'وينص قانون الطلب على علاقة عكسية بين السعر والكمية. '.repeat(4);
  assert.ok(splitIntoParts(text, 30).length >= 2);
});

test('a part never ends at a question or a colon: the sheikh’s reply stays with it', () => {
  // The dialogue from the book, cut over two parts before: "…غير الله؟" | "فلابد أن يقر ويقول: نعم…".
  const text =
    'وأطعت الله ونحرت له، هل هذا عبادة؟ فلابد أن يقول: نعم، فقل له: فإذا نحرت لمخلوق نبي أو جني أو غيرهما هل أشركت في هذه العبادة غير الله؟ فلابد أن يقر ويقول: نعم، وقل له أيضاً: المشركون الذين نزل فيهم القرآن، هل كانوا يعبدون الملائكة والصالحين واللات وغير ذلك؟ فلابد أن يقول: نعم؛ فقل له: وهل كانت عبادتهم إياهم إلا في الدعاء والذبح والالتجاء ونحو ذلك؟ وإلا فهم مقرون أنهم عبيده وتحت قهره، وأن الله هو الذي يدبر الأمر. وهذا ظاهر جداً.';
  const parts = splitIntoParts(text, 30);
  for (const p of parts) assert.ok(!/[؟?:؛]$/.test(p.trim()), `ends mid-dialogue: ${p}`);
  assert.ok(parts[0].includes('هل أشركت في هذه العبادة غير الله؟ فلابد أن يقر ويقول: نعم'));
  assert.ok(parts[0].includes('يدبر الأمر.'));
  assert.equal(parts.join(' ').split(/\s+/).length, text.split(/\s+/).length);
});

test('isLongPassage: more than about three lines asks for repetition', () => {
  assert.equal(isLongPassage('جملة قصيرة للحفظ.'), false);
  assert.equal(isLongPassage('كلمة '.repeat(40)), true);
  assert.equal(isLongPassage('سطر\nسطر\nسطر\nسطر'), true);
});
