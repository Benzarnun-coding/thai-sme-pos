import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatText, compareNotes, rootsOf } from './noteShadow.ts';
import { parseOrderNote } from './orderNotes.ts';

test('compare: same items in any order and the same total/payment match; a size or total off does not', () => {
  const admin = parseOrderNote('cod599\n501/1 36\n501/2 36\n501/3 36');
  assert.equal(compareNotes(admin, parseOrderNote('501/3 36\n501/1 36\n501/2 36\ncod599')).all_ok, true);
  const size = compareNotes(admin, parseOrderNote('cod599\n501/1 34\n501/2 36\n501/3 36'));
  assert.deepEqual([size.items_ok, size.total_ok, size.pay_ok], [false, true, true]);
  const pay = compareNotes(admin, parseOrderNote('โอน549\n501/1 36\n501/2 36\n501/3 36'));
  assert.deepEqual([pay.items_ok, pay.total_ok, pay.pay_ok], [true, false, false]);
  assert.equal(compareNotes(parseOrderNote('cod349\nD02 29 2ตัว'), parseOrderNote('D02 29\nD02 29\ncod349')).all_ok, true, 'two lines of one size = qty 2');
  assert.equal(compareNotes(admin, null).all_ok, false);
});

test('roots: codes before bare numbers, sizes left out', () => {
  assert.deepEqual(rootsOf(['501/1 32 3 ตัว 599', 'D02 เอว 29']), ['501', 'D02', '599']);
  assert.ok(rootsOf(['ORI-01 34']).includes('ORI'));
});

test('chat text: who said it, time, photos', () => {
  assert.equal(chatText([{ at: '2026-12-01T04:08:00Z', from_page: 0, text: 'เอว29นิ้ว', attachments: null }, { at: '2026-12-01T04:09:00Z', from_page: 1, text: null, attachments: 'image' }]), 'ลูกค้า 04:08: เอว29นิ้ว\nร้าน 04:09:  [ส่งรูป]');
});
