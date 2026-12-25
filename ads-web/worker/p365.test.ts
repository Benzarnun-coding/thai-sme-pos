import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actualByCampaign, creditOrders, hashName, normaliseOrders, parseExportTime, parseItems, type StoredOrder } from './p365.ts';

test('items are read from Page365 item detail', () => {
  const items = parseItems('501/3  ยีนส์กระบอกเล็กผ้าไม่ยืดสีดำ Ni9 (5013-PK-BL-30) (5013-PK-BL-30) x1 THB 369.0. NI9-1 ขาสั้นสีดำ (NI91-PK-BL-28) (NI91-PK-BL-28) x2 THB 319.');
  assert.deepEqual(items.map((i) => [i.code, i.sku, i.qty, i.price]), [['5013', '5013-PK-BL-30', 1, 369], ['NI91', 'NI91-PK-BL-28', 2, 319]]);
  assert.equal(items[0].name, '501/3  ยีนส์กระบอกเล็กผ้าไม่ยืดสีดำ Ni9');
  assert.deepEqual(parseItems(''), []);
});

test('E300 short codes read as the catalog SKU; an unknown colour stays unread', () => {
  const items = parseItems('E300/3 ขาสั้น (E300-328) (E300-328) x2 THB 698.0 E300/4 ขาสั้น (E300-436) x1 THB 349.0 E300 (E300-928) x1 THB 1.0 E300/3 (E3003-BB-MR-30) x1 THB 349.0');
  assert.deepEqual(items.map((i) => [i.code, i.sku, i.qty, i.price]), [['E3003', 'E3003-BB-MR-28', 2, 698], ['E3004', 'E3004-BB-BI-36', 1, 349], ['E3003', 'E3003-BB-MR-30', 1, 349]]);
});

test('export times carry their offset; the Bangkok day follows', async () => {
  assert.equal(parseExportTime('2026-10-08 23:30:00 +0700')!.toISOString(), '2026-10-08T16:30:00.000Z');
  const { orders, errors, skipped } = await normaliseOrders([
    { order_no: '28750.0', created_at: '2026-10-08 08:36:56 +0700', total: 877, shipping: 50, cost: 600, payment: 'cod', item_detail: '(NI91-PK-BL-28) x1 THB 319.', profile_name: ' Somchai  Jaidee ' },
    { order_no: '', created_at: '2026-10-08 08:36:56 +0700', total: 1 },
    { order_no: '28751', created_at: 'garbage', total: 1 },
    { order_no: '28752', created_at: '2026-10-08 09:28:43 +0700', total: 0, item_detail: 'เปลี่ยนของ (RETURN) (RE) x1 THB 0.0' },
  ], 'salt');
  assert.equal(errors.length, 2);
  assert.equal(skipped, 1, 'exchange slips are not orders');
  assert.equal(orders.length, 1);
  assert.equal(orders[0].order_no, '28750');
  assert.equal(orders[0].date, '2026-10-08');
  assert.equal(orders[0].units, 1);
  assert.equal(orders[0].name_hash, await hashName('somchai jaidee', 'salt'));
  assert.notEqual(orders[0].name_hash, await hashName('somchai jaidee', 'other-salt'));
});

const order = (no: string, hhmm: string, total: number, extra: Partial<StoredOrder> = {}): StoredOrder => ({
  order_no: no, date: '2026-10-08', created_at: `2026-10-08T${hhmm}:00+07:00`, total, subtotal: null, discount: null, shipping: 50, cost: null,
  payment: 'cod', paid_at: null, units: 1, items: [], name_hash: null, campaign_id: null, match: 'none', ...extra,
});

test('orders are credited by customer first, then by hour and value', () => {
  const orders = [
    order('1', '08:10', 877, { name_hash: 'h1' }),   // customer came from campaign B's ad
    order('2', '08:20', 249),
    order('3', '08:30', 549),
    order('4', '08:40', 399),
    order('5', '09:05', 1000),                         // nothing tagged for it: organic
  ];
  const hours = [
    { campaign_id: 'A', hour: '08:00', purchases: 2, value: 249 + 549 },
    { campaign_id: 'B', hour: '08:00', purchases: 2, value: 877 + 399 - 50 },   // one tagged without the COD fee
  ];
  const counts = creditOrders(orders, hours, [{ name_hash: 'h1', campaign_id: 'B', at: '2026-10-08T07:50:00+07:00' }]);
  assert.deepEqual(orders.map((o) => [o.order_no, o.campaign_id, o.match]), [
    ['1', 'B', 'customer'], ['2', 'A', 'exact'], ['3', 'A', 'exact'], ['4', 'B', 'exact'], ['5', null, 'none'],
  ]);
  assert.deepEqual(counts, { customer: 1, exact: 3, approx: 0, none: 1 });
  const by = actualByCampaign(orders, { cod_pct: 1, loss_pct: 1, ship: 18, vat_pct: 5, vat_base: 'total', bag: 1 });
  assert.equal(by.get('A')!.revenue, 798);
  // 7% of 798 + 2 × (18 + 1) — the team's per-order deductions
  assert.equal(Math.round(by.get('A')!.fees * 100) / 100, Math.round((798 * 0.07 + 38) * 100) / 100);
  assert.equal(by.get('B')!.orders, 2);
  assert.equal(by.get(null)!.revenue, 1000);
});

