import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fillItems } from './fillItems.ts';
import { sqliteD1 } from './sqliteD1.ts';

const SCHEMA = `${String(readFileSync(new URL('../migrations/0010_p365_orders.sql', import.meta.url).pathname)).replace(/ALTER TABLE ad_referrals[^;]*;/, '')}
  CREATE TABLE actual_sales (date TEXT, orders INTEGER, pieces INTEGER, revenue REAL);`;

test('fills December bills only, money untouched; a changed total or an unreadable line is reported, not saved', async () => {
  const { d1, raw } = sqliteD1(SCHEMA);
  const add = (no: string, date: string, total: number, items = '[]', units = 0) =>
    raw.exec(`INSERT INTO p365_orders (order_no, date, created_at, total, cost, payment, units, items, match, uploaded_at) VALUES ('${no}', '${date}', '${date}T03:00:00Z', ${total}, 99, 'cod', ${units}, '${items}', 'none', 'x')`);
  add('1', '2026-12-24', 500); add('2', '2026-12-24', 300); add('3', '2026-12-24', 400); add('4', '2026-11-30', 500);
  add('5', '2026-12-24', 200, '[{"qty":2}]', 2);
  raw.exec("INSERT INTO actual_sales VALUES ('2026-12-24', 4, 2, 1400), ('2026-11-30', 1, 0, 500)");
  const line = (code: string, quantity: number) => ({ name: 'A', price: 100, quantity, variant: { id: 1, code, product_id: 1 } });
  const detail: Record<string, any> = { 1: { total: 500, items: [line('KZ070-PK-BK-4XL', 3)] }, 2: { total: 350, items: [line('Z013-PK-BK-L', 1)] }, 3: { total: 400, items: [line('Z013-PK-BK-L', 1), line('???', 1)] } };
  const calls: string[] = [];
  const get = async <T>(path: string) => {
    calls.push(path);
    const no = path.match(/search=(\d+)/)?.[1];
    if (no) return { orders: [{ id: Number(no), no: Number(no), created_at: '2026-12-24T03:00:00Z' }] } as T;
    const id = path.match(/orders\/(\d+)/)![1];
    return { id: Number(id), no: Number(id), stage: 'paid', created_at: '2026-12-24T03:00:00Z', ...detail[id] } as T;
  };
  const state = () => JSON.stringify([raw.prepare('SELECT order_no, total, cost, units, items FROM p365_orders ORDER BY 1').all(), raw.prepare('SELECT * FROM actual_sales ORDER BY 1').all()]);
  const before = state();
  const dry = await fillItems(d1, get);
  assert.deepEqual(dry.bills.map((b) => [b.order_no, b.units, !!b.why]), [['1', 3, false], ['2', 0, true], ['3', 0, true]]);
  assert.equal(state(), before, 'a dry run saves nothing');
  assert.equal((await fillItems(d1, get, { apply: true })).saved, 1);
  const rows = raw.prepare('SELECT order_no, total, cost, units FROM p365_orders ORDER BY 1').all().map((r: any) => Object.values(r));
  assert.deepEqual(rows, [['1', 500, 99, 3], ['2', 300, 99, 0], ['3', 400, 99, 0], ['4', 500, 99, 0], ['5', 200, 99, 2]]);
  assert.deepEqual(raw.prepare('SELECT date, orders, pieces, revenue FROM actual_sales ORDER BY 1').all().map((r: any) => Object.values(r)), [['2026-11-30', 1, 0, 500], ['2026-12-24', 4, 5, 1400]]);
  assert.ok(!calls.some((c) => c.includes('search=4')), 'November is not read');
});
