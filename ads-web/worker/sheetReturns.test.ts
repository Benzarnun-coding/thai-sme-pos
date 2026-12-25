import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import { sqliteD1 } from './sqliteD1.ts';
import { trackHash } from '../web/src/returns.ts';
import {
  CONFIRMED_TEXT, bkkConfirmStamp, conditionFlags, confirmAndWrite, decideSheetReturns, MAX_DECIDE, isDupMatch, isMissMatch,
  locOfReturnSku, matchingScanRows, parseReturnItems, parseReturnOrders, parseScanRows, syncSheetReturns, writeSheetConfirm,
} from './sheetReturns.ts';
import { writeSheetValues } from './googleSheets.ts';

const mig = (f: string) => readFileSync(new URL(`../migrations/${f}`, import.meta.url).pathname, 'utf8');

test('parseReturnItems reads SKU x qty, trims spaces, keeps ?', () => {
  assert.deepEqual(parseReturnItems('5012-PK-NV-34 x1, 5013-PK-BL-34 x1'), [
    { sku: '5012-PK-NV-34', qty: 1 }, { sku: '5013-PK-BL-34', qty: 1 },
  ]);
  assert.deepEqual(parseReturnItems('J419-BB-BR -30 x1'), [{ sku: 'J419-BB-BR-30', qty: 1 }]);
  assert.deepEqual(parseReturnItems('? x1'), [{ sku: '?', qty: 1 }]);
  assert.deepEqual(parseReturnItems('NI95-PK-GY-34 x2'), [{ sku: 'NI95-PK-GY-34', qty: 2 }]);
});

test('warehouse comes from the SKU tab part, including codes with an extra hyphen', () => {
  assert.equal(locOfReturnSku('5011-PK-MD-29'), 'pk');
  assert.equal(locOfReturnSku('1074-BB-GN-28'), 'bb');
  assert.equal(locOfReturnSku('ST07-CM-CR-34'), 'cm');
  assert.equal(locOfReturnSku('NI8-2-PK-NV-28'), 'pk');
  assert.equal(locOfReturnSku('???'), null);
});

test('scan rows keep sheet row numbers; duplicates and misses are recognised', () => {
  const scans = parseScanRows([
    ['เลขที่สแกน', 'เวลาสแกน', 'สภาพ', 'ผู้สแกน', 'หมายเหตุ', 'ผลจับคู่', 'เลขออเดอร์ที่จับคู่', 'สถานะคืนเข้าสต็อก'],
    ['JTTH1', '30-11', 'ครบ', 'Mos', '', '✅ 111 / ร้าน', '111'],
    ['JTTH1', '', '', '', '', '🔁 ซ้ำ – ยิงไปแล้ว (111)', '111'],
    ['JTTH2', '', '', '', '', '❓ ไม่พบในรายการ – ให้ยิงเลขออเดอร์แทน', ''],
  ]);
  assert.equal(scans[0].row, 2);
  assert.equal(scans[0].order_id, '111');
  assert.equal(isDupMatch(scans[1].match), true);
  assert.equal(isMissMatch(scans[2].match, scans[2].order_id), true);
  assert.deepEqual(matchingScanRows(scans, '111', ['JTTH1']), [2, 3]);
});

test('return list includes ยกเลิกก่อนส่ง and SKU column I', () => {
  const orders = parseReturnOrders([
    ['เลขออเดอร์', 'แพลตฟอร์ม', 'ร้าน', 'ขนส่ง', 'เลขพัสดุ', 'เลขพัสดุขากลับ', 'ประเภท', 'เหตุผล', 'สินค้า (รหัส x จำนวน)', 'จำนวนชิ้น'],
    ['A1', 'Shopee', 'ร้าน', 'J&T', 'TH1', '', 'ยกเลิกก่อนส่ง', '', '5012-PK-NV-32 x1', '1'],
    ['A2', 'Shopee', 'ร้าน', 'J&T', 'TH2', '', 'ยกเลิกหลังส่ง', '', '? x1', '1'],
  ]);
  assert.equal(orders.get('A1')?.order_type, 'ยกเลิกก่อนส่ง');
  assert.equal(orders.get('A1')?.items_raw, '5012-PK-NV-32 x1');
  assert.equal(orders.get('A2')?.items_raw, '? x1');
});

test('damaged / incomplete condition is a review flag', () => {
  assert.deepEqual(conditionFlags('ครบ'), []);
  assert.deepEqual(conditionFlags('เสียหาย'), ['สภาพ: เสียหาย']);
  assert.deepEqual(conditionFlags('ไม่ครบ'), ['สภาพ: ไม่ครบ']);
});

