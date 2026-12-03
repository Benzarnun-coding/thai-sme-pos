import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addExclusion, listExclusions, parseOrderNo, partitionExcluded, readExclusion, removeExclusion } from './p365Exclude.ts';
import { sqliteD1 } from './sqliteD1.ts';

const schema = `
CREATE TABLE p365_orders (
  order_no TEXT PRIMARY KEY, date TEXT NOT NULL, created_at TEXT NOT NULL, total REAL NOT NULL,
  subtotal REAL, discount REAL, shipping REAL, cost REAL, payment TEXT, paid_at TEXT,
  units INTEGER NOT NULL, items TEXT NOT NULL, name_hash TEXT, campaign_id TEXT,
  match TEXT NOT NULL DEFAULT 'none', uploaded_at TEXT NOT NULL
);
CREATE TABLE p365_uploads (date TEXT PRIMARY KEY, orders INTEGER NOT NULL, uploaded_by TEXT NOT NULL, uploaded_at TEXT NOT NULL);
CREATE TABLE actual_sales (
  date TEXT PRIMARY KEY, orders INTEGER, pieces INTEGER, revenue REAL,
  note TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
);
${readFileSync(new URL('../migrations/0083_p365_exclusions.sql', import.meta.url).pathname, 'utf8')}
`;

test('a bill number is digits only, and a reason is required', () => {
  assert.equal(parseOrderNo('#36649'), '36649');
  assert.equal(parseOrderNo('36649.0'), '36649');
  assert.equal(parseOrderNo('36649 '), '36649');
  assert.equal(parseOrderNo('WI1'), null);
  assert.equal(parseOrderNo(''), null);
  assert.deepEqual(readExclusion({ order_no: '#36649', reason: '  บิลซ้ำของ  #36647  ' }), { order_no: '36649', reason: 'บิลซ้ำของ #36647' });
  assert.deepEqual(readExclusion({ order_no: '36649', reason: 'ซ' }), { error: 'ต้องบอกเหตุผลสั้นๆ ว่าทำไมไม่นับ' });
  assert.deepEqual(readExclusion({ order_no: 'ไม่ใช่เลข', reason: 'บิลซ้ำ' }), { error: 'เลขบิลต้องเป็นตัวเลข' });
});

test('the same total on another bill is kept', () => {
  const orders = [
    { order_no: '36646', total: 6352.59 },
    { order_no: '36647', total: 26350.89 },
    { order_no: '36649', total: 26350.89 },
  ];
  const { keep, dropped } = partitionExcluded(orders, new Set(['36649']));
  assert.deepEqual(dropped.map((o) => o.order_no), ['36649']);
  assert.deepEqual(keep.map((o) => o.order_no), ['36646', '36647']);
});

test('excluding a stored duplicate drops only that bill and recomputes the day', async () => {
  const { d1 } = sqliteD1(schema);
  const at = '2026-12-03T02:00:00.000Z';
  const row = (no: string, total: number, units: number) =>
    d1.prepare('INSERT INTO p365_orders (order_no, date, created_at, total, units, items, match, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(no, '2026-12-03', at, total, units, '[]', 'none', at).run();
  await row('36646', 6352.59, 1);
  await row('36647', 26350.89, 75);
  await row('36649', 26350.89, 75);
  await d1.prepare('INSERT INTO p365_uploads (date, orders, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?)').bind('2026-12-03', 3, 'auto:page365', at).run();
  await d1.prepare('INSERT INTO actual_sales (date, orders, pieces, revenue, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('2026-12-03', 3, 151, 6352.59 + 26350.89 + 26350.89, 'ดึงจาก Page365 เอง', 'auto:page365', at).run();

  const ahead = await addExclusion(d1, '36650', 'บิลซ้ำ ยังไม่เข้าตาราง', 'benz');
  assert.equal(ahead.removed, false);
  assert.equal((await listExclusions(d1)).length, 1);

  const r = await addExclusion(d1, '36649', 'บิลซ้ำของ #36647', 'benz');
  assert.equal(r.removed, true);
  assert.equal(r.date, '2026-12-03');
  assert.equal(r.snapshot?.orders, 2);
  assert.equal(r.snapshot?.pieces, 76);
  assert.ok(Math.abs((r.snapshot?.revenue ?? 0) - 32703.48) < 0.001);

  const left = await d1.prepare('SELECT order_no, total FROM p365_orders ORDER BY order_no').all<{ order_no: string; total: number }>();
  assert.deepEqual(left.results.map((o) => o.order_no), ['36646', '36647']);
  const sales = await d1.prepare('SELECT orders, pieces, revenue, note FROM actual_sales WHERE date = ?').bind('2026-12-03').first<{ orders: number; pieces: number; revenue: number; note: string }>();
  assert.equal(sales?.orders, 2);
  assert.equal(sales?.pieces, 76);
  assert.ok(Math.abs((sales?.revenue ?? 0) - 32703.48) < 0.001);
  assert.match(sales?.note ?? '', /ไม่นับ/);
  const up = await d1.prepare('SELECT orders FROM p365_uploads WHERE date = ?').bind('2026-12-03').first<{ orders: number }>();
  assert.equal(up?.orders, 2);

  assert.equal(await removeExclusion(d1, '36649'), true);
  assert.equal(await removeExclusion(d1, '36649'), false);
  const still = await d1.prepare('SELECT order_no FROM p365_orders WHERE order_no = ?').bind('36649').first<{ order_no: string }>();
  assert.equal(still, null);
});
