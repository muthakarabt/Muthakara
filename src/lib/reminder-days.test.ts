import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reminderDays } from './reminder-days.ts';

test('no reminder on days with nothing to do', () => {
  assert.deepEqual(
    reminderDays({ today: '2026-12-03', firstDue: '2026-12-05', hasNew: false, todayOpen: false, horizon: 4 }),
    ['2026-12-05', '2026-12-06'],
  );
});

test('no reminder today once today is done', () => {
  assert.deepEqual(
    reminderDays({ today: '2026-12-03', firstDue: '2026-12-01', hasNew: true, todayOpen: false, horizon: 2 }),
    ['2026-12-04'],
  );
});

test('nothing at all when there is nothing to study or review', () => {
  assert.deepEqual(reminderDays({ today: '2026-12-03', firstDue: null, hasNew: false, todayOpen: false }), []);
});