test('confirm stamp is Bangkok time plus the approver', () => {
  const s = bkkConfirmStamp('benz@x', new Date('2026-12-24T04:18:00Z'));
  assert.equal(s, '2026-12-24 11:18 · benz@x');
});

const schema = `
CREATE TABLE catalog (tab TEXT, sku TEXT, pos INTEGER, spu TEXT, code TEXT, name TEXT, color TEXT, size TEXT, wh TEXT, cost REAL, price REAL, image TEXT, shop TEXT, alias TEXT, shop_price REAL, old_code TEXT, PRIMARY KEY (tab, sku));
CREATE TABLE stock_locs (loc TEXT NOT NULL, sku TEXT NOT NULL, PRIMARY KEY (loc, sku));
CREATE TABLE stock_moves (id INTEGER PRIMARY KEY AUTOINCREMENT, loc TEXT NOT NULL, sku TEXT NOT NULL, qty INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL);
` + mig('0061_stock_returns.sql') + mig('0087_sheet_returns.sql');

function csv(rows: string[][]): string {
  return rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
}

test('sync pulls scanned rows into pending; confirm adds stock once; skip does not; scan-card parcels are not doubled', async () => {
  const { d1, raw } = sqliteD1(schema);
  raw.exec(`
    INSERT INTO stock_locs VALUES ('pk', '5012-PK-NV-32'), ('pk', 'Ni95-PK-GY-34');
    INSERT INTO catalog (tab, sku, pos, spu, code, name, size) VALUES ('BB', '1074-BB-GN-28', 1, '1074', '1074', '', '28');
  `);
  const scan = csv([
    ['เลขที่สแกน', 'เวลา', 'สภาพ', 'ผู้สแกน', 'หมายเหตุ', 'ผลจับคู่', 'เลขออเดอร์'],
    ['THAAA', '', 'ครบ', 'Mos', '', '✅ ORD1 / ร้าน', 'ORD1'],
    ['THBBB', '', 'ครบ', 'Mos', '', '✅ ORD2 / ร้าน', 'ORD2'],
    ['THCCC', '', 'เสียหาย', '', '', '✅ ORD3 / ร้าน', 'ORD3'],
    ['THDDD', '', '', '', '', '❓ ไม่พบในรายการ', ''],
    ['THEEE', '', 'ครบ', '', '', '✅ ORD4 / ร้าน', 'ORD4'],
  ]);
  const list = csv([
    ['เลขออเดอร์', 'p', 'ร้าน', 'ขนส่ง', 'เลขพัสดุ', 'กลับ', 'ประเภท', 'เหตุผล', 'สินค้า (รหัส x จำนวน)', 'จำนวนชิ้น'],
    ['ORD1', '', 'ร้าน', '', 'THAAA', '', 'ยกเลิกก่อนส่ง', '', '5012-PK-NV-32 x1', '1'],
    ['ORD2', '', 'ร้าน', '', 'THBBB', '', 'ยกเลิกหลังส่ง', '', 'NI95-PK-GY-34 x1', '1'],
    ['ORD3', '', 'ร้าน', '', 'THCCC', '', 'คืนสินค้า-คืนเงิน', '', '1074-BB-GN-28 x2', '2'],
    ['ORD4', '', 'ร้าน', '', 'THEEE', '', 'ยกเลิกหลังส่ง', '', '? x1', '1'],
  ]);
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const u = String(url);
    if (u.includes('gid=234060947')) return new Response(scan, { headers: { 'content-type': 'text/csv' } });
    if (u.includes('gid=1918706931')) return new Response(list, { headers: { 'content-type': 'text/csv' } });
    return new Response('no', { status: 404 });
  }) as typeof fetch;
  try {
    const hash = await trackHash('THBBB');
    raw.exec(`INSERT INTO stock_returns (loc, sku, qty, track_hash, track_tail, status, created_by, created_at, decided_by, decided_at)
      VALUES ('pk', 'Ni95-PK-GY-34', 1, '${hash}', 'HBBB', 'approved', 'scan', 't', 'scan', 't')`);
    const r = await syncSheetReturns(d1, 'staff');
    assert.equal(r.added, 5);
    const pending = raw.prepare("SELECT order_id, problems, items, flags, order_type FROM stock_sheet_returns WHERE status='pending' ORDER BY order_id").all() as any[];
    const by = Object.fromEntries(pending.map((p) => [p.order_id, p]));
    assert.equal(by.ORD1.order_type, 'ยกเลิกก่อนส่ง');
    assert.deepEqual(JSON.parse(by.ORD1.problems), []);
    assert.equal(JSON.parse(by.ORD2.items)[0].sku, 'Ni95-PK-GY-34');
    assert.ok(JSON.parse(by.ORD2.problems).includes('เคยคืนเข้าสต็อกแล้ว'));
    assert.deepEqual(JSON.parse(by.ORD3.flags), ['สภาพ: เสียหาย']);
    assert.ok(JSON.parse(by['?:THDDD'].problems).includes('จับคู่เลขออเดอร์ไม่ได้'));
    assert.ok(JSON.parse(by.ORD4.problems).some((p: string) => p.includes('?')));

    const id1 = (raw.prepare("SELECT id FROM stock_sheet_returns WHERE order_id='ORD1'").get() as { id: number }).id;
    await decideSheetReturns(d1, [id1], true, 'owner');
    const moves = raw.prepare("SELECT loc, sku, qty, ref, note FROM stock_moves WHERE kind='in'").all() as any[];
    assert.equal(moves.length, 1);
    assert.equal(moves[0].sku, '5012-PK-NV-32');
    assert.equal(moves[0].ref, 'sheet-return:ORD1');
    assert.equal((await decideSheetReturns(d1, [id1], true, 'owner')).errors[0].error, 'รายการนี้ตัดสินไปแล้ว');
    assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM stock_moves WHERE kind='in'").get() as { n: number }).n, 1);

    const id2 = (raw.prepare("SELECT id FROM stock_sheet_returns WHERE order_id='ORD2'").get() as { id: number }).id;
    await decideSheetReturns(d1, [id2], true, 'owner');
    assert.equal((raw.prepare("SELECT status FROM stock_sheet_returns WHERE id=?").get(id2) as { status: string }).status, 'already');
    assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM stock_moves WHERE sku='Ni95-PK-GY-34'").get() as { n: number }).n, 0);

    const id4 = (raw.prepare("SELECT id FROM stock_sheet_returns WHERE order_id='ORD4'").get() as { id: number }).id;
    assert.equal((await decideSheetReturns(d1, [id4], true, 'owner')).ok, 0);
    const idMiss = (raw.prepare("SELECT id FROM stock_sheet_returns WHERE order_id='?:THDDD'").get() as { id: number }).id;
    await decideSheetReturns(d1, [idMiss], false, 'owner');
    assert.equal((raw.prepare('SELECT status FROM stock_sheet_returns WHERE id=?').get(idMiss) as { status: string }).status, 'rejected');
  } finally { globalThis.fetch = orig; }
});

