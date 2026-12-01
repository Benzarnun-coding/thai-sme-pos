import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { closeCase, closeLine, keyMatches, readClose, recentClosed } from './caseDone.ts';
import { sqliteD1 } from './sqliteD1.ts';

test('close a case: checked input, stored, one untagged line posted', async () => {
  const { d1 } = sqliteD1(readFileSync(new URL('../migrations/0080_case_done.sql', import.meta.url).pathname, 'utf8'));
  assert.deepEqual(readClose({ bill_no: 'x', action: 'a' }, 'อูนิ'), { error: 'bill_no ต้องเป็นเลขบิล' });
  assert.deepEqual(readClose({ bill_no: 1 }, 'อูนิ'), { error: 'action ต้องบอกว่าทำอะไรไป' });
  const c = readClose({ bill_no: '#36237', action: ' ใส่ตำบล  ไสไทย ' }, 'อูนิ');
  assert.deepEqual(c, { bill_no: 36237, by: 'อูนิ', action: 'ใส่ตำบล ไสไทย' });
  const posted: string[] = [];
  await closeCase(d1, c as any, async (t) => { posted.push(t); });
  assert.deepEqual(posted, ['✅ บิล #36237 จัดการแล้ว — โดย อูนิ: ใส่ตำบล ไสไทย']);
  assert.equal((await recentClosed(d1))[0].bill_no, 36237);
  assert.ok(!closeLine({ bill_no: 1, by: 'x', action: 'y' }).includes('<@'));
});

test('key check', () => {
  assert.ok(keyMatches('Bearer abc', 'Bearer abc'));
  assert.ok(!keyMatches('Bearer abd', 'Bearer abc'));
  assert.ok(!keyMatches('Bearer abc', undefined));
  assert.ok(!keyMatches(null, 'k'));
});
