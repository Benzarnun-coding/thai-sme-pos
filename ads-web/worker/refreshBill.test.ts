import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { refreshBill } from './refreshBill.ts';
import { sqliteD1 } from './sqliteD1.ts';

const SCHEMA = `${String(readFileSync(new URL('../migrations/0010_p365_orders.sql', import.meta.url).pathname)).replace(/ALTER TABLE ad_referrals[^;]*;/, '')}
  CREATE TABLE actual_sales (date TEXT, orders INTEGER, pieces INTEGER, revenue REAL);`;

test('one bill takes its new amount, items and cost from Page365; credit and other bills stay', async () => {
  const { d1, raw } = sqliteD1(SCHEMA);
  for (const [no, total, units] of [['1', 50, 0], ['2', 500, 2]]) raw.exec(`INSERT INTO p365_orders (order_no, date, created_at, total, shipping, cost, payment, units, items, name_hash, campaign_id, match, uploaded_at)
    VALUES ('${no}', '2026-12-15', '2026-12-15T03:00:00Z', ${total}, 50, 0, 'cod', ${units}, '[]', 'h', 'c1', 'customer', 'x')`);
  raw.exec("INSERT INTO actual_sales VALUES ('2026-12-15', 2, 2, 550)");
  let code = 'KZ070-PK-BK-32', stage = 'paid';
  const get = async <T>(path: string) => {
    if (path.includes('search=')) return { orders: [{ id: 9, no: 1, created_at: '2026-12-15T03:00:00Z' }] } as T;
    if (path.startsWith('products/')) return { variants: [{ id: 7, cost: 120 }] } as T;
    return { id: 9, no: 1, stage, created_at: '2026-12-15T03:00:00Z', cod: true, total: 299, subtotal: 249, shipping_cost: 50, items: [{ name: 'A', price: 249, quantity: 1, variant: { id: 7, code, product_id: 3 } }] } as T;
  };
  const rows = () => raw.prepare('SELECT order_no, total, cost, units, name_hash, campaign_id, match FROM p365_orders ORDER BY 1').all().map((r: any) => Object.values(r));
  const before = JSON.stringify(rows());
  const dry = await refreshBill(d1, get, '1');
  assert.deepEqual([dry!.before.total, dry!.after!.total, dry!.after!.cost, dry!.after!.units, dry!.saved], [50, 299, 120, 1, false]);
  code = '???';
  assert.equal((await refreshBill(d1, get, '1', { apply: true }))!.saved, false);
  code = 'KZ070-PK-BK-32'; stage = 'voided';
  assert.equal((await refreshBill(d1, get, '1', { apply: true }))!.saved, false);
  assert.equal(JSON.stringify(rows()), before, 'a dry run, an unreadable line or a voided bill saves nothing');
  stage = 'paid';
  assert.equal((await refreshBill(d1, get, '1', { apply: true }))!.saved, true);
  assert.deepEqual(rows(), [['1', 299, 120, 1, 'h', 'c1', 'customer'], ['2', 500, 0, 2, 'h', 'c1', 'customer']]);
  assert.deepEqual(Object.values(raw.prepare('SELECT orders, pieces, revenue FROM actual_sales').get() as any), [2, 3, 799]);
  assert.equal(await refreshBill(d1, get, '77'), null);
});