test('write-back sets only H and I, and a missing key does not roll back the confirm', async () => {
  const { d1, raw } = sqliteD1(schema);
  raw.exec(`INSERT INTO stock_locs VALUES ('pk', '5012-PK-NV-32');`);
  const scan = csv([
    ['เลขที่สแกน', 'เวลา', 'สภาพ', 'ผู้สแกน', 'หมายเหตุ', 'ผลจับคู่', 'เลขออเดอร์', '', ''],
    ['THAAA', '', 'ครบ', '', '', '✅ ORD1 / ร้าน', 'ORD1', '', ''],
  ]);
  const list = csv([
    ['เลขออเดอร์', 'p', 'ร้าน', 'ขนส่ง', 'เลขพัสดุ', 'กลับ', 'ประเภท', 'เหตุผล', 'สินค้า (รหัส x จำนวน)', 'จำนวนชิ้น'],
    ['ORD1', '', 'ร้าน', '', 'THAAA', '', 'ยกเลิกก่อนส่ง', '', '5012-PK-NV-32 x1', '1'],
  ]);
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const u = String(url);
    if (u.includes('export?format=csv') && u.includes('gid=234060947')) return new Response(scan, { headers: { 'content-type': 'text/csv' } });
    if (u.includes('export?format=csv') && u.includes('gid=1918706931')) return new Response(list, { headers: { 'content-type': 'text/csv' } });
    return new Response('no', { status: 404 });
  }) as typeof fetch;
  try {
    await syncSheetReturns(d1, 'staff');
    const id = (raw.prepare("SELECT id FROM stock_sheet_returns WHERE order_id='ORD1'").get() as { id: number }).id;
    const out = await confirmAndWrite(d1, {}, [id], 'owner');
    assert.equal(out.decided.ok, 1);
    assert.equal(out.sheet.errors.length, 1);
    assert.equal((raw.prepare('SELECT status FROM stock_sheet_returns WHERE id=?').get(id) as { status: string }).status, 'approved');
    assert.equal((raw.prepare("SELECT COUNT(*) AS n FROM stock_moves WHERE kind='in'").get() as { n: number }).n, 1);
    assert.match((raw.prepare('SELECT sheet_status FROM stock_sheet_returns WHERE id=?').get(id) as { sheet_status: string }).sheet_status, /^error:/);
  } finally { globalThis.fetch = orig; }

  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = JSON.stringify({ client_email: 'kb@x.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const calls: { url: string; body?: string }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? String(init.body) : undefined });
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'T' }));
    if (String(url).includes('/values/')) {
      return new Response(JSON.stringify({ values: [
        ['เลขที่สแกน', 'เวลา', 'สภาพ', 'ผู้สแกน', 'หมายเหตุ', 'ผลจับคู่', 'เลขออเดอร์', 'สถานะคืนเข้าสต็อก', 'เวลายืนยันเข้าสต็อก'],
        ['THAAA', '', 'ครบ', '', '', '✅ ORD1 / ร้าน', 'ORD1'],
      ] }));
    }
    return new Response('{}');
  }) as typeof fetch;
  try {
    const row = {
      id: 1, order_id: 'ORD1', tracks: ['THAAA'], condition: 'ครบ', note: '', scanner: '', scanned_at: '', order_type: '', shop: '',
      items_raw: '', items: [], problems: [], flags: [], sheet_rows: [2], sheet_status: '', status: 'approved' as const,
      created_by: '', created_at: '', decided_by: 'owner', decided_at: '',
    };
    await writeSheetConfirm({ GOOGLE_SA_KEY: key }, [row], 'owner');
    const write = calls.find((c) => c.url.includes('batchUpdate'));
    assert.ok(write);
    const body = JSON.parse(write!.body!);
    assert.equal(body.valueInputOption, 'RAW');
    assert.deepEqual(body.data.map((d: { range: string }) => d.range), ["'สแกนรับของ'!H2", "'สแกนรับของ'!I2"]);
    assert.equal(body.data[0].values[0][0], CONFIRMED_TEXT);
    assert.match(body.data[1].values[0][0], /owner$/);
    assert.ok(!JSON.stringify(body.data).includes('!A'));
    assert.ok(!JSON.stringify(body.data).includes('!F'));
    assert.ok(!JSON.stringify(body.data).includes('!G'));
  } finally { globalThis.fetch = orig; }
});

