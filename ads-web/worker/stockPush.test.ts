import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { DetailOrder, ListOrder } from './p365Fetch.ts';
import { sqliteD1 } from './sqliteD1.ts';
import { releaseBillHolds } from './stock.ts';
import { decide, loadLog, loadPlaces, needOlderPage, pickBills, pkItems, pushStep, savePushState, type Places, type Row } from './stockPush.ts';

const mig = (f: string) => readFileSync(new URL(`../migrations/${f}`, import.meta.url).pathname, 'utf8');
const schema = `CREATE TABLE meta_capi (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE stock_moves (id INTEGER PRIMARY KEY AUTOINCREMENT, loc TEXT NOT NULL, sku TEXT NOT NULL, qty INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE stock_orders (loc TEXT NOT NULL, order_no TEXT NOT NULL, sku TEXT NOT NULL, ref TEXT NOT NULL, qty INTEGER NOT NULL, PRIMARY KEY (loc, order_no, sku));
CREATE TABLE stock_locs (sku TEXT NOT NULL, loc TEXT NOT NULL, PRIMARY KEY (sku, loc));
CREATE TABLE stock_links (loc TEXT NOT NULL, sku TEXT NOT NULL, stock_sku TEXT NOT NULL);
CREATE TABLE purchase_uploads (id TEXT PRIMARY KEY, extra TEXT);
` + mig('0084_stock_push.sql') + mig('0085_stock_push_done.sql');

const item = (code: string | null, quantity = 1) => ({ name: code ?? 'x', price: 199, quantity, variant: code ? { id: 1, code, product_id: 1 } : null });
const bill = (no: number, stage: string, items: ReturnType<typeof item>[], created_at = '2026-12-10T05:00:00Z'): DetailOrder => ({ id: no + 1000, no, stage, created_at, total: items.length ? 549 : 0, items });

const places = (bal: Record<string, number> = {}): Places => ({
  pk: new Set(['7013-PK-NV-30', '7011-PK-NV-30', '5011-PK-MD-30', '20031-PK-NV-34']),
  gosell: new Set(['7011-PK-NV-30']),
  piaBill: (s) => s.startsWith('5011-PK-MD'),
  balance: (loc, sku) => bal[`${loc}|${sku}`] ?? 0,
  started: { pk: true, gosell: true, pia: true },
});

test('pkItems: SKUs PK keeps, lines added up; GoSell / พี่เปีย first while they have it', () => {
  const d = bill(1, 'unpaid', [item('7013-PK-NV-30'), item('5011-BB-MD-32'), item('7013-pk-nv-30', 2), item('20031-PK-NV-34'), item(null), item('7011-PK-NV-30'), item('5011-PK-MD-30')]);
  assert.deepEqual(pkItems(d, places()), [
    { sku: '20031-PK-NV-34', qty: 1 }, { sku: '5011-PK-MD-30', qty: 1 }, { sku: '7011-PK-NV-30', qty: 1 }, { sku: '7013-PK-NV-30', qty: 3 },
  ], 'GoSell and พี่เปีย empty: all from PK');
  assert.deepEqual(pkItems(d, places({ 'gosell|7011-PK-NV-30': 4, 'pia|5011-PK-MD-30': 1 })).map((i) => i.sku), ['20031-PK-NV-34', '7013-PK-NV-30']);
  assert.deepEqual(pkItems(d, { ...places(), started: { pk: false, gosell: true, pia: true } }), [], 'no PK starting balance: nothing');
});

test('decide: open, edit, cancel, nothing', () => {
  const a = [{ sku: '7013-PK-NV-30', qty: 1 }];
  const b = [{ sku: '7013-PK-NV-30', qty: 2 }];
  assert.equal(decide(null, true, []), null, 'empty draft / no PK pieces: nothing');
  assert.deepEqual(decide(null, true, a), { action: 'open', items: a });
  assert.equal(decide(a, true, a), null);
  assert.deepEqual(decide(a, true, b), { action: 'edit', items: b, previous_items: a });
  assert.deepEqual(decide(a, false, a), { action: 'cancel', items: a }, 'voided / deleted');
  assert.deepEqual(decide(a, true, []), { action: 'cancel', items: a }, 'PK pieces taken out');
  assert.deepEqual(decide([], true, a), { action: 'open', items: a });
});

