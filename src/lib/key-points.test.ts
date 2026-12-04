import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mergeSections, pointsContext, readKeyPointsReply, sectionText, type KeyLabels } from './key-points.ts';

const labels: KeyLabels = { idea: 'الفكرة', evidence: 'الدليل', evidences: 'الأدلة', ordinals: ['أولاً', 'ثانياً', 'ثالثاً'] };

test('reads sections and drops empty ones', () => {
  const got = readKeyPointsReply({
    sections: [
      { title: ' المطلب الأول: الدين الإسلامي ', idea: '', evidence: ['﴿إن الدين عند الله الإسلام﴾ [آل عمران: 19]', ' '], points: [] },
      { title: 'فصل', idea: '', evidence: [], points: [] },
      { title: '', idea: 'x', evidence: [], points: [] },
    ],
  });
  assert.equal(got.length, 1);
  assert.equal(got[0].title, 'المطلب الأول: الدين الإسلامي');
  assert.deepEqual(got[0].evidence, ['﴿إن الدين عند الله الإسلام﴾ [آل عمران: 19]']);
  assert.deepEqual(readKeyPointsReply(null), []);
});

test('one proof gets "الدليل", several are numbered under "الأدلة", points get ordinals', () => {
  assert.equal(
    sectionText({ title: 't', idea: '', evidence: ['﴿أ﴾ [ب: 1]'], points: [] }, labels),
    'الدليل: ﴿أ﴾ [ب: 1]',
  );
  assert.equal(
    sectionText({ title: 't', idea: 'فكرة', evidence: ['أ', 'ب'], points: ['نقطة', 'ثانية', 'ثالثة', 'رابعة'] }, labels),
    'الفكرة: فكرة\n\nالأدلة:\n\n1- أ\n\n2- ب\n\nأولاً: نقطة\n\nثانياً: ثانية\n\nثالثاً: ثالثة\n\n4- رابعة',
  );
});

test('a heading that runs on to the next page becomes one section', () => {
  const a = [{ title: 'المطلب الثاني', idea: '', evidence: [], points: ['أ', 'ب'] }];
  const b = [
    { title: 'المطلب الثاني', idea: 'فكرة', evidence: [], points: ['ب', 'ج'] },
    { title: 'المطلب الثالث', idea: '', evidence: ['د'], points: [] },
  ];
  const got = mergeSections(a, b);
  assert.equal(got.length, 2);
  assert.deepEqual(got[0].points, ['أ', 'ب', 'ج']);
  assert.equal(got[0].idea, 'فكرة');
  assert.deepEqual(a[0].points, ['أ', 'ب']);
});

test('context is the last section, cut from the start when long', () => {
  assert.equal(pointsContext([], labels), '');
  const ctx = pointsContext([{ title: 'عنوان', idea: '', evidence: [], points: ['أ'] }], labels);
  assert.equal(ctx, 'عنوان\nأولاً: أ');
  assert.equal(pointsContext([{ title: 'عنوان', idea: '', evidence: [], points: ['أ'.repeat(50)] }], labels, 10).length, 10);
});
