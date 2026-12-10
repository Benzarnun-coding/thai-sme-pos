import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normaliseRow, type CatalogRow } from '../web/src/catalog.ts';
import {
  buildLines, dateFromFileName, dayMonth, groupLines, makeLookup, missingOrderColumns, orderWorkbook, PK_SHORT_NOTE, PK_SHORT_SHOP, pkFallback, readOrderItems, sheetRows, sizeRuleShop, textOrder, thaiShortDate,
} from '../web/src/purchase.ts';
import { unzip } from '../web/src/zip.ts';
import { validatePurchase } from './purchase.ts';

const row = (o: Record<string, unknown>): CatalogRow => normaliseRow(o);
const CATALOG: CatalogRow[] = [
  // BB with suppliers in the ร้านค้า column, one with a supplier code (รหัสแทน)
  row({ tab: 'BB', sku: 'J41-BB-BL-34', code: 'J41-2', color: 'BL', size: '34', shop: 'แพลนเนท' }),
  row({ tab: 'BB', sku: 'J41-BB-BL-38', code: 'J41-2', color: 'BL', size: '38', shop: 'แพลนเนท' }),
  row({ tab: 'BB', sku: '13064-BB-OV-30', code: '1306-4', color: 'OV', size: '30', shop: 'J.BIG', alias: '1306-4' }),
  row({ tab: 'BB', sku: '8000-BB-LB-30', code: '8000/11', color: 'LB', size: '30', shop: '' }),
  row({ tab: 'BB', sku: 'OLD-BB-BL-30', code: 'OLD', color: 'BL', size: '30', shop: 'เลิกผลิต' }),
  // PK: no supplier column → its own sheet, unless a supplier is set on the page
  row({ tab: 'PK', sku: '5011-PK-MD-30', code: '501/1', color: 'MD', size: '30' }),
  row({ tab: 'PK', sku: '5011-PK-MD-32', code: '501/1', color: 'MD', size: '32' }),
  row({ tab: 'PK', sku: '2003-PK-MR-32', code: '200/3', color: 'MR', size: '32' }),
];