test('an order tagged in the next hour is still credited, marked approximate', () => {
  const orders = [order('1', '09:59', 549), order('2', '10:01', 549)];
  const hours = [{ campaign_id: 'A', hour: '10:00', purchases: 2, value: 1098 }];
  creditOrders(orders, hours, []);
  assert.deepEqual(orders.map((o) => [o.campaign_id, o.match]), [['A', 'approx'], ['A', 'approx']]);
});

test('duplicateBills: a wholesale bill opened twice is caught, small repeats and named customers are not (Max 2026-12-04)', async () => {
  const { duplicateBills } = await import('./p365.ts');
  const items = [{ code: '2041', sku: '2041-CM-MD-32', name: '204/1', qty: 23, price: 8487 }, { code: '2041', sku: '2041-CM-MD-34', name: '204/1', qty: 52, price: 19428 }];
  const o = (no: string, at: string, extra: any = {}) => ({ order_no: no, date: '2026-12-03', created_at: at, total: 26350.89, subtotal: null, discount: null, shipping: null, cost: null, payment: 'transfer', paid_at: null, units: 75, items, name_hash: null, campaign_id: null, match: 'none' as const, ...extra });
  const d = duplicateBills([o('36649', '2026-12-03T04:14:13Z'), o('36647', '2026-12-03T03:56:30Z'), o('36646', '2026-12-03T03:46:49Z', { total: 6352.59, units: 18, items: [items[0]] })]);
  assert.deepEqual(d.map((x) => [x.order.order_no, x.of]), [['36649', '36647']]);
  const small = [{ code: '5011', sku: '5011-PK-MD-28', name: '501/1', qty: 1, price: 369 }];
  assert.equal(duplicateBills([o('1', '2026-12-03T01:00:00Z', { units: 1, total: 199, items: small }), o('2', '2026-12-03T02:00:00Z', { units: 1, total: 199, items: small })]).length, 0);
  assert.equal(duplicateBills([o('1', '2026-12-03T01:00:00Z', { name_hash: 'a' }), o('2', '2026-12-03T02:00:00Z', { name_hash: 'a' })]).length, 0);
});

test('oddPriceBills: impossible prices are caught, real singles and wholesale bills are not (9 Dec 2026)', async () => {
  const { oddPriceBills, oddPriceWhy } = await import('./p365.ts');
  const b = (order_no: string, total: number, units: number) => ({ order_no, total, units });
  const got = oddPriceBills([
    b('38015', 4790253.43, 1), b('38017', 1898029, 1), b('38018', 1967895, 1), // the fetched bills of 9 Dec
    b('1', 649, 3), b('36647', 26350.89, 75), b('36898', 5200, 0), // a 3-piece order, a wholesale bill, a bill with no pieces read
    b('2', 150000, 0), b('3', 12000, 1), // no pieces and a six-figure total; one piece at 12,000
  ]);
  assert.deepEqual(got.map((o) => o.order_no), ['38015', '38017', '38018', '2', '3']);
  assert.equal(oddPriceWhy(b('38015', 4790253.43, 1)), 'ราคาผิดปกติ 4,790,253 บาท 1 ตัว — เช็กบิลใน Page365');
});

test('a wholesale bill (no customer, ≥ 10 pieces) is never credited to an ad by hour and value (Benz 2026-12-06)', () => {
  const big = { ...order('1', '10:56', 26350.89), units: 75 };
  const orders = [big, order('2', '10:58', 649)];
  creditOrders(orders, [{ campaign_id: 'A', hour: '10:00', purchases: 1, value: 26350 }], []);
  assert.equal(orders[0].match, 'none');
  assert.equal(orders[0].campaign_id, null);
});
