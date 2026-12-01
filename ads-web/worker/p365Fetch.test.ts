import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareDay, countsAsSale, fetchAction, manualFileFor, newJob, orderCost, sortPage, step, toUploaded, AUTO_BY, type DetailOrder, type ListOrder, type StepDeps } from './p365Fetch.ts';
import { normaliseOrders } from './p365.ts';

const bill = (id: number, created_at: string, stage = 'unpaid'): ListOrder => ({ id, no: 35000 + id, stage, created_at });

test('sortPage keeps the day (drafts too: read in full to see if they hold an order), leaves voided/expired out, and stops once a page is older than the day', () => {
  const page = [bill(5, '2026-11-30T01:00:00Z'), bill(4, '2026-11-29T13:00:00Z'), bill(3, '2026-11-29T05:00:00Z', 'draft'), bill(2, '2026-11-29T04:00:00Z', 'voided'), bill(1, '2026-11-28T16:59:00Z')];
  const r = sortPage('2026-11-29', page);
  assert.deepEqual(r.take.map((o) => o.id), [4, 3]);
  assert.deepEqual(r.skip.map((o) => o.stage), ['voided']);
  assert.equal(r.more, false); // fewer than 50: last page
  const full = Array.from({ length: 50 }, (_, i) => bill(100 + i, '2026-11-28T10:00:00Z'));
  assert.equal(sortPage('2026-11-29', full).more, false); // a whole page older than the day
  full[0] = bill(200, '2026-11-29T00:00:00Z');
  assert.equal(sortPage('2026-11-29', full).more, true);
});

const detail: DetailOrder = {
  id: 7, no: 35707, stage: 'unpaid', created_at: '2026-11-29T05:10:00.000Z', cod: true, customer_fbid: 'PSID1',
  total: 448, subtotal: 738, discount: 340, shipping_cost: 50,
  items: [{ name: '501/2  ยีนส์กระบอกเล็กผ้าไม่ยืดสีกรม Ni9', price: 369, quantity: 2, variant: { id: 11, code: '5012-PK-NV-34', product_id: 900 } }],
};

test('a bill becomes the export row: item detail parses the same, line total, COD, no name', async () => {
  const u = toUploaded(detail);
  assert.equal(u.item_detail, '501/2  ยีนส์กระบอกเล็กผ้าไม่ยืดสีกรม Ni9 (5012-PK-NV-34) x2 THB 738.0');
  assert.equal(u.payment, 'cod');
  assert.equal(u.profile_name, undefined);
  u.cost = 220; u.name_hash = 'h1'; delete u.psid;
  const { orders } = await normaliseOrders([u], 'salt');
  // Same as the stored row from เคน's 29 Nov file for an order like this one.
  assert.deepEqual(orders[0].items, [{ code: '5012', sku: '5012-PK-NV-34', name: '501/2  ยีนส์กระบอกเล็กผ้าไม่ยืดสีกรม Ni9', qty: 2, price: 738 }]);
  assert.equal(orders[0].units, 2);
  assert.equal(orders[0].date, '2026-11-29');
  assert.equal(orders[0].shipping, 50);
  assert.equal(orders[0].name_hash, 'h1');
});

test('a browser profile name still wins over a given hash (the upload path strips name_hash anyway)', async () => {
  const { orders } = await normaliseOrders([{ order_no: '1', created_at: '2026-11-29 10:00:00 +0700', total: 100, profile_name: 'Somchai', name_hash: 'forged' }], 'salt');
  assert.notEqual(orders[0].name_hash, 'forged');
});

test('order cost = variant cost × qty; unknown piece → null like a blank export cell', () => {
  const u = toUploaded(detail);
  assert.equal(orderCost(u, {}), null);
  assert.equal(orderCost(u, { '11': 110 }), 220);
  u.variants![0].cost = 105;
  assert.equal(orderCost(u, {}), 210);
});

test('a step keeps to its request budget and the job runs list → detail → cost → names → ready', async () => {
  const list = [bill(3, '2026-11-29T06:00:00Z'), bill(2, '2026-11-29T05:00:00Z', 'draft'), bill(1, '2026-11-29T04:00:00Z')];
  const calls: string[] = [];
  const deps: StepDeps = {
    get: async <T>(path: string) => {
      calls.push(path);
      if (path.startsWith('orders.json')) return { orders: path.endsWith('page=1') ? list : [] } as T;
      if (path.startsWith('products/')) return { variants: [{ id: 11, cost: 110 }] } as T;
      const id = Number(path.match(/orders\/(\d+)/)![1]);
      const l = list.find((o) => o.id === id)!;
      return { ...detail, id, no: 35000 + id, stage: l.stage, created_at: l.created_at, customer_fbid: `P${id}`, items: id === 2 ? [] : detail.items } as T;
    },
    storedHashes: async (ps) => new Map(ps.filter((p) => p === 'P1').map((p) => [p, 'stored-h'])),
    lookupHashes: async (ps) => new Map(ps.map((p) => [p, `meta-${p}`])),
  };
  let job = newJob('2026-11-29', true);
  job = await step(job, deps, 2);
  assert.equal(calls.length, 2); // list page + one bill
  assert.equal(job.phase, 'detail');
  while (job.phase !== 'ready' && job.steps < 10) job = await step(job, deps, 2);
  assert.equal(job.phase, 'ready');
  assert.equal(job.error, null);
  assert.deepEqual(job.orders.map((o) => o.order_no).sort(), ['35001', '35003']);
  assert.deepEqual(job.excluded, [{ no: 35002, stage: 'draft (ว่าง)' }]);
  assert.deepEqual(job.orders.map((o) => o.cost), [220, 220]);
  assert.deepEqual(Object.fromEntries(job.orders.map((o) => [o.order_no, o.name_hash])), { '35001': 'stored-h', '35003': 'meta-P3' });
  assert.ok(job.orders.every((o) => !('psid' in o)), 'PSIDs are dropped once hashed');
  assert.equal(calls.filter((c) => c.startsWith('products/')).length, 1, 'one product looked up once');
});