const RAW: Record<string, string>[] = [
  { 'ร้านค้า BigSeller': 'STM-SHOP', SKU: '5011-PK-MD-30', 'ชื่อสินค้า': 'ยีนส์', 'ชื่อตัวเลือก': '501 (มิดไนท์), 30', 'จำนวน': '2', 'หมายเลขคำสั่งซื้อ': 'A1' },
  { 'ร้านค้า BigSeller': 'Shopee', SKU: '5011-pk-md-30​', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A2' },
  { SKU: '5011-PK-MD-32', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A2' },
  { SKU: '2003-PK-MR-32', 'จำนวน': '3', 'หมายเลขคำสั่งซื้อ': 'A3' },
  { SKU: 'J41-BB-BL-34', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A4' },
  { SKU: 'J41-BB-BL-38', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A4' },
  { SKU: '13064-BB-OV-30', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A5' },
  { SKU: '8000-BB-LB-30', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A6' },
  { SKU: 'OLD-BB-BL-30', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A6' },
  { SKU: '2004-BB-BI-38', 'ชื่อตัวเลือก': '200/4, 38', 'จำนวน': '2', 'หมายเลขคำสั่งซื้อ': 'A7' },
  { SKU: '', 'ชื่อสินค้า': 'กางเกง L712', 'ชื่อตัวเลือก': 'L712/2 (มิดไนท์), 30 (ซิป)', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A8' },
  { SKU: '', 'ชื่อสินค้า': 'กางเกง R55', 'ชื่อตัวเลือก': 'R55, 31', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'A9' },
  { SKU: 'X', 'จำนวน': '0' },
];

test('reads the Bigseller rows', () => {
  assert.deepEqual(missingOrderColumns(['ร้านค้า BigSeller', 'SKU', 'จำนวน']), null);
  assert.deepEqual(missingOrderColumns(['SKU']), ['จำนวน']);
  const items = readOrderItems(RAW);
  assert.equal(items.length, 12, 'zero-quantity rows dropped');
  assert.equal(items.reduce((n, i) => n + i.qty, 0), 16);
  assert.equal(dateFromFileName('Order-SKU-inprocess20261013010110576.xlsx'), '2026-10-13');
  assert.equal(dateFromFileName('orders.xlsx'), null);
  assert.equal(thaiShortDate('2026-10-13'), '13/10/69');
  assert.equal(dayMonth('2026-10-03'), '3-10');
});

test('suppliers for BB, warehouses for the rest, ตรวจสอบ for unknown SKUs', () => {
  const groups = groupLines(buildLines(readOrderItems(RAW), makeLookup(CATALOG, new Map())));
  const by = Object.fromEntries(groups.map((g) => [g.name, g]));
  assert.deepEqual(groups.map((g) => [g.name, g.kind, g.pieces]), [
    ['J.BIG', 'supplier', 3],
    ['แพลนเนท', 'supplier', 2],
    ['PK', 'warehouse', 7],
    ['ตรวจสอบ', 'review', 4],
  ]);
  // the same SKU written two ways (case, zero-width space) adds up
  assert.deepEqual(by.PK.lines.map((l) => [l.label, l.size, l.qty]), [['200/3 มิดไนท์ย้อมสนิม', '32', 3], ['501/1 มิดไนท์', '30', 3], ['501/1 มิดไนท์', '32', 1]]);
  const order = ['ดำJ-013', '501/1', '1306-4', '1306-36', '2003', 'L68ดำ(ซิป)'].sort(textOrder);
  assert.deepEqual(order, ['1306-36', '1306-4', '2003', '501/1', 'L68ดำ(ซิป)', 'ดำJ-013'], 'same order as the printed J.BIG sheet');
  assert.equal(by['J.BIG'].lines[0].label, '1306-4 โอวัลติน', 'our code + colour (the supplier code 1306-4 is the same, so not repeated)');
  assert.equal(by['แพลนเนท'].lines[0].label, 'J41-2 ดำ');
  assert.equal(by['J.BIG'].lines.find((l) => l.sku === 'OLD-BB-BL-30')!.note, 'กฎ: BB→J.BIG · ชีต: เลิกผลิต');
  assert.equal(by['J.BIG'].lines.find((l) => l.sku === '8000-BB-LB-30')!.note, 'กฎ: BB→J.BIG');
  const review = by['ตรวจสอบ'];
  assert.deepEqual(review.lines.map((l) => l.label).sort(), ['(ไม่มี SKU)', '(ไม่มี SKU)', '2004-BB-BI-38']);
  assert.equal(sheetRows(review).length, 3, 'review rows are never merged');
});

test('a supplier set on the page moves a PK model to that supplier', () => {
  const groups = groupLines(buildLines(readOrderItems(RAW), makeLookup(CATALOG, new Map([['PK|5011-PK-MD', 'J.BIG']]))));
  const jbig = groups.find((g) => g.name === 'J.BIG')!;
  assert.equal(jbig.pieces, 7, 'the PK model, plus BB rows that have no shop');
  assert.deepEqual(sheetRows(jbig).map((r) => `${r.label}/${r.size}×${r.qty}`), ['1306-4 โอวัลติน/30×1', '501/1 มิดไนท์/30×3', '501/1 มิดไนท์/32×1', '8000/11 น้ำตาลอ่อน/30×1', 'OLD ดำ/30×1']);
  assert.equal(groups.find((g) => g.name === 'PK')!.pieces, 3);
});

test('the workbook has a summary and one sheet per group', async () => {
  const groups = groupLines(buildLines(readOrderItems(RAW), makeLookup(CATALOG, new Map())));
  const files = await unzip(await orderWorkbook(groups, '2026-10-13', 2));
  const wb = new TextDecoder().decode(files.get('xl/workbook.xml'));
  assert.deepEqual([...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]), ['สรุป', 'J.BIG', 'แพลนเนท', 'PK', 'ตรวจสอบ']);
  const pk = new TextDecoder().decode(files.get('xl/worksheets/sheet4.xml'));
  assert.ok(pk.includes('13/10/69') && pk.includes('รอบ 2') && pk.includes('501/1 มิดไนท์'));
  assert.ok(pk.includes('<v>7</v>'), 'total pieces');
});

test('history validation', () => {
  const lines = buildLines(readOrderItems(RAW), makeLookup(CATALOG, new Map()));
  const ok = validatePurchase({ date: '2026-10-13', round: 1, file: 'Order.xlsx', lines });
  assert.equal(ok.lines.length, lines.length);
  assert.equal(ok.lines.reduce((n, l) => n + l.qty, 0), 16);
  assert.throws(() => validatePurchase({ date: '13/10', round: 1, lines }), /วันที่/);
  assert.throws(() => validatePurchase({ date: '2026-10-13', round: 10, lines }), /รอบ/);
  assert.equal(validatePurchase({ date: '2026-10-13', round: 0, lines }).round, 0, 'round 0 = the day\'s Facebook round');
  const doubled = validatePurchase({ date: '2026-10-13', round: 1, lines: [...lines, lines[0]] });
  assert.equal(doubled.lines.length, lines.length, 'a repeated row is merged, not refused');
  assert.equal(doubled.lines[0].qty, lines[0].qty * 2);
  // the same unknown SKU with and without an invisible character is one row (the 400 seen on 2026-10-15 tests)
  const zw = buildLines(readOrderItems([{ SKU: 'NEW-BB-BL-30', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'Z1' }, { SKU: 'NEW-BB-BL-30\u200b', 'จำนวน': '2', 'หมายเลขคำสั่งซื้อ': 'Z2' }]), makeLookup(CATALOG, new Map()));
  assert.deepEqual(zw.map((l) => [l.sku, l.qty, l.orders]), [['NEW-BB-BL-30', 3, ['Z1', 'Z2']]]);
  assert.ok(validatePurchase({ date: '2026-10-13', round: 1, lines: zw }));
  assert.throws(() => validatePurchase({ date: '2026-10-13', round: 1, lines: [{ ...lines[0], kind: 'x' }] }), /ไม่ครบ/);
});

test('the same file as CSV: UTF-8 commas, Bigseller UTF-16 tabs, Thai Excel (Windows-874), English headers', async () => {
  const { parseExport } = await import('../web/src/gosell.ts');
  const header = ['ร้านค้า BigSeller', 'SKU', 'ชื่อสินค้า', 'ชื่อตัวเลือก', 'จำนวน', 'หมายเลขคำสั่งซื้อ'];
  const lines = [
    ['STM-SHOP', '5011-PK-MD-30', 'กางเกงยีนส์, ทรงกระบอก', '501 (มิดไนท์), 30', '2', '586549686037481268'],
    ['Shopee PK-JEANS', 'J41-BB-BL-34', 'ขาสั้น', 'J41-2, 34', '1', '261012E7C5RBY5'],
  ];
  const quote = (c: string) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  const groupsOf = (headers: string[], rows: Record<string, string>[]) => {
    assert.equal(missingOrderColumns(headers), null);
    return groupLines(buildLines(readOrderItems(rows, headers), makeLookup(CATALOG, new Map()))).map((g) => [g.name, g.pieces]);
  };
  const expected = [['แพลนเนท', 1], ['PK', 2]];

  // UTF-8 with BOM, commas, quoted cells containing commas
  const utf8 = new TextEncoder().encode('﻿' + [header, ...lines].map((r) => r.map(quote).join(',')).join('\r\n'));
  const a = parseExport(utf8);
  assert.deepEqual(groupsOf(a.headers, a.rows), expected);

  // Bigseller's own CSV: UTF-16 LE with BOM, tabs
  const tsv = [header, ...lines].map((r) => r.join('\t')).join('\r\n');
  const u16 = new Uint8Array(2 + tsv.length * 2);
  u16[0] = 0xff; u16[1] = 0xfe;
  for (let i = 0; i < tsv.length; i++) { u16[2 + i * 2] = tsv.charCodeAt(i) & 0xff; u16[3 + i * 2] = tsv.charCodeAt(i) >> 8; }
  const b = parseExport(u16);
  assert.deepEqual(groupsOf(b.headers, b.rows), expected);

  // Re-saved by Thai Excel: Windows-874 (Thai U+0E01–U+0E5B → 0xA1–0xFB)
  const csv = [header, ...lines].map((r) => r.map(quote).join(',')).join('\r\n');
  const tis = Uint8Array.from([...csv].map((ch) => { const c = ch.charCodeAt(0); return c >= 0x0e01 && c <= 0x0e5b ? c - 0x0e01 + 0xa1 : c; }));
  const c = parseExport(tis);
  assert.ok(c.headers.includes('ร้านค้า BigSeller'), 'Thai headers decoded');
  assert.deepEqual(groupsOf(c.headers, c.rows), expected);

  // English Bigseller headers
  const en = ['Store', 'SKU', 'Product Name', 'Variation', 'Quantity', 'Order No.'];
  const d = parseExport(new TextEncoder().encode([en, ...lines].map((r) => r.map(quote).join(',')).join('\n')));
  assert.deepEqual(groupsOf(d.headers, d.rows), expected);
  assert.equal(readOrderItems(d.rows, d.headers)[0].option, '501 (มิดไนท์), 30');

  assert.deepEqual(missingOrderColumns(['Store', 'Product Name']), ['SKU', 'จำนวน']);
});

test('picture blocks: one per product, sizes in order, quantities added up', async () => {
  const { pictureBlocks, wantsPictures } = await import('../web/src/purchase.ts');
  const cn: CatalogRow[] = [
    row({ tab: 'CN', sku: 'PK004-CN-BL-L', code: 'PK-004', color: 'BL', size: 'L', image: 'https://cf.shopee.co.th/file/a' }),
    row({ tab: 'CN', sku: 'PK004-CN-BL-2XL', code: 'PK-004', color: 'BL', size: '2XL' }),
    row({ tab: 'CN', sku: 'C01-CN-GN-M', code: 'C01', color: 'GN', size: 'M' }),
  ];
  const items = readOrderItems([
    { SKU: 'PK004-CN-BL-2XL', 'จำนวน': '1' }, { SKU: 'PK004-CN-BL-L', 'จำนวน': '2' }, { SKU: 'pk004-cn-bl-l', 'จำนวน': '1' }, { SKU: 'C01-CN-GN-M', 'จำนวน': '1' },
  ]);
  const lookup = makeLookup(cn, new Map());
  const g = groupLines(buildLines(items, lookup))[0];
  assert.equal(g.name, 'CN');
  assert.ok(wantsPictures(g));
  const info = (sku: string) => { const r = lookup.rows.get(sku.toUpperCase()); return r ? { key: `${r.tab}|${r.sku.split('-').slice(0, -1).join('-')}`, code: r.code, color: r.color, image: r.image } : undefined; };
  const blocks = pictureBlocks(g, info);
  assert.deepEqual(blocks.map((b) => [b.code, b.color, b.qty, b.sizes.map((s) => `${s.size}×${s.qty}`).join(' ')]), [['C01', 'GN', 1, 'M×1'], ['PK-004', 'BL', 4, 'L×3 2XL×1']]);
  const withOrders = pictureBlocks(groupLines(buildLines(readOrderItems([
    { SKU: 'PK004-CN-BL-L', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'O1' }, { SKU: 'PK004-CN-BL-L', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'O2' }, { SKU: 'PK004-CN-BL-2XL', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'O1' },
  ]), lookup))[0], info);
  assert.deepEqual(withOrders[0].sizes.map((s) => [s.size, s.orders]), [['L', ['O1', 'O2']], ['2XL', ['O1']]], 'order numbers per size');
  assert.equal(blocks[1].image, 'https://cf.shopee.co.th/file/a', 'photo from the first size listed (L), which has one');
  assert.ok(!wantsPictures(groupLines(buildLines(readOrderItems(RAW), makeLookup(CATALOG, new Map())))[0]));
});

test('only BB needs a supplier; BBW without one goes to the BBW sheet, with one to that supplier', () => {
  const rows = [
    row({ tab: 'BBW', sku: 'LCP-BBW-OL-2XL', code: 'LCP', color: 'OL', size: '2XL' }),
    row({ tab: 'BBW', sku: '411-BBW-SB-M', code: '411', color: 'SB', size: 'M', shop: 'นอร์ท' }),
    row({ tab: 'BBW', sku: 'X-BBW-BL-M', code: 'X', color: 'BL', size: 'M', shop: 'หมด' }),
    row({ tab: 'BB', sku: '8000-BB-LB-30', code: '8000/11', color: 'LB', size: '30' }),
  ];
  const items = readOrderItems([{ SKU: 'LCP-BBW-OL-2XL', 'จำนวน': '1' }, { SKU: '411-BBW-SB-M', 'จำนวน': '1' }, { SKU: 'X-BBW-BL-M', 'จำนวน': '1' }, { SKU: '8000-BB-LB-30', 'จำนวน': '1' }]);
  const groups = groupLines(buildLines(items, makeLookup(rows, new Map())));
  const by = Object.fromEntries(groups.map((g) => [g.name, g]));
  assert.equal(by['นอร์ท'].lines.map((l) => l.sku).join(','), '411-BBW-SB-M');
  assert.equal(by['J.BIG'].kind, 'supplier');
  assert.equal(by['J.BIG'].lines.map((l) => l.sku).join(','), '8000-BB-LB-30', 'BB with no shop goes to J.BIG');
  assert.equal(by['BB · ยังไม่ระบุร้าน'], undefined);
  assert.equal(by.BBW.lines.map((l) => l.sku).sort().join(','), 'LCP-BBW-OL-2XL,X-BBW-BL-M');
});

test('any row can be moved to any supplier or warehouse for the round, typed or picked', async () => {
  const { applyMoves } = await import('../web/src/purchase.ts');
  const lines = buildLines(readOrderItems(RAW), makeLookup(CATALOG, new Map()));
  const review = lines.filter((l) => l.kind === 'review');
  const noSku = review.find((l) => l.sku.startsWith('?') && l.note.includes('L712'))!;
  const moves = new Map([['2004-BB-BI-38', 'J.BIG'], [noSku.sku, ' ร้านใหม่ '], ['5011-PK-MD-30', 'X']]);
  const groups = groupLines(applyMoves(lines, moves, new Set(['PK', 'CN']), makeLookup(CATALOG, new Map())));
  const jbig = groups.find((g) => g.name === 'J.BIG')!;
  const moved = jbig.lines.find((l) => l.moved)!;
  assert.deepEqual([moved.label, moved.size, moved.qty, moved.kind], ['2004-BB-BI', '38', 2, 'supplier']);
  const typed = groups.find((g) => g.name === 'ร้านใหม่')!;
  assert.deepEqual([typed.kind, typed.lines[0].label, typed.lines[0].size], ['supplier', 'L712/2 (มิดไนท์)', '30'], 'model + size from the option text');
  assert.equal(groups.find((g) => g.name === 'ตรวจสอบ')!.pieces, 1, 'one row left');
  assert.equal(groups.find((g) => g.name === 'PK')!.pieces, 4, 'a matched row moves too (out of stock → another supplier)');
  const x = groups.find((g) => g.name === 'X')!;
  assert.deepEqual([x.lines[0].label, x.lines[0].from, x.lines[0].orders], ['501/1 มิดไนท์', 'PK', ['A1', 'A2']]);
  assert.equal(groupLines(applyMoves(lines, new Map([['2004-BB-BI-38', 'CN']]), new Set(['CN']))).find((g) => g.name === 'CN')!.kind, 'warehouse');
  // moved lines still pass history validation
  assert.ok(validatePurchase({ date: '2026-10-13', round: 1, lines: applyMoves(lines, moves, new Set()) }));
});

test('order numbers follow each line to the sheet and the Excel file', async () => {
  const lines = buildLines(readOrderItems(RAW), makeLookup(CATALOG, new Map()));
  const pk = lines.filter((l) => l.group === 'PK');
  assert.deepEqual(pk.find((l) => l.sku === '5011-PK-MD-30')!.orders, ['A1', 'A2'], 'two orders, case/zero-width variants of one SKU');
  assert.deepEqual(pk.find((l) => l.sku === '2003-PK-MR-32')!.orders, ['A3']);
  const groups = groupLines(lines);
  const files = await unzip(await orderWorkbook([groups.find((g) => g.name === 'PK')!], '2026-10-13', 1));
  const sheet = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
  assert.ok(sheet.includes('เลขคำสั่งซื้อ') && sheet.includes('STM-SHOP A1, Shopee A2'), 'order numbers with their store');
  const saved = validatePurchase({ date: '2026-10-13', round: 1, lines });
  assert.deepEqual(saved.lines.find((l) => l.sku === '5011-PK-MD-30')!.orders, ['A1', 'A2']);
});

test('ticked out-of-stock lines become the เก็บตกแทน sheet', async () => {
  const { missingGroup, lineKey, MISSING_GROUP } = await import('../web/src/purchase.ts');
  const lookup = makeLookup(CATALOG, new Map());
  const lines = buildLines(readOrderItems(RAW), lookup);
  const jbig = lines.find((l) => l.group === 'J.BIG')!;
  const pk = lines.find((l) => l.sku === '5011-PK-MD-30')!;
  // ticks are per sheet: the same SKU on another sheet is not out of stock (8 Dec round 3: PK ticked, J.BIG was not)
  assert.notEqual(lineKey(jbig), lineKey({ ...jbig, group: 'PK' }));
  assert.equal(missingGroup(lines, new Map(), lookup), null);
  const g = missingGroup(lines, new Map([[lineKey(jbig), 1], [lineKey(pk), 5]]), lookup)!;
  assert.equal(g.name, MISSING_GROUP);
  assert.equal(g.pieces, 4, 'ticked quantity, capped at the line quantity (3)');
  assert.deepEqual(g.lines.map((l) => [l.label, l.size, l.qty, l.note]), [
    ['1306-4 โอวัลติน', '30', 1, 'ไม่มีที่ J.BIG'],
    ['501/1 มิดไนท์', '30', 3, 'ไม่มีที่ PK'],
  ], "our own code + colour, not the supplier's code");
  assert.deepEqual(g.lines[1].orders, ['A1', 'A2']);
});

test('out-of-stock ticks are validated', async () => {
  const { validateMissing } = await import('./purchase.ts');
  const ok = validateMissing({ id: '2026-10-13#2', items: [{ grp: 'J.BIG', sku: '13064-BB-OV-30', missing: '2' }, { grp: 'PK', sku: 'x', missing: -3 }] });
  assert.deepEqual(ok.items.map((i) => i.missing), [2, 0]);
  assert.throws(() => validateMissing({ id: '2026-10-13', items: [{ grp: 'a', sku: 'b', missing: 1 }] }), /รอบไหน/);
  assert.throws(() => validateMissing({ id: '2026-10-13#1', items: [] }), /ไม่มีรายการ/);
});

test('sales store of each order: TikTok / Shopee from the shipping name, store from Bigseller', async () => {
  const { platformOf, storeLabel, orderText } = await import('../web/src/purchase.ts');
  assert.equal(platformOf('TikTok-TH-J&T Express', 'STM-SHOP'), 'TikTok');
  assert.equal(platformOf('Shopee-TH-SPX Express', 'Sup-store17'), 'Shopee');
  assert.equal(platformOf('', 'Shopee PK-JEANS'), 'Shopee');
  assert.equal(platformOf('', 'บอยขายยีนส์'), '');
  assert.equal(storeLabel('STM-SHOP', 'TikTok-TH-J&T Express'), 'TikTok · STM-SHOP');
  assert.equal(storeLabel('Shopee STM-SHOP', 'Shopee-TH-SPX Express'), 'Shopee · STM-SHOP');
  assert.equal(storeLabel('Sup-store17', 'Shopee-TH-Flash Express'), 'Shopee · Sup-store17');
  assert.equal(storeLabel('Shopee', ''), 'Shopee');
  const lines = buildLines(readOrderItems([
    { 'ร้านค้า BigSeller': 'STM-SHOP', SKU: '5011-PK-MD-30', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': '586549', 'ชื่อโลจิสติกส์': 'TikTok-TH-J&T Express' },
    { 'ร้านค้า BigSeller': 'Sup-store17', SKU: '5011-PK-MD-30', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': '261012E', 'ชื่อโลจิสติกส์': 'Shopee-TH-SPX Express' },
  ]), makeLookup(CATALOG, new Map()));
  assert.deepEqual(lines[0].stores, { 586549: 'TikTok · STM-SHOP', '261012E': 'Shopee · Sup-store17' });
  assert.equal(orderText('586549', lines[0].stores), 'TikTok · STM-SHOP 586549');
  const files = await unzip(await orderWorkbook(groupLines(lines), '2026-10-15', 1));
  assert.ok(new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml')).includes('TikTok · STM-SHOP 586549, Shopee · Sup-store17 261012E'));
});

test('what we pay: ทุน H only (ราคาร้านค้า ignored), typed price fills/corrects it; out-of-stock pieces are not paid', async () => {
  const { priceOf, withPrices, supplierTotals, pricedShare, transferList, transferText, transfersFromLedger, missingGroup, paymentWorkbook, lineKey } = await import('../web/src/purchase.ts');
  const rows = [
    row({ tab: 'BB', sku: 'J41-BB-BL-34', code: 'J41-2', color: 'BL', size: '34', shop: 'แพลนเนท', cost: 150, shop_price: 145 }),
    row({ tab: 'BB', sku: 'J41-BB-BL-38', code: 'J41-2', color: 'BL', size: '38', shop: 'แพลนเนท', cost: 150 }),
    row({ tab: 'BB', sku: 'X-BB-BL-30', code: 'X', color: 'BL', size: '30', shop: 'แพลนเนท' }),
    row({ tab: 'PK', sku: '5011-PK-MD-30', code: '501/1', color: 'MD', size: '30', cost: 110 }),
  ];
  const lookup = makeLookup(rows, new Map());
  assert.deepEqual(priceOf('J41-BB-BL-34', lookup), { price: 150, source: 'cost' }, 'ราคาร้านค้า 145 is not used');
  assert.deepEqual(priceOf('J41-BB-BL-38', lookup), { price: 150, source: 'cost' });
  assert.deepEqual(priceOf('X-BB-BL-30', lookup), { price: null, source: '' });
  assert.deepEqual(priceOf('nope', lookup), { price: null, source: '' });
  const typed = makeLookup(rows, new Map(), new Map([['BB|J41-BB-BL', 140]]));
  assert.deepEqual(priceOf('J41-BB-BL-38', typed), { price: 140, source: 'web' }, 'typed price covers every size');

  const items = readOrderItems([{ SKU: 'J41-BB-BL-34', 'จำนวน': '3' }, { SKU: 'J41-BB-BL-38', 'จำนวน': '1' }, { SKU: 'X-BB-BL-30', 'จำนวน': '2' }, { SKU: '5011-PK-MD-30', 'จำนวน': '2' }]);
  const lines = withPrices(buildLines(items, lookup), lookup);
  const missing = new Map([[lineKey({ group: 'แพลนเนท', sku: 'J41-BB-BL-34' }), 1]]);
  const pia = missingGroup(lines, missing, lookup)!;
  const totals = supplierTotals([...groupLines(lines), pia], missing);
  assert.deepEqual(totals.map((t) => [t.name, t.ordered, t.missing, t.received, t.amount, t.unpriced]), [
    ['แพลนเนท', 6, 1, 5, 2 * 150 + 150, 2],
    ['PK', 2, 0, 2, 220, 0],
    ['เก็บตกแทน', 1, 0, 1, 150, 0],
  ]);
  assert.equal(pricedShare(totals), 75, '6 of 8 received pieces have a cost');
  assert.equal(pricedShare([{ ...totals[0], received: 1000, unpriced: 51 }]), 94, '94.9% is rounded down, never shown as 95%');
  assert.equal(pricedShare([]), null);
  const transfers = transferList(totals, (name) => name === 'เก็บตกแทน');
  assert.deepEqual(transfers.map((t) => t.name), ['แพลนเนท', 'เก็บตกแทน'], 'our own warehouse PK is not a transfer');
  assert.equal(transferText(transfers, '15 ต.ค. รอบ 1'), [
    'สรุปโอนร้าน 15 ต.ค. รอบ 1',
    'แพลนเนท ฿450 ⚠ ยังไม่มีทุน 2 ชิ้น ยอดยังไม่ครบ ห้ามโอนตามยอดนี้',
    'เก็บตกแทน ฿150 (จ่ายแล้ว)',
    'รวม ฿600 · ยอดยังไม่ครบ 1 ร้าน',
  ].join('\n'));
  assert.deepEqual(transfersFromLedger([
    { grp: 'แพลนเนท', kind: 'supplier', due: 450, unpriced: 2, done: false },
    { grp: 'PK', kind: 'warehouse', due: 220, unpriced: 0, done: false },
    { grp: 'BLD', kind: 'supplier', due: 0, unpriced: 0, done: false },
    { grp: 'เก็บตกแทน', kind: 'warehouse', due: 150, unpriced: 0, done: true },
  ]), transfers, 'a saved round gives the same list: no warehouse, no shop that delivered nothing');
  const files = await unzip(await paymentWorkbook([...groupLines(lines), pia], missing, '2026-10-15', 1));
  const wb = new TextDecoder().decode(files.get('xl/workbook.xml'));
  assert.deepEqual([...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]), ['สรุปจ่ายร้าน', 'แพลนเนท', 'PK', 'เก็บตกแทน']);
  const summary = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
  assert.ok(summary.includes('<v>450</v>') && summary.includes('ภายใน ไม่ส่งร้าน'));
  const supplierSheet = new TextDecoder().decode((await unzip(await orderWorkbook(groupLines(lines), '2026-10-15', 1))).get('xl/worksheets/sheet2.xml'));
  assert.ok(!supplierSheet.includes('150') && !supplierSheet.includes('ทุน'), 'the sheet sent to the supplier has no money');

  const saved = validatePurchase({ date: '2026-10-15', round: 1, lines: lines.map((l) => ({ ...l, stores: { x: 'y' } })) });
  assert.deepEqual(saved.lines.map((l) => [l.sku, l.price, l.price_source]), [['J41-BB-BL-34', 150, 'cost'], ['J41-BB-BL-38', 150, 'cost'], ['X-BB-BL-30', null, ''], ['5011-PK-MD-30', 110, 'cost']]);
  assert.deepEqual(saved.lines[0].stores, {}, 'stores only for the line\'s own order numbers');
});

test('column M: a supplier code goes in brackets, a note like "ร้าน ส." is never printed', async () => {
  const { labelOf, supplierCodeOf, sheetNoteOf, withPrices } = await import('../web/src/purchase.ts');
  const r = (alias: string) => row({ tab: 'BB', sku: '4821-BB-MR-28', code: '482/1', color: 'MR', size: '28', shop: 'NBG', alias });
  assert.equal(labelOf(r('ร้าน ส.'), 'supplier'), '482/1 มิดไนท์ย้อมสนิม', 'the NBG sheet of 13/10 printed "ร้าน ส." here');
  assert.equal(labelOf(r('1306-2 สีดำ'), 'supplier'), '482/1 มิดไนท์ย้อมสนิม (1306-2 สีดำ)');
  assert.equal(labelOf(r('1306-2 สีดำ'), 'warehouse'), '482/1 มิดไนท์ย้อมสนิม');
  for (const note of ['มีทุกร้าน', '**ต้องสั่งโรงงานอย่างเดียว คืนของไม่ได้', 'PN', '401/1 มิดไนท์ เขียนสีไปให้ร้านค้าด้วย', 'เลิกผลิต', 'แทน 221', 'มีทุกร้าน ลดให้ 2 บาท']) {
    assert.equal(supplierCodeOf(note), '', note);
    assert.equal(sheetNoteOf(note), note);
  }
  for (const code of ['M700/6', '1606-ดำ', 'Le6']) assert.equal(supplierCodeOf(code), code);
  // a round saved with the old label is relabelled when reopened
  const lookup = makeLookup([r('ร้าน ส.')], new Map());
  const old = { group: 'NBG', kind: 'supplier' as const, sku: '4821-BB-MR-28', tab: 'BB', product: '', label: 'ร้าน ส.', size: '28', qty: 1, note: '', orders: [] };
  const [fixed] = withPrices([old], lookup);
  assert.deepEqual([fixed.label, fixed.sheetNote], ['482/1 มิดไนท์ย้อมสนิม', 'ร้าน ส.']);
});

test('payments: amounts and ticks are validated', async () => {
  const { validatePayments } = await import('./purchase.ts');
  const ok = validatePayments({ id: '2026-10-15#1', items: [{ grp: 'NBG', paid: '1,600', done: true, note: ' โอน 15/10 ' }, { grp: 'J.BIG', paid: '', done: false }] });
  assert.deepEqual(ok.items, [{ grp: 'NBG', paid: 1600, done: true, note: 'โอน 15/10' }, { grp: 'J.BIG', paid: null, done: false, note: '' }]);
  assert.throws(() => validatePayments({ id: '2026-10-15#1', items: [{ grp: 'NBG', paid: -5 }] }), /ยอดจ่าย/);
  assert.throws(() => validatePayments({ id: '2026-10-15#1', items: [{ grp: '', paid: 5 }] }), /ชื่อร้าน/);
  assert.throws(() => validatePayments({ id: 'x', items: [{ grp: 'NBG' }] }), /รอบไหน/);
});

test('ตรวจสอบ rows get their size: from Bigseller\'s option text when there is no SKU, else from the SKU', async () => {
  const { optionParts, sizeFromSku, applyMoves } = await import('../web/src/purchase.ts');
  const cases: [string, string, string][] = [
    ['B63, 36', 'B63', '36'],
    ['501(เป้ากระดุม)มิดไนท์, 30', '501(เป้ากระดุม)มิดไนท์', '30'],
    ['L712/2 (มิดไนท์), 30 (ซิป)', 'L712/2 (มิดไนท์)', '30'],
    ['WS-243/B (ดำ-superblack), 32 ', 'WS-243/B (ดำ-superblack)', '32'],
    ['PK-001 (สีเทา), 5XL (รอบเอว 40)', 'PK-001 (สีเทา)', '5XL'],
    ['980-28 (ส้ม), Freesize', '980-28 (ส้ม)', 'Freesize'],
    ['KZ-19 (เทา), L (29-31)', 'KZ-19 (เทา)', 'L'],
    ['XZ-06 สีกาแฟ, 37-38', 'XZ-06 สีกาแฟ', '37-38'],
    ['black,free sizeนนไม่เกิน55', 'black', 'freesize'],
    ['200/4', '200/4', ''],
  ];
  for (const [opt, model, size] of cases) assert.deepEqual(optionParts(opt), { model, size }, opt);
  assert.equal(sizeFromSku('200-BB-MD-38'), '38');
  assert.equal(sizeFromSku('PK004-CN-BL-XL'), 'XL');
  assert.equal(sizeFromSku('X'), '');
  const lines = buildLines(readOrderItems(RAW), makeLookup(CATALOG, new Map()));
  const review = lines.filter((l) => l.kind === 'review');
  assert.deepEqual(review.map((l) => [l.label, l.size]).sort(), [['(ไม่มี SKU)', '30'], ['(ไม่มี SKU)', '31'], ['2004-BB-BI-38', '38']]);
  const noSku = review.find((l) => l.note.includes('R55'))!;
  const [moved] = applyMoves([noSku], new Map([[noSku.sku, 'NBG']]), new Set());
  assert.deepEqual([moved.label, moved.size], ['R55', '31'], 'a moved row keeps its size and shows the model');
});

test('a name typed for a product replaces code + colour on every sheet, every size', async () => {
  const { withPrices, missingGroup, lineKey } = await import('../web/src/purchase.ts');
  const lookup = makeLookup(CATALOG, new Map(), new Map(), new Map([['PK|5011-PK-MD', 'ยีนส์ 501 มิดไนท์ (ใหม่)']]));
  const lines = buildLines(readOrderItems(RAW), lookup);
  const pk = groupLines(lines).find((g) => g.name === 'PK')!;
  assert.deepEqual(sheetRows(pk).map((r) => `${r.label}/${r.size}`), ['200/3 มิดไนท์ย้อมสนิม/32', 'ยีนส์ 501 มิดไนท์ (ใหม่)/30', 'ยีนส์ 501 มิดไนท์ (ใหม่)/32']);
  // reopened rounds and the เก็บตกแทน sheet use it too
  const reopened = withPrices([{ ...pk.lines[1], label: 'old' }], lookup);
  assert.equal(reopened[0].label, 'ยีนส์ 501 มิดไนท์ (ใหม่)');
  const pia = missingGroup(lines, new Map([[lineKey(pk.lines[1]), 1]]), lookup)!;
  assert.equal(pia.lines[0].label, 'ยีนส์ 501 มิดไนท์ (ใหม่)');
});

test('a marketplace SKU whose name is 101/1 goes to CM; a move on this round overrides that', async () => {
  const { applyMoves, isOurSku } = await import('../web/src/purchase.ts');
  assert.ok(isOurSku('2004-BB-BI-38') && isOurSku('PK004-CN-BL-L') && isOurSku('DF-BB-BL-32'));
  assert.ok(!isOurSku('5409161349-1729665190325-32'), 'Lazada id');
  const items = readOrderItems([{ 'ร้านค้า BigSeller': 'PK JEANS', SKU: '5409161349-1729665190325-32', 'ชื่อตัวเลือก': '101/1 สีดำ, 32', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': '1123544675508045', 'ชื่อโลจิสติกส์': 'Lazada-TH-LEX' }]);
  const [line] = buildLines(items, makeLookup(CATALOG, new Map()));
  assert.deepEqual([line.group, line.kind, line.label, line.size], ['CM', 'warehouse', '101/1 สีดำ', '32'], 'a marketplace name 101/1 is model 101, not a review row');
  assert.match(line.note, /^กฎ: 101/);
  const [moved] = applyMoves([line], new Map([[line.sku, 'PK']]), new Set(['PK']));
  assert.equal(moved.group, 'PK');
  assert.equal(moved.moved, true);
  assert.equal(moved.from, 'CM');
  assert.equal(moved.note, '', 'a move on this round clears the rule reason');
  assert.equal(moved.label, '101/1 สีดำ');
  // our own SKU format keeps naming by SKU
  const [ours] = buildLines(readOrderItems([{ SKU: '2004-BB-BI-38', 'ชื่อตัวเลือก': '200/4, 38', 'จำนวน': '1' }]), makeLookup(CATALOG, new Map()));
  assert.equal(applyMoves([ours], new Map([[ours.sku, 'J.BIG']]), new Set())[0].label, '2004-BB-BI');
});

test('order search terms: pasted lists split on spaces, commas and new lines; 4+ characters', async () => {
  const { orderTerms } = await import('./purchase.ts');
  assert.deepEqual(orderTerms('586598299988231915\n261015N4H9UD8D, 1123544675508045  abc 5865'), ['586598299988231915', '261015N4H9UD8D', '1123544675508045', '5865']);
  assert.deepEqual(orderTerms(' '), []);
  assert.equal(orderTerms(Array.from({ length: 50 }, (_, i) => `order${i}`).join(' ')).length, 30, 'at most 30 at a time');
});

test('B1: one SKU in two groups — moving the shop row leaves the พี่เปีย row; rows meeting in one group merge', async () => {
  const { applyMoves, moveKey } = await import('../web/src/purchase.ts');
  const base = { kind: 'supplier' as const, sku: '5011-PK-MD-30', tab: 'PK', product: 'PK|5011-PK-MD', label: '501/1', size: '30', note: '' };
  const lines = [
    { ...base, group: 'พี่เปีย', kind: 'warehouse' as const, qty: 2, orders: ['A1', 'A2'] },
    { ...base, group: 'PK', qty: 1, orders: ['A3'] },
  ];
  const moved = applyMoves(lines, new Map([[moveKey('PK', '5011-PK-MD-30'), 'CN']]), new Set());
  assert.deepEqual(moved.map((l) => [l.group, l.qty, l.orders]), [['พี่เปีย', 2, ['A1', 'A2']], ['CN', 1, ['A3']]]);
  const both = applyMoves(lines, new Map([[moveKey('PK', '5011-PK-MD-30'), 'พี่เปีย']]), new Set(['พี่เปีย']));
  assert.deepEqual(both.map((l) => [l.group, l.qty, l.orders]), [['พี่เปีย', 3, ['A1', 'A2', 'A3']]], 'one line per group + SKU (saved rounds key by it)');
  // an old SKU-only key still moves every row of that SKU
  assert.deepEqual(applyMoves(lines, new Map([['5011-PK-MD-30', 'CN']]), new Set()).map((l) => [l.group, l.qty]), [['CN', 3]]);
});

const sizeLookup = (rules: { product: string; sizes: string[]; rest?: boolean; shop: string }[], suppliers: [string, string][] = []) =>
  makeLookup(CATALOG, new Map(suppliers), new Map(), new Map(), new Map(), new Set(), rules.map((r) => ({ rest: false, ...r })), ['PK', 'BB', 'CM', 'CN']);

test('a size rule overrides the model rule only for the sizes it lists', () => {
  // 501/1 is remembered as J.BIG for the whole model. Size 30 is carved back to the PK warehouse; 32 stays J.BIG.
  const rules = [{ product: 'PK|5011-PK-MD', sizes: ['30'], shop: 'PK' }];
  const groups = groupLines(buildLines(readOrderItems(RAW), sizeLookup(rules, [['PK|5011-PK-MD', 'J.BIG']])));
  const by = Object.fromEntries(groups.map((g) => [g.name, g]));
  assert.equal(by.PK.kind, 'warehouse', 'a size rule that names the PK tab is the warehouse sheet');
  assert.deepEqual(by.PK.lines.filter((l) => l.sku.startsWith('5011')).map((l) => [l.size, l.qty]), [['30', 3]]);
  assert.deepEqual(by['J.BIG'].lines.filter((l) => l.sku.startsWith('5011')).map((l) => l.size), ['32']);
  // "ไซส์อื่น" replaces the model rule for every size the lists do not name.
  const other = groupLines(buildLines(readOrderItems(RAW), sizeLookup([...rules, { product: 'PK|5011-PK-MD', sizes: [], rest: true, shop: 'ส.ประสาน' }], [['PK|5011-PK-MD', 'J.BIG']])));
  const jbig = other.find((g) => g.name === 'J.BIG')!;
  assert.equal(jbig.lines.some((l) => l.sku.startsWith('5011')), false, 'size 32 no longer falls back to J.BIG');
  assert.equal(other.find((g) => g.name === 'ส.ประสาน')!.lines.find((l) => l.sku === '5011-PK-MD-32')!.qty, 1);
});

test('200 sizes 28–36 stay at PK; other sizes, and 38+, go where the rule says. 501/1 38+ on the BB sheet is unchanged', () => {
  const rules = [
    { product: 'PK|2003-PK-MR', sizes: ['28', '29', '30', '31', '32', '34', '36'], shop: 'PK' },
    { product: 'PK|2003-PK-MR', sizes: [], rest: true, shop: PK_SHORT_SHOP },
    { product: 'PK|5011-PK-MD', sizes: ['38+'], shop: 'J.BIG' },
  ];
  const extra = [
    row({ tab: 'PK', sku: '2003-PK-MR-38', code: '200/3', color: 'MR', size: '38' }),
    row({ tab: 'PK', sku: '2003-PK-MR-40', code: '200/3', color: 'MR', size: '40' }),
    row({ tab: 'PK', sku: '5011-PK-MD-40', code: '501/1', color: 'MD', size: '40' }),
    row({ tab: 'BB', sku: '5011-BB-MD-38', code: '501/1', color: 'MD', size: '38', shop: 'J.BIG' }),
  ];
  const lookup = makeLookup([...CATALOG, ...extra], new Map(), new Map(), new Map(), new Map(), new Set(), rules.map((r) => ({ rest: false, ...r })), ['PK', 'BB']);
  const items = readOrderItems([
    { SKU: '2003-PK-MR-32', 'จำนวน': '2', 'หมายเลขคำสั่งซื้อ': 'B1' },
    { SKU: '2003-PK-MR-38', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'B2' },
    { SKU: '2003-PK-MR-40', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'B2' },
    { SKU: '5011-PK-MD-30', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'B3' },
    { SKU: '5011-PK-MD-40', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'B4' },
    { SKU: '5011-BB-MD-38', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'B5' },
  ]);
  const by = Object.fromEntries(groupLines(buildLines(items, lookup)).map((g) => [g.name, g]));
  assert.deepEqual(by.PK.lines.map((l) => [l.sku, l.qty]), [['2003-PK-MR-32', 2], ['5011-PK-MD-30', 1]]);
  assert.deepEqual(by[PK_SHORT_SHOP].lines.map((l) => [l.size, l.qty]).sort(), [['38', 1], ['40', 1]]);
  assert.deepEqual(by['J.BIG'].lines.map((l) => [l.sku, l.tab]).sort(), [['5011-BB-MD-38', 'BB'], ['5011-PK-MD-40', 'PK']]);
  assert.equal(sizeRuleShop([
    { product: 'PK|2003-PK-MR', sizes: ['32'], rest: false, shop: 'PK' },
    { product: 'PK|2003-PK-MR', sizes: [], rest: true, shop: PK_SHORT_SHOP },
  ], '44'), PK_SHORT_SHOP, 'a size outside the list uses ไซส์อื่น');
  assert.equal(sizeRuleShop([
    { product: 'x', sizes: ['38+'], rest: false, shop: 'J.BIG' },
    { product: 'x', sizes: ['40'], rest: false, shop: 'PK' },
  ], '40'), 'PK', 'an exact size wins over 38+');
  assert.equal(sizeRuleShop([{ product: 'x', sizes: ['38+'], rest: false, shop: 'J.BIG' }], '42'), 'J.BIG');
});

test('PK stock shortfall keeps what is on hand and sends the rest to ส.ประสาน', () => {
  const lookup = makeLookup(CATALOG, new Map(), new Map(), new Map(), new Map(), new Set(), [], ['PK']);
  const sku = '2003-PK-MR-32';
  const items = readOrderItems([
    { SKU: sku, 'จำนวน': '2', 'หมายเลขคำสั่งซื้อ': 'C1' },
    { SKU: sku, 'จำนวน': '3', 'หมายเลขคำสั่งซื้อ': 'C2' },
  ]);
  const run = (stock: Parameters<typeof pkFallback>[0]) => {
    const pk = pkFallback(stock);
    const lines = buildLines(items, lookup, undefined, pk);
    return { lines, short: [...pk.short] };
  };
  const base = { skus: new Set([sku]), balance: new Map([[sku, 2]]), cuts: [], roundId: '2026-12-02#1', active: true };
  const split = run(base);
  assert.deepEqual(split.lines.map((l) => [l.group, l.kind, l.qty, l.orders, l.note]), [
    ['PK', 'warehouse', 2, ['C1'], 'กฎ: 200 28-36'],
    [PK_SHORT_SHOP, 'supplier', 3, ['C2'], PK_SHORT_NOTE],
  ]);
  assert.deepEqual(split.short, [[sku, 3]]);
  assert.equal(sheetRows({ name: PK_SHORT_SHOP, kind: 'supplier', lines: split.lines.filter((l) => l.group === PK_SHORT_SHOP), pieces: 3 })[0].note, '', 'the shop sheet does not print the internal note');
  // not enough for part of one order: 1 on hand, order of 4 → 1 PK + 3 ส.ประสาน, same order number on both
  const partial = run({ ...base, balance: new Map([[sku, 1]]) });
  const one = readOrderItems([{ SKU: sku, 'จำนวน': '4', 'หมายเลขคำสั่งซื้อ': 'C9' }]);
  const pk = pkFallback({ ...base, balance: new Map([[sku, 1]]) });
  const lines = buildLines(one, lookup, undefined, pk);
  assert.deepEqual(lines.map((l) => [l.group, l.qty, l.orders]), [['PK', 1, ['C9']], [PK_SHORT_SHOP, 3, ['C9']]]);
  assert.equal(partial.lines.reduce((n, l) => n + l.qty, 0), 5);
  // no starting balance, or a SKU PK does not track: the whole line stays on PK
  assert.equal(run({ ...base, active: false }).lines.every((l) => l.group === 'PK'), true);
  assert.equal(run({ ...base, skus: new Set() }).lines.every((l) => l.group === 'PK'), true);
  // a previous round already cut this order: do not order it from ส.ประสาน again
  const again = run({ ...base, balance: new Map([[sku, 0]]), cuts: [{ order: 'C1', sku, ref: '2026-12-01#1', qty: 2 }] });
  assert.deepEqual(again.lines.map((l) => [l.group, l.qty, l.orders]), [['PK', 2, ['C1']], [PK_SHORT_SHOP, 3, ['C2']]]);
  // PK pieces held since the Page365 bill opened (stockPush.ts): the round's own Facebook orders get their hold back
  // (the round releases it when saved); a hold of a bill not in this round stays taken
  const holds = [{ order: 'fb:C1', sku, ref: 'p365:C1', qty: 2 }, { order: 'fb:X7', sku, ref: 'p365:X7', qty: 1 }];
  const own = run({ ...base, balance: new Map([[sku, 0]]), cuts: holds, orders: new Set(['C1', 'C2']) });
  assert.deepEqual(own.lines.map((l) => [l.group, l.qty, l.orders]), [['PK', 2, ['C1']], [PK_SHORT_SHOP, 3, ['C2']]]);
  // reopening this same round adds its cut back, so the split does not grow
  const reopen = run({ ...base, balance: new Map([[sku, 0]]), cuts: [{ order: 'C1', sku, ref: '2026-12-02#1', qty: 2 }] });
  assert.deepEqual(reopen.lines.map((l) => [l.group, l.qty]), split.lines.map((l) => [l.group, l.qty]));
});

test('one SKU on two sheets: a tick on one is not a tick on the other, on the page or on re-save (8 Dec round 3)', async () => {
  const { lineKey, missingGroup, supplierTotals, groupLines } = await import('../web/src/purchase.ts');
  const { carryMissing } = await import('./purchase.ts');
  const l = (group: string, price: number) => ({ group, kind: 'supplier' as const, sku: '20031-PK-NV-36', tab: 'PK', product: 'PK|20031-PK-NV', label: '2003-1 กรม', size: '36', qty: 1, note: '', orders: [] as string[], price });
  const lines = [l('PK', 116), l('J.BIG', 116)];
  const missing = new Map([[lineKey(lines[0]), 1]]);
  const totals = supplierTotals(groupLines(lines), missing);
  assert.deepEqual(totals.map((t) => [t.name, t.received, t.amount]).sort(), [['J.BIG', 1, 116], ['PK', 0, 0]]);
  assert.equal(missingGroup(lines, missing, null)!.pieces, 1, 'one piece to buy elsewhere, not two');

  const saved = [{ grp: 'PK', sku: 'A', qty: 1, missing: 0 }, { grp: 'J.BIG', sku: 'A', qty: 1, missing: 0 }];
  carryMissing([{ grp: 'PK', sku: 'A', missing: 1 }], saved);
  assert.deepEqual(saved.map((x) => x.missing), [1, 0], 're-save keeps the tick on PK only');
  const moved = [{ grp: 'CN', sku: 'A', qty: 1, missing: 0 }, { grp: 'J.BIG', sku: 'A', qty: 1, missing: 0 }];
  carryMissing([{ grp: 'PK', sku: 'A', missing: 1 }, { grp: 'J.BIG', sku: 'B', missing: 1 }], moved);
  assert.deepEqual(moved.map((x) => x.missing), [1, 0], 'PK moved to CN: the tick follows to CN, J.BIG stays as it was');
});
