import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProfitData } from '../web/src/api.ts';
import { profitView } from '../web/src/pageView.ts';
import { profit } from '../web/src/profit.ts';
import { makeLookup } from '../web/src/purchase.ts';
import { dayNet } from './goal.ts';
import { orderFees, parseItems, type StoredOrder } from './p365.ts';
import { solveP365Costs } from './p365Costs.ts';
import { pagesLine, pageTotals, shopTotals } from './shopTotals.ts';

const fees = { cod_pct: 1, loss_pct: 1, ship: 15, vat_pct: 7, vat_base: 'after_ship' as const, bag: 1 };
const D = '2026-12-24', split = { on: true, since: '2026-12-15' };
const bill = (no: string, total: number, cost: number | null, page: 'main' | 'unknown', items: StoredOrder['items']): StoredOrder => ({
  order_no: no, date: D, created_at: `${D}T03:00:00Z`, total, subtotal: total, discount: 0, shipping: 50, cost, payment: 'cod', paid_at: null,
  units: items.reduce((n, i) => n + i.qty, 0), items, name_hash: null, campaign_id: page === 'main' ? '1' : null, match: page === 'main' ? 'customer' : 'none', page,
});
const item = (sku: string, qty: number, price: number) => ({ code: sku.split('-')[0], sku, name: sku, qty, price });
const row = (sku: string, cost: number) => ({ tab: 'PK', sku, spu: sku.slice(0, sku.lastIndexOf('-')), code: sku.split('-')[0], name: sku, color: 'MD', size: '36', cost, price: null }) as any;

test('overview, goal and profit page show the same money for the same day', () => {
  const orders = [
    bill('1', 599, 330, 'main', [item('5011-PK-MD-36', 3, 1107)]),
    bill('2', 699, 405, 'main', []), // items unreadable
    bill('3', 500, 260, 'unknown', [item('5011-PK-MD-36', 1, 369), item('ZZZ-PK-MD-30', 1, 200)]), // one product not in the catalog
  ];
  const second = { rows: [{ date: D, spend: 100 }], error: null };
  const t = shopTotals(orders, fees, 400, second, [D], split);
  const data = {
    from: D, to: D, marketplace: [], sheetItems: [], spend: [{ date: D, spend: 400 }], spendError: null, split, spend2: second.rows, spend2Error: null, page365Days: [D], mpFiles: [],
    page365: orders.map((o) => ({ order_no: o.order_no, date: o.date, total: o.total, fee: orderFees(o, fees), cost: o.cost, page: o.page, items: o.items })),
  } as unknown as ProfitData;
  const p = profit(profitView(data, 'all').data, makeLookup([row('5011-PK-MD-36', 110)], new Map()), new Map());
  const g = dayNet(D, orders, fees, 500);
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);
  assert.equal(t.revenue, 1798);
  near(p.total.revenue, t.revenue); near(p.total.cost, t.cost); near(p.total.fees, t.fees); near(p.total.ads, t.ads); near(p.total.profit, t.net); near(g.net, t.net);
  assert.equal(p.total.orders, t.orders);
  near(p.products.reduce((s, x) => s + x.cost, 0), 995); // products add up to the total
  near(p.products.reduce((s, x) => s + x.revenue, 0), 1798);
  assert.equal(p.total.unpriced, 0);
  assert.equal(pagesLine(t.pages), 'เพจหลัก 2 บิล 1,298 · ไม่ทราบเพจ 1 บิล 500');
});

test("page two's unreadable spend is said, never counted as 0 spent", () => {
  const t = shopTotals([], fees, 10, { rows: null, error: 'x' }, [D], split);
  assert.deepEqual([t.ads, t.ads_second, t.ads_second_error], [10, null, 'x']);
  assert.equal(shopTotals([], fees, 10, null, [D], { on: false, since: '' }).pages, null);
});

test('letter sizes are read (KZ070-…-4XL had no items before)', () => {
  const items = parseItems('KZ-070 ขาจั้ม (KZ070-PK-BL-4XL) (KZ070-PK-BL-4XL) x2 THB 858.0 หมวก (6661-BB-WTBL-FE) x1 THB 99.0 501/1 (5011-PK-MD-34) x1 THB 369.0');
  assert.deepEqual(items.map((i) => [i.code, i.sku, i.qty]), [['KZ070', 'KZ070-PK-BL-4XL', 2], ['6661', '6661-BB-WTBL-FE', 1], ['5011', '5011-PK-MD-34', 1]]);
});

test('each letter size learns its own cost', () => {
  const o = (sku: string, cost: number) => ({ cost, items: [{ sku, qty: 1 }] });
  const { solved } = solveP365Costs([o('TS01-AM-BL-L', 70), o('TS01-AM-BL-L', 70), o('TS01-AM-BL-L', 70), o('TS01-AM-BL-L', 70), o('TS01-AM-BL-2XL', 95)]);
  assert.deepEqual(solved.map((s) => [s.band, s.cost]).sort(), [['2XL', 95], ['L', 70]]);
});

test("each page's board adds up to the shop's total", () => {
  const bills = [bill('1', 599, 330, 'main', []), { ...bill('2', 699, 405, 'main', []), page: 'second' as const }, bill('3', 500, 260, 'unknown', [])];
  const second = { rows: [{ date: D, spend: 100 }], error: null };
  const all = shopTotals(bills, fees, 400, second, [D], split), by = pageTotals(bills, fees, 400, second, [D], split)!;
  for (const k of ['revenue', 'orders', 'cost', 'fees', 'ads', 'net'] as const) assert.ok(Math.abs(by.main[k] + by.second[k] + by.unknown[k] - all[k]) < 0.01, k);
  assert.deepEqual([by.main.ads, by.second.ads, by.unknown.ads, by.second.revenue], [400, 100, 0, 699]);
  assert.equal(pageTotals(bills, fees, 400, { rows: null, error: 'x' }, [D], split)!.second.ads_second_error, 'x');
  assert.equal(pageTotals(bills, fees, 400, null, [D], { on: false, since: '' }), null);
});
