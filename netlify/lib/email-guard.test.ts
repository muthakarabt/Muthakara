import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isThrowaway, mailbox } from './email-guard.ts';

test('one Gmail mailbox, however it is written', () => {
  assert.equal(mailbox('A.Hmad+1@Gmail.com'), 'ahmad@gmail.com');
  assert.equal(mailbox('ahmad@googlemail.com'), 'ahmad@gmail.com');
  assert.equal(mailbox(' ahmad+study@gmail.com '), 'ahmad@gmail.com');
});

test('other services keep their dots but drop the +tag', () => {
  assert.equal(mailbox('a.hmad+x@outlook.com'), 'a.hmad@outlook.com');
  assert.equal(mailbox('s.ali@uni.edu.sa'), 's.ali@uni.edu.sa');
});

test('throwaway mail services, and their subdomains', () => {
  assert.equal(isThrowaway('x@mailinator.com'), true);
  assert.equal(isThrowaway('x@eu.yopmail.com'), true);
  assert.equal(isThrowaway('x@gmail.com'), false);
  assert.equal(isThrowaway('x@ksu.edu.sa'), false);
});