test('writeSheetValues posts a batch of ranges', async () => {
  const calls: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string) => { calls.push(String(url)); return new Response('{}'); }) as typeof fetch;
  try {
    await writeSheetValues('T', 'SHEET', [{ range: "'สแกนรับของ'!H2", values: [['x']] }]);
    assert.match(calls[0], /spreadsheets\/SHEET\/values:batchUpdate/);
  } finally { globalThis.fetch = orig; }
});

/** Counts D1 queries: statements prepared, however they are run. */
function counted(d1: D1Database): { db: D1Database; n: () => number } {
  let n = 0;
  return { db: { prepare: (q: string) => { n++; return d1.prepare(q); }, batch: d1.batch } as unknown as D1Database, n: () => n };
}

test('a sheet as big as the real one: pull and confirm stay far under D1\'s queries per request', async () => {
  const { d1, raw } = sqliteD1(schema);
  raw.exec("INSERT INTO stock_locs VALUES ('pk', '5012-PK-NV-32')");
  const nums = Array.from({ length: 950 }, (_, i) => i);
  const scan = csv([['h'], ...nums.map((i) => [`TH${i}`, '', i < 60 ? 'ครบ' : '', '', '', `✅ O${i} / ร้าน`, `O${i}`])]);
  const list = csv([['h'], ...nums.map((i) => [`O${i}`, '', 'ร้าน', '', `TH${i}`, '', 'ยกเลิกหลังส่ง', '', '5012-PK-NV-32 x1', '1'])]);
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string) => new Response(String(url).includes('gid=234060947') ? scan : list, { headers: { 'content-type': 'text/csv' } })) as typeof fetch;
  try {
    const c = counted(d1);
    assert.equal((await syncSheetReturns(c.db, 'staff')).added, 950);
    assert.ok(c.n() < 20, `pull used ${c.n()} queries`);
    const again = await syncSheetReturns(d1, 'staff');
    assert.deepEqual([again.added, again.updated], [0, 950]);
    const ids = (raw.prepare("SELECT id FROM stock_sheet_returns WHERE condition = 'ครบ' ORDER BY id").all() as { id: number }[]).map((r) => r.id);
    await assert.rejects(() => decideSheetReturns(d1, ids, true, 'owner'), /ไม่เกิน/);
    const c2 = counted(d1);
    const out = await confirmAndWrite(c2.db, {}, ids.slice(0, MAX_DECIDE), 'owner');
    assert.equal(out.decided.ok, MAX_DECIDE);
    assert.ok(c2.n() < 20, `confirm used ${c2.n()} queries`);
    assert.equal((raw.prepare('SELECT SUM(qty) AS n FROM stock_moves').get() as { n: number }).n, MAX_DECIDE);
    const third = await syncSheetReturns(d1, 'staff');
    assert.equal(third.skipped, MAX_DECIDE);
  } finally { globalThis.fetch = orig; }
});