test('a Page365 error stops the step without losing what was read', async () => {
  const deps: StepDeps = { get: async () => { throw new Error('ล็อกอิน Page365 หมดอายุ'); }, storedHashes: async () => new Map(), lookupHashes: async () => new Map() };
  const job = await step(newJob('2026-11-29', false), deps);
  assert.match(job.error!, /หมดอายุ/);
  assert.equal(job.phase, 'list');
});

test('compareDay: totals, orders on one side only, differing numbers, same customer by hash', () => {
  const o = (no: string, total: number, units: number, name_hash: string | null, cost: number | null = 100) =>
    ({ order_no: no, total, units, shipping: 50, cost, payment: 'cod', name_hash, items: [{ code: 'X', sku: 'X-PK-A-30', name: '', qty: units, price: total }] });
  const c = compareDay('2026-11-29', [o('1', 449, 1, 'a'), o('2', 300, 1, 'b'), o('4', 200, 1, null)], [o('1', 449, 1, 'a'), o('2', 250, 1, 'z'), o('3', 199, 1, 'c')], [{ no: 9, stage: 'draft' }]);
  assert.equal(c.fetched.orders, 3);
  assert.equal(c.file!.revenue, 898);
  assert.deepEqual(c.only_fetched, ['4']);
  assert.deepEqual(c.only_file, ['3']);
  assert.equal(c.differ.length, 1);
  assert.match(c.differ[0].fields.join(' '), /ยอด 250 → 300/);
  assert.equal(c.same_customer, 1);
  assert.equal(c.other_customer, 1);
  assert.deepEqual(c.excluded, [{ stage: 'draft', n: 1 }]);
});

test('a file a person uploaded wins over the system fetch', () => {
  assert.equal(manualFileFor(null), false);
  assert.equal(manualFileFor(AUTO_BY), false);
  assert.equal(manualFileFor('ken@example.com'), true);
});

test('a draft that holds the order is a sale; an empty draft, a voided or an expired bill is not (1 Dec: 161 filled drafts were left out)', () => {
  assert.equal(countsAsSale({ stage: 'draft', total: 549, items: [{}] }), true);
  assert.equal(countsAsSale({ stage: 'draft', total: 0, items: [] }), false);
  assert.equal(countsAsSale({ stage: 'draft', total: 549, items: [] }), false);
  assert.equal(countsAsSale({ stage: 'unpaid', total: 549, items: [{}] }), true);
  assert.equal(countsAsSale({ stage: 'voided', total: 549, items: [{}] }), false);
  assert.equal(countsAsSale({ stage: 'expired', total: 549, items: [{}] }), false);
});

test('a bill deleted since the list was read (empty answer) is skipped, not an error', async () => {
  const list = [bill(2, '2026-11-29T05:00:00Z'), bill(1, '2026-11-29T04:00:00Z')];
  const deps: StepDeps = {
    get: async <T>(path: string) => {
      if (path.startsWith('orders.json')) return { orders: path.endsWith('page=1') ? list : [] } as T;
      if (path.startsWith('products/')) return { variants: [{ id: 11, cost: 110 }] } as T;
      if (path.includes('orders/2.json')) return null as T;
      return { ...detail, id: 1, no: 35001, created_at: '2026-11-29T04:00:00Z' } as T;
    },
    storedHashes: async () => new Map(), lookupHashes: async () => new Map(),
  };
  let job = newJob('2026-11-29', true);
  while (job.phase !== 'ready' && job.steps < 10) job = await step(job, deps, 10);
  assert.equal(job.error, null);
  assert.deepEqual(job.orders.map((o) => o.order_no), ['35001']);
});

test('the fetch repairs itself: an unsaved or stuck day is read again after 45 minutes, up to 4 attempts; a saved day is left alone', () => {
  const now = new Date('2026-12-02T03:00:00Z');
  const base = { date: '2026-12-01', steps: 7, error: null, started_at: '2026-12-02T01:00:00Z', finished_at: null, result: null };
  assert.equal(fetchAction(null, '2026-12-01', now), 'new');
  assert.equal(fetchAction({ ...base, date: '2026-11-30', phase: 'done' }, '2026-12-01', now), 'new');
  assert.equal(fetchAction({ ...base, phase: 'detail' }, '2026-12-01', now), 'step');
  assert.equal(fetchAction({ ...base, phase: 'done', result: { saved: true, why: '', orders: 206 }, finished_at: '2026-12-02T02:10:00Z' }, '2026-12-01', now), 'skip');
  const refused = { ...base, phase: 'done' as const, result: { saved: false, why: 'น้อยผิดปกติ', orders: 53 } };
  assert.equal(fetchAction({ ...refused, finished_at: '2026-12-02T02:30:00Z' }, '2026-12-01', now), 'skip'); // 30 min ago: wait
  assert.equal(fetchAction({ ...refused, finished_at: '2026-12-02T02:10:00Z' }, '2026-12-01', now), 'retry');
  assert.equal(fetchAction({ ...refused, finished_at: '2026-12-02T02:10:00Z', tries: 4 }, '2026-12-01', now), 'skip');
  assert.equal(fetchAction({ ...base, phase: 'detail', error: 'ล็อกอินหมดอายุ', steps: 20 }, '2026-12-01', now), 'retry');
});
