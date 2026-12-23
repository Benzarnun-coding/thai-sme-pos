import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lateAction, lateBills, lateDays, lateStep, newLateJob, autoDays } from './lateBills.ts';
import { saveOrders, type StoredOrder } from './p365.ts';
import { AUTO_BY, newJob, type StepDeps } from './p365Fetch.ts';
import { sqliteD1 } from './sqliteD1.ts';

const sql = (name: string) => String(readFileSync(new URL(`../migrations/${name}`, import.meta.url).pathname));
const SCHEMA = `${sql('0010_p365_orders.sql').replace(/ALTER TABLE ad_referrals[^;]*;/, '')} ${sql('0086_order_pages.sql')}
  CREATE TABLE meta_capi (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);`;
const stored = (no: string, date: string): StoredOrder => ({
  order_no: no, date, created_at: `${date}T03:00:00.000Z`, total: 500, subtotal: null, discount: null, shipping: 0, cost: 100, payment: 'transfer', paid_at: null, units: 1,
  items: [{ code: 'A', sku: 'A-PK-BK-30', name: 'A', qty: 1, price: 500 }], name_hash: null, campaign_id: null, match: 'none',
});
const row = (no: number, date: string, total: number, stage = 'paid') => ({ id: no + 1000, no, stage, total, created_at: `${date}T10:00:00+07:00` });

test('late bills: only filled bills missing from days the system fetched are read and added; dry or not, the books are untouched here', async () => {
  const { d1, raw } = sqliteD1(SCHEMA);
  await saveOrders(d1, [stored('1', '2026-12-21'), stored('2', '2026-12-22')], AUTO_BY);
  await saveOrders(d1, [stored('3', '2026-12-20')], 'ken@example.com');
  raw.prepare('INSERT INTO settings VALUES (?, ?)').run('p365_excluded', JSON.stringify([{ order_no: '14', date: '2026-12-22', total: 1, units: 1, why: '', by: '', at: '' }]));
  const list = [row(30, '2026-12-23', 400), row(2, '2026-12-22', 500), row(10, '2026-12-22', 449), row(11, '2026-12-22', 0, 'draft'), row(12, '2026-12-22', 300, 'voided'), row(14, '2026-12-22', 100),
    row(13, '2026-12-21', 599, 'shipped'), row(1, '2026-12-21', 500), row(15, '2026-12-20', 700), row(9, '2026-12-19', 300)];
  const calls: string[] = [];
  const deps: StepDeps = {
    get: async <T>(path: string) => {
      calls.push(path);
      if (path.startsWith('orders.json')) { const p = Number(path.split('=')[1]); return { orders: list.slice((p - 1) * 5, p * 5) } as T; }
      if (path.startsWith('products/')) return { variants: [{ id: 5, cost: 120 }] } as T;
      const b = list.find((o) => path === `orders/${o.id}.json`)!;
      return { ...b, customer_fbid: b.no === 13 ? 'P13' : null, user: { name: 'Staff' }, items: [{ name: 'A', price: b.total, quantity: 1, variant: { id: 5, code: 'A-PK-BK-30', product_id: 7 } }] } as T;
    },
    storedHashes: async () => new Map([['P13', 'h13']]), lookupHashes: async () => new Map(),
  };
  const dates = await autoDays(d1, '2026-12-20', '2026-12-22');
  assert.deepEqual(dates, ['2026-12-21', '2026-12-22']);
  let job = newLateJob('2026-12-20', '2026-12-22', dates, true);
  for (let i = 0; i < 12 && job.phase !== 'ready'; i++) job = await lateStep(d1, job, deps, 2);
  assert.equal(job.phase, 'ready');
  assert.deepEqual(calls.filter((c) => c.startsWith('orders/')).sort(), ['orders/1010.json', 'orders/1013.json']);
  const { add, left } = await lateBills(d1, job, 'salt');
  assert.deepEqual(add.map((o) => [o.order_no, o.date, o.total, o.cost, o.name_hash]).sort(), [['10', '2026-12-22', 449, 120, null], ['13', '2026-12-21', 599, 120, 'h13']]);
  assert.equal(left.length, 0);
  assert.deepEqual(job.orders.map((o) => [o.order_no, o.page]).sort(), [['10', 'unknown'], ['13', 'main']]);
  assert.deepEqual(lateDays(add, new Set(['10'])), [{ date: '2026-12-21', bills: 1, total: 599, no_customer: 0 }, { date: '2026-12-22', bills: 1, total: 449, no_customer: 1 }]);
  assert.equal((raw.prepare('SELECT COUNT(*) n FROM p365_orders').get() as any).n, 3);
  // Added once, it is known: the next morning finds nothing.
  await saveOrders(d1, add, AUTO_BY);
  let again = newLateJob('2026-12-20', '2026-12-22', dates, true);
  for (let i = 0; i < 12 && again.phase !== 'ready'; i++) again = await lateStep(d1, again, deps, 40);
  assert.equal(again.orders.length, 0);
});

test('late job: once a day, gives up after three failed steps, a Page365 error keeps its place', async () => {
  const j = (o: object) => ({ ...newLateJob('2026-12-15', '2026-12-22', ['2026-12-22'], false, new Date('2026-12-23T02:00:00Z')), ...o });
  assert.equal(lateAction(null, '2026-12-23'), 'new');
  assert.equal(lateAction(j({}), '2026-12-23'), 'step');
  assert.equal(lateAction(j({ phase: 'done' }), '2026-12-23'), 'skip');
  assert.equal(lateAction(j({ tries_failed: 3 }), '2026-12-23'), 'skip');
  assert.equal(lateAction(j({ phase: 'done' }), '2026-12-24'), 'new');
  const { d1 } = sqliteD1(SCHEMA);
  const r = await lateStep(d1, j({ page: 4 }), { get: async () => { throw new Error('ล็อกอิน Page365 หมดอายุ'); }, storedHashes: async () => new Map(), lookupHashes: async () => new Map() });
  assert.match(r.error!, /หมดอายุ/);
  assert.deepEqual([r.phase, r.page], ['list', 4]);
  assert.equal(newJob('2026-12-22', false).dates, undefined);
});