function twoWarehouses() {
  const { d1, raw } = sqliteD1(schema);
  raw.exec("INSERT INTO stock_locs VALUES ('pk', 'A-PK-X-30'); INSERT INTO catalog (tab, sku) VALUES ('BB', 'B-BB-X-30')");
  raw.prepare("INSERT INTO stock_sheet_returns (id, order_id, track_hashes, condition, items, created_by, created_at) VALUES (1, 'O1', '[\"h1\"]', 'ครบ', ?, 't', 't')").run(JSON.stringify([
    { sku: 'A-PK-X-30', qty: 1, loc: 'pk', known: true }, { sku: 'B-BB-X-30', qty: 2, loc: 'bb', known: true },
  ]));
  const moves = () => (raw.prepare('SELECT loc, sku, qty FROM stock_moves ORDER BY id').all() as any[]).map((m) => `${m.loc} ${m.sku} ${m.qty}`);
  const status = () => (raw.prepare('SELECT status FROM stock_sheet_returns WHERE id = 1').get() as { status: string }).status;
  return { d1, raw, moves, status };
}

test('an order from two warehouses goes in whole or not at all, and can be confirmed again after a refusal', async () => {
  const { d1, raw, moves, status } = twoWarehouses();
  raw.exec('DELETE FROM catalog');
  assert.match((await decideSheetReturns(d1, [1], true, 'owner')).errors[0].error, /B-BB-X-30/);
  assert.deepEqual([moves(), status()], [[], 'pending']);
  raw.exec("INSERT INTO catalog (tab, sku) VALUES ('BB', 'B-BB-X-30')");
  assert.equal((await decideSheetReturns(d1, [1], true, 'owner')).ok, 1);
  assert.deepEqual([moves(), status()], [['pk A-PK-X-30 1', 'bb B-BB-X-30 2'], 'approved']);
});

test('the database failing half way leaves nothing in stock and the order still pending', async () => {
  const { d1, raw, moves, status } = twoWarehouses();
  raw.exec("CREATE TRIGGER boom BEFORE INSERT ON stock_returns BEGIN SELECT RAISE(ABORT, 'boom'); END");
  await assert.rejects(() => decideSheetReturns(d1, [1], true, 'owner'), /boom/);
  assert.deepEqual([moves(), status()], [[], 'pending']);
  raw.exec('DROP TRIGGER boom');
  assert.equal((await decideSheetReturns(d1, [1], true, 'owner')).ok, 1);
  assert.equal(moves().length, 2);
});

test('someone else confirming between the check and the write adds nothing twice', async () => {
  const { d1, raw, moves } = twoWarehouses();
  let batches = 0;
  const racing = { prepare: d1.prepare, batch: (l: any) => {
    if (++batches === 3) raw.exec("UPDATE stock_sheet_returns SET status = 'approved'"); // the write batch
    return d1.batch(l);
  } } as unknown as D1Database;
  const out = await decideSheetReturns(racing, [1], true, 'owner');
  assert.equal(batches, 3);
  assert.deepEqual([out.ok, out.errors.length, moves()], [0, 1, []]);
});

test('a blank or bad condition is refused in a batch, allowed one by one', async () => {
  assert.deepEqual(conditionFlags(''), ['ยังไม่ได้ระบุสภาพ']);
  assert.deepEqual(conditionFlags('ครบ'), []);
  const { d1, raw } = twoWarehouses();
  const add = raw.prepare("INSERT INTO stock_sheet_returns (id, order_id, condition, items, created_by, created_at) SELECT ?, ?, ?, items, 't', 't' FROM stock_sheet_returns WHERE id = 1");
  add.run(2, 'O2', ''); add.run(3, 'O3', 'เสียหาย');
  const out = await decideSheetReturns(d1, [1, 2, 3], true, 'owner');
  assert.deepEqual([out.ok, out.errors.map((e) => e.id)], [1, [2, 3]]);
  assert.equal((await decideSheetReturns(d1, [2], true, 'owner')).ok, 1);
});
