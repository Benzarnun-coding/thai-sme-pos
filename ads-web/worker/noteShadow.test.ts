import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatText, compareNotes, noteFrom, priceHints, readinessOf, rootsOf } from './noteShadow.ts';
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

test('the note is built from fields and reads back the same', () => {
  const t = noteFrom({ items: [{ code: 'ORI-01', size: '30', qty: 2 }, { code: 'ORI-05', size: '30', qty: 1 }], payment: 'cod', total: 449 });
  assert.equal(t, 'ORI-01 30 2ตัว\nORI-05 30\ncod449');
  assert.equal(compareNotes(parseOrderNote('ORI-01  30  2\nORI-05  30\ncod 449'), parseOrderNote(t)).all_ok, true);
  assert.equal(noteFrom({ items: [], payment: 'cod', total: 0 }), '');
});

test('price hints: what admins charged per model, pieces and payment', () => {
  const h = priceHints(['501/1 32\n501/2 32\n501/3 32\ncod599', '501/1/2/3 sz34\ncod 649', '501/3 30\n501/2 30\n501/1 30\ncod599', 'D02 29 2ตัว\ncod349', '501/1 32\nD02 30\ncod500']);
  assert.deepEqual(h.get('501'), ['501 · 3 ตัว · ปลายทาง → 599 (2 ครั้ง) หรือ 649 (1 ครั้ง)']);
  assert.deepEqual(h.get('D02'), ['D02 · 2 ตัว · ปลายทาง → 349 (1 ครั้ง)']);
});

test('ready only when the confident ones are right 99 in 100 over 300 notes and cover 60%', () => {
  const rows = (conf: number, wrong: number, rest: number) => [...Array(conf - wrong).fill({ confident: 1, all_ok: 1 }), ...Array(wrong).fill({ confident: 1, all_ok: 0 }), ...Array(rest).fill({ confident: 0, all_ok: 0 })];
  assert.equal(readinessOf(rows(200, 1, 100)).ready, true);
  assert.equal(readinessOf(rows(200, 3, 100)).ready, false, '98.5%');
  assert.equal(readinessOf(rows(150, 0, 150)).ready, false, 'covers only half');
  assert.equal(readinessOf(rows(100, 0, 50)).ready, false, 'too few notes yet');
});