test('pickBills: new first, then stage changes, retries, drafts; nothing before the switch or taken by a round', () => {
  const now = new Date('2026-12-10T06:00:00Z');
  const list: ListOrder[] = [
    { id: 5, no: 5, stage: 'draft', created_at: '2026-12-10T05:50:00Z' },
    { id: 4, no: 4, stage: 'voided', created_at: '2026-12-10T05:40:00Z' },
    { id: 3, no: 3, stage: 'unpaid', created_at: '2026-12-10T05:30:00Z' },
    { id: 2, no: 2, stage: 'voided', created_at: '2026-12-10T05:20:00Z' },
    { id: 1, no: 1, stage: 'unpaid', created_at: '2026-12-10T01:00:00Z' },
    { id: 6, no: 6, stage: 'paid', created_at: '2026-12-10T08:30:00.000+07:00' }, // 01:30 UTC: before the switch, as Page365 writes it
  ];
  const row = (no: number, stage: string, extra: Partial<Row> = {}): Row => ({ bill_no: no, bill_id: no, created_at: '2026-12-10T05:00:00Z', stage, sent_items: null, checked_at: '2026-12-10T05:55:00Z', retry: 0, done: 0, ...extra });
  const rows = new Map<number, Row>([[4, row(4, 'unpaid')], [3, row(3, 'unpaid')], [2, row(2, 'unpaid', { done: 1 })], [9, row(9, 'draft')], [8, row(8, 'paid', { retry: 1 })]]);
  assert.deepEqual(pickBills(list, rows, '2026-12-10T02:00:00Z', now).map((b) => b.no), [5, 4, 8, 9]);
});

test('pushStep: dry logs only; live holds PK, edits, gives back; the Facebook round releases the hold', async () => {
  const { d1, raw } = sqliteD1(schema);
  raw.exec(`INSERT INTO stock_locs VALUES ('7013-PK-NV-30', 'pk'), ('7013-PK-NV-32', 'pk');
    INSERT INTO stock_moves (loc, sku, qty, kind, date, created_by, created_at) VALUES ('pk', '7013-PK-NV-30', 5, 'open', '2026-10-24', 'x', 'x'), ('pk', '7013-PK-NV-32', 5, 'open', '2026-10-24', 'x', 'x');`);
  const bal = (sku: string) => Number((raw.prepare("SELECT COALESCE(SUM(qty), 0) AS q FROM stock_moves WHERE loc = 'pk' AND sku = ?").get(sku) as { q: number }).q);
  let bills: DetailOrder[] = [];
  const get = async <T,>(path: string): Promise<T> => {
    if (path.startsWith('orders.json')) {
      const page = Number(path.match(/page=(\d+)/)![1]);
      const newest = [...bills].sort((a, b) => b.no - a.no).slice((page - 1) * 50, page * 50);
      return { orders: newest.map(({ id, no, stage, created_at }) => ({ id, no, stage, created_at })) } as T;
    }
    const id = Number(path.match(/orders\/(\d+)/)![1]);
    return (bills.find((b) => b.id === id) ?? null) as T;
  };
  const deps = { get, places: () => loadPlaces(d1, () => false) };
  const at = (m: number) => new Date(Date.parse('2026-12-10T06:00:00Z') + m * 60_000);

  assert.equal((await pushStep(d1, deps, { now: at(0) })).skipped, 'ปิดอยู่');
  await savePushState(d1, 'dry', 'benz', new Date('2026-12-10T05:00:00Z'));
  bills = [bill(10, 'draft', [item('7013-PK-NV-30')], '2026-12-10T12:10:00.000+07:00'), bill(9, 'unpaid', [item('7013-PK-NV-30')], '2026-12-10T11:00:00.000+07:00')];
  const r = await pushStep(d1, deps, { now: at(0) });
  assert.deepEqual([r.read, r.sent, bal('7013-PK-NV-30')], [1, 1, 5], 'dry: #10 logged, stock untouched; #9 is older than the switch');
  assert.equal((await loadLog(d1))[0].action, 'open');
  assert.equal((await pushStep(d1, deps, { now: at(1) })).skipped, 'เพิ่งรันไป');

  await savePushState(d1, 'live', 'benz', new Date('2026-12-10T05:05:00Z'));
  await pushStep(d1, deps, { now: at(10) });
  assert.equal(bal('7013-PK-NV-30'), 4, 'held at the bill');
  bills[0] = { ...bills[0], stage: 'unpaid', items: [item('7013-PK-NV-30', 2), item('7013-PK-NV-32')] };
  await pushStep(d1, deps, { now: at(20) });
  assert.deepEqual([bal('7013-PK-NV-30'), bal('7013-PK-NV-32')], [3, 4], 'edit replaces the hold');
  bills[0] = { ...bills[0], stage: 'voided' };
  await pushStep(d1, deps, { now: at(30) });
  assert.deepEqual([bal('7013-PK-NV-30'), bal('7013-PK-NV-32')], [5, 5], 'cancel gives it back');

  // A new bill held, then its Facebook round is saved: the hold goes, the round cuts by itself, the bill is no longer watched.
  bills = [bill(11, 'unpaid', [item('7013-PK-NV-30')], '2026-12-10T06:35:00Z'), ...bills];
  await pushStep(d1, deps, { now: at(40) });
  assert.equal(bal('7013-PK-NV-30'), 4);
  raw.exec(`INSERT INTO purchase_uploads VALUES ('2026-12-11#0', '[{"source":"facebook","order":"11","sku":"7013-PK-NV-30","qty":1}]')`);
  await releaseBillHolds(d1, '2026-12-11#0');
  assert.equal(bal('7013-PK-NV-30'), 5, 'released (the round then cuts it along its own routes)');
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM stock_orders WHERE ref = 'p365:11'").get() as { n: number }).n, 0);
  bills[0] = { ...bills[0], items: [item('7013-PK-NV-30', 3)], stage: 'paid' };
  await pushStep(d1, deps, { now: at(50) });
  assert.equal(bal('7013-PK-NV-30'), 5, 'a bill taken by its round is not held again');
});

