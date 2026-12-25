import assert from 'node:assert/strict';
import { test } from 'node:test';
import { profit } from '../web/src/profit.ts';
import { makeLookup } from '../web/src/purchase.ts';
import { profitView } from '../web/src/pageView.ts';

test('/catalog/profit splits a Page365 order by line totals ("x3 THB 1107" is the line, not the piece)', () => {
  const r = profit({
    from: '2026-10-14', to: '2026-10-14', marketplace: [], sheetItems: [], spend: [], spendError: null, page365Days: ['2026-10-14'], mpFiles: [],
    page365: [{ order_no: '1', date: '2026-10-14', total: 1296, fee: 0, items: [
      { sku: 'A-PK-BK-30', name: 'A', qty: 1, price: 189 },
      { sku: 'B-PK-BK-32', name: 'B', qty: 3, price: 1107 },
    ] }],
  } as any, makeLookup([], new Map()), new Map());
  const rev = Object.fromEntries(r.products.map((p) => [p.label, Math.round(p.revenue)]));
  assert.deepEqual(rev, { A: 189, B: 1107 });
});

test('/catalog/profit/sku: campaign spend lands on the products it sold; products less loose ads = the total profit', () => {
  const item = (sku: string, price: number) => ({ sku, name: sku[0], qty: 1, price });
  const d = {
    from: '2026-12-20', to: '2026-12-21', marketplace: [], sheetItems: [], spendError: null, page365Days: ['2026-12-20'], mpFiles: [],
    split: { on: true, since: '2026-12-15' },
    // 21 Dec has no Page365 file: its spend counts nowhere
    spend: [{ date: '2026-12-20', spend: 400 }, { date: '2026-12-21', spend: 999 }], spend2: [{ date: '2026-12-20', spend: 50 }],
    campaigns: [{ id: 'c1', name: 'one', spend: 300 }, { id: 'c2', name: 'sold nothing', spend: 100 }],
    page365: [
      { order_no: '1', date: '2026-12-20', total: 400, fee: 20, cost: 100, page: 'main', campaign: 'c1', items: [item('A-PK-BK-30', 300), item('B-PK-BK-30', 100)] },
      { order_no: '2', date: '2026-12-20', total: 200, fee: 10, cost: 90, page: 'main', items: [item('A-PK-BK-30', 200)] },
      { order_no: '3', date: '2026-12-20', total: 200, fee: 10, cost: 90, page: 'second', items: [item('C-PK-BK-30', 200)] },
    ],
  } as any;
  const r = profit(profitView(d, 'all').data, makeLookup([], new Map()), new Map());
  const ads = Object.fromEntries(r.products.map((p) => [p.label, Math.round(p.ads)]));
  assert.deepEqual(ads, { A: 225, B: 75, C: 50 });
  assert.deepEqual([r.loose.total, r.loose.campaigns.map((c) => c.id)], [100, ['c2']]);
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);
  near(r.products.reduce((t, p) => t + p.net, 0) - r.loose.total, r.total.profit);
  for (const p of r.products) near(p.skus.reduce((t, s) => t + s.net, 0), p.net);
  // One page at a time: the other page's spend and campaigns stay out
  const one = (v: 'main' | 'second') => { const x = profit(profitView(d, v).data, makeLookup([], new Map()), new Map()); near(x.products.reduce((t, p) => t + p.net, 0) - x.loose.total, x.total.profit); return x.total.ads; };
  assert.deepEqual([one('main'), one('second')], [400, 50]);
});
