import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mayQueue } from './addressRefill.ts';

test('a refilled bill goes to the send queue only when marked, unchanged and read without doubt', () => {
  assert.equal(mayQueue(true, true, []), true);
  assert.equal(mayQueue(false, true, []), false, 'not marked: a person checks it');
  assert.equal(mayQueue(true, false, []), false, 'items or total changed');
  assert.equal(mayQueue(true, true, ['ที่อยู่ไม่แน่ใจ']), false, 'the read had a doubt');
});
