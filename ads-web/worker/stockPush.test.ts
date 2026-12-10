import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { DetailOrder, ListOrder } from './p365Fetch.ts';
import { sqliteD1 } from './sqliteD1.ts';
import { decide, loadLog, pickBills, pkItems, pushStep, savePushState, type PushEvent, type Row } from './stockPush.ts';

const schema = `CREATE TABLE meta_capi (key TEXT PRIMARY KEY, value TEXT);\n` + readFileSync(new URL('../migrations/0084_stock_push.sql', import.meta.url).pathname, 'utf8');

const item = (code: string | null, quantity = 1) => ({ name: code ?? 'x', price: 199, quantity, variant: code ? { id: 1, code, product_id: 1 } : null });
const bill = (no: number, stage: string, items: ReturnType<typeof item>[], created_at = '2026-12-10T05:00:00Z'): DetailOrder => ({ id: no + 1000, no, stage, created_at, total: items.length ? 549 : 0, items });

test('pkItems: only PK SKUs, same SKU added up, size split off', () => {
  assert.deepEqual(pkItems(bill(1, 'unpaid', [item('7012-PK-NV-30'), item('5011-BB-MD-32'), item('7012-PK-NV-30', 2), item('20031-PK-NV-34'), item(null)])), [
    { sku: '20031-PK-NV-34', code: '20031-PK-NV', size: '34', qty: 1 },
    { sku: '7012-PK-NV-30', code: '7012-PK-NV', size: '30', qty: 3 },
  ]);
});

test('decide: open, edit, cancel, nothing', () => {
  const a = pkItems(bill(1, 'draft', [item('7012-PK-NV-30')]));
  assert.equal(decide(null, bill(1, 'draft', [])), null, 'empty draft: nothing yet');
  assert.deepEqual(decide(null, bill(1, 'draft', [item('7012-PK-NV-30')])), { action: 'open', items: a });
  assert.equal(decide(null, bill(1, 'unpaid', [item('5011-BB-MD-32')])), null, 'no PK items: never sent');
  assert.equal(decide(a, bill(1, 'unpaid', [item('7012-PK-NV-30')])), null, 'same items, stage moved: nothing');
  const b = decide(a, bill(1, 'unpaid', [item('7012-PK-NV-32')]));
  assert.equal(b?.action, 'edit');
  assert.deepEqual(b?.previous_items, a);
  assert.deepEqual(decide(a, bill(1, 'voided', [item('7012-PK-NV-30')])), { action: 'cancel', items: a });
  assert.deepEqual(decide(a, null), { action: 'cancel', items: a }, 'deleted');
  assert.deepEqual(decide(a, bill(1, 'unpaid', [item('5011-BB-MD-32')])), { action: 'cancel', items: a }, 'PK items taken out');
  assert.deepEqual(decide([], bill(1, 'unpaid', [item('7012-PK-NV-30')])), { action: 'open', items: a }, 'given back earlier, PK again → open');
});

test('pickBills: new first, then stage changes, failed sends, drafts; nothing before the switch', () => {
  const now = new Date('2026-12-10T06:00:00Z');
  const list: ListOrder[] = [
    { id: 5, no: 5, stage: 'draft', created_at: '2026-12-10T05:50:00Z' },
    { id: 4, no: 4, stage: 'voided', created_at: '2026-12-10T05:40:00Z' },
    { id: 3, no: 3, stage: 'unpaid', created_at: '2026-12-10T05:30:00Z' },
    { id: 1, no: 1, stage: 'unpaid', created_at: '2026-12-10T01:00:00Z' },
  ];
  const row = (no: number, stage: string, extra: Partial<Row> = {}): Row => ({ bill_no: no, bill_id: no, created_at: '2026-12-10T05:00:00Z', stage, sent_items: null, checked_at: '2026-12-10T05:55:00Z', retry: 0, ...extra });
  const rows = new Map<number, Row>([[4, row(4, 'unpaid')], [3, row(3, 'unpaid')], [9, row(9, 'draft')], [8, row(8, 'paid', { retry: 1 })]]);
  assert.deepEqual(pickBills(list, rows, '2026-12-10T02:00:00Z', now).map((b) => b.no), [5, 4, 8, 9]);
});

test('pushStep: dry run logs, keeps its own book; live sends, retries a failed send; off does nothing', async () => {
  const { d1 } = sqliteD1(schema);
  const now = new Date('2026-12-10T06:00:00Z');
  let bills: DetailOrder[] = [];
  const get = async <T,>(path: string): Promise<T> => {
    if (path.startsWith('orders.json')) return { orders: bills.map(({ id, no, stage, created_at }) => ({ id, no, stage, created_at })) } as T;
    const id = Number(path.match(/orders\/(\d+)/)![1]);
    return (bills.find((b) => b.id === id) ?? null) as T;
  };
  const sent: PushEvent[] = [];
  let fail = false;
  const post = async (e: PushEvent) => { if (fail) throw new Error('down'); sent.push(e); return 'ok'; };

  assert.equal((await pushStep(d1, { get, post }, { now })).skipped, 'ปิดอยู่');
  await savePushState(d1, 'dry', 'benz', new Date('2026-12-10T05:00:00Z'));
  bills = [bill(10, 'draft', [item('7012-PK-NV-30')], '2026-12-10T05:10:00Z'), bill(9, 'unpaid', [item('7012-PK-NV-30')], '2026-12-10T04:00:00Z')];
  const r = await pushStep(d1, { get, post }, { now });
  assert.deepEqual([r.read, r.sent, sent.length], [1, 1, 0], 'dry: #10 logged, nothing posted; #9 is older than the switch');
  assert.equal((await loadLog(d1))[0].action, 'open');
  assert.equal((await pushStep(d1, { get, post }, { now: new Date('2026-12-10T06:01:00Z') })).skipped, 'เพิ่งรันไป');

  await savePushState(d1, 'live', 'benz', new Date('2026-12-10T05:05:00Z'));
  fail = true;
  const f = await pushStep(d1, { get, post }, { now: new Date('2026-12-10T06:10:00Z') });
  assert.equal(f.failed, 1);
  fail = false;
  await pushStep(d1, { get, post }, { now: new Date('2026-12-10T06:20:00Z') });
  assert.deepEqual(sent.map((e) => [e.bill_no, e.action]), [[10, 'open']], 'retried after the failure');
  bills[0] = { ...bills[0], stage: 'unpaid', items: [item('7012-PK-NV-30', 2)] };
  await pushStep(d1, { get, post }, { now: new Date('2026-12-10T06:30:00Z') });
  assert.equal(sent[1].action, 'edit');
  assert.deepEqual([sent[1].items[0].qty, sent[1].previous_items?.[0].qty], [2, 1]);
  bills[0] = { ...bills[0], stage: 'voided' };
  await pushStep(d1, { get, post }, { now: new Date('2026-12-10T06:40:00Z') });
  assert.deepEqual([sent[2].action, sent[2].items[0].qty], ['cancel', 2]);
  await pushStep(d1, { get, post }, { now: new Date('2026-12-10T06:50:00Z') });
  assert.equal(sent.length, 3, 'cancelled once only');
});