test('a burst of bills: every bill seen in the list is noted and read later, pages back to the newest known bill', async () => {
  const { d1, raw } = sqliteD1(schema);
  raw.exec(`INSERT INTO stock_locs VALUES ('7013-PK-NV-30', 'pk');
    INSERT INTO stock_moves (loc, sku, qty, kind, date, created_by, created_at) VALUES ('pk', '7013-PK-NV-30', 500, 'open', '2026-10-24', 'x', 'x');`);
  const t0 = Date.parse('2026-12-13T06:47:00+07:00');
  const bills: DetailOrder[] = Array.from({ length: 120 }, (_, i) => bill(1000 + i, 'paid', [item('7013-PK-NV-30')], new Date(t0 + i * 20_000).toISOString().replace('Z', '+00:00')));
  let shown = 0; // bills that exist so far
  const get = async <T,>(path: string): Promise<T> => {
    const now = bills.slice(0, shown);
    if (path.startsWith('orders.json')) {
      const page = Number(path.match(/page=(\d+)/)![1]);
      return { orders: [...now].sort((a, b) => b.no - a.no).slice((page - 1) * 50, page * 50).map(({ id, no, stage, created_at }) => ({ id, no, stage, created_at })) } as T;
    }
    return (now.find((b) => b.id === Number(path.match(/orders\/(\d+)/)![1])) ?? null) as T;
  };
  const deps = { get, places: () => loadPlaces(d1, () => false) };
  await savePushState(d1, 'live', 'benz', new Date(t0 - 60_000));
  // 70 bills appear before the first step, 50 more before the second: far more than 8 reads a step.
  shown = 70;
  await pushStep(d1, deps, { now: new Date(t0 + 30 * 60_000) });
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM stock_push").get() as { n: number }).n, 70, 'pages 1–2 noted all 70');
  shown = 120;
  await pushStep(d1, deps, { now: new Date(t0 + 40 * 60_000) });
  assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM stock_push").get() as { n: number }).n, 120, 'paged back to the newest known bill');
  for (let i = 0; i < 20; i++) await pushStep(d1, deps, { now: new Date(t0 + (50 + i * 5) * 60_000) });
  const held = raw.prepare("SELECT COALESCE(SUM(qty), 0) AS q FROM stock_moves WHERE ref LIKE 'p365:%'").get() as { q: number };
  assert.equal(-held.q, 120, 'every bill held, none lost');
  assert.equal(needOlderPage([], 0, '2026-12-13T00:00:00Z'), false);
});
