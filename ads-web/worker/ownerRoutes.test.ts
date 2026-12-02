import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normaliseRow, type CatalogRow } from '../web/src/catalog.ts';
import { jpegPagesPdf } from '../web/src/jpegPdf.ts';
import { OWNER_ROUTES, matchOwnerRoute, type RouteCtx } from '../web/src/ownerRoutes.ts';
import {
  PK_SHORT_NOTE, PK_SHORT_SHOP, applyMoves, buildLines, groupLines, makeLookup, pkFallback, printAllJob, readOrderItems, sheetReason, sheetRows, storePdfName,
} from '../web/src/purchase.ts';
import { unzip, zip } from '../web/src/zip.ts';

const row = (o: Record<string, unknown>): CatalogRow => normaliseRow(o);
const ctx = (p: Partial<RouteCtx>): RouteCtx => ({
  sku: '', code: '', name: '', option: '', size: '', tab: '', wh: '', shop: '', sheetStatus: '', inCatalog: false, ...p,
});
const lookup = (rows: CatalogRow[], suppliers: [string, string][] = [], rules: { product: string; sizes: string[]; rest?: boolean; shop: string }[] = []) =>
  makeLookup(rows, new Map(suppliers), new Map(), new Map(), new Map(), new Set(), rules.map((r) => ({ rest: false, ...r })), ['PK', 'BB', 'CM', 'JW', 'CN']);

const CATALOG: CatalogRow[] = [
  row({ tab: 'PK', sku: '1011-PK-BL-32', code: '101/1', color: 'BL', size: '32', name: '101/1' }),
  row({ tab: 'CM', sku: '1012-CM-NV-30', code: '101/2', color: 'NV', size: '30' }),
  row({ tab: 'BB', sku: '5012-BB-NV-40', code: '501/2', color: 'NV', size: '40', shop: 'แพลนเนท' }),
  row({ tab: 'PK', sku: '5011-PK-MD-38', code: '501/1', color: 'MD', size: '38' }),
  row({ tab: 'PK', sku: '5013-PK-BL-36', code: '501/3', color: 'BL', size: '36' }),
  row({ tab: 'PK', sku: '5011-PK-MD-44', code: '501/1', color: 'MD', size: '44' }),
  row({ tab: 'BB', sku: 'L682-BB-BL-32', code: 'L68-2', color: 'BL', size: '32', shop: 'แพลนเนท' }),
  row({ tab: 'BB', sku: '8000-BB-LB-30', code: '8000/11', color: 'LB', size: '30', shop: '' }),
  row({ tab: 'BB', sku: 'OLD-BB-BL-30', code: 'OLD', color: 'BL', size: '30', shop: 'เลิกผลิต' }),
  row({ tab: 'BB', sku: 'J41-BB-BL-34', code: 'J41-2', color: 'BL', size: '34', shop: 'แพลนเนท' }),
  row({ tab: 'BB', sku: 'B63-BB-BL-1011', code: 'B63', color: 'BL', size: '1011', shop: 'แพลนเนท' }),
  row({ tab: 'PK', sku: '2003-PK-MR-32', code: '200/3', color: 'MR', size: '32' }),
  row({ tab: 'BB', sku: '2004-BB-BI-30', code: '200-4', color: 'BI', size: '30', shop: 'NBG' }),
  row({ tab: 'PK', sku: '2005-PK-BL-28', code: '200-5', color: 'BL', size: '28' }),
  row({ tab: 'PK', sku: '200-PK-MD-36', code: '200', color: 'MD', size: '36' }),
  row({ tab: 'PK', sku: '2005-PK-BL-38', code: '200-5', color: 'BL', size: '38' }),
  row({ tab: 'BB', sku: '200-BB-MD-27', code: '200', color: 'MD', size: '27', shop: 'NBG' }),
  row({ tab: 'JW', sku: 'CWRI39-JW-GD-10', code: 'CWRI39', color: 'GD', size: '10', name: '6-กุหลาบทอง' }),
  row({ tab: 'BB', sku: '21011-BB-BL-32', code: '21011', color: 'BL', size: '32', shop: 'แพลนเนท' }),
];

function line(sku: string, extra: Record<string, string> = {}) {
  const rows = buildLines(readOrderItems([{ SKU: sku, 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'T1', ...extra }]), lookup(CATALOG));
  return rows.find((l) => l.sku === sku || l.merged?.includes(sku) || l.sku.toUpperCase() === sku.toUpperCase()) ?? rows[0];
}

test('the owner list is one short, editable list and each why fits the printed note', () => {
  assert.deepEqual(OWNER_ROUTES.map((r) => r.id), ['jewelry', 'model-101', 'model-501-big', 'model-l68', 'model-200-pk', 'bb-no-shop']);
  for (const rule of OWNER_ROUTES) {
    assert.ok(rule.why.startsWith('กฎ:'), rule.id);
    assert.ok(rule.why.length <= 16, `${rule.id} why is ${rule.why.length} chars`);
    assert.equal(sheetReason(rule.why), rule.why);
  }
  assert.equal(sheetReason('กฎ: BB→J.BIG · ชีต: เลิกผลิต'), 'กฎ: BB→J.BIG');
  assert.equal(sheetReason(PK_SHORT_NOTE), '');
  assert.equal(sheetReason('ไม่มีที่ J.BIG'), 'ไม่มีที่ J.BIG');
});

test('model 101 goes to CM, including 101/x and a SKU stem, not a size or a longer number', () => {
  assert.equal(line('1011-PK-BL-32').group, 'CM');
  assert.equal(line('1011-PK-BL-32').note, 'กฎ: 101→CM');
  assert.equal(line('1012-CM-NV-30').group, 'CM');
  assert.equal(matchOwnerRoute(ctx({ sku: '101-CM-BL-32', inCatalog: true, tab: 'CM', size: '32' }))!.group, 'CM');
  assert.equal(matchOwnerRoute(ctx({ sku: '1011-CM-BL', code: '101/1' }))!.id, 'model-101');
  // 1011 as a size, and 21011, are not model 101. A price of 101 baht is not either.
  assert.equal(line('B63-BB-BL-1011').group, 'แพลนเนท');
  assert.equal(line('21011-BB-BL-32').group, 'แพลนเนท');
  assert.equal(matchOwnerRoute(ctx({ name: 'กางเกง ราคา 101 บาท', option: 'สีดำ, 32' })), null);
  assert.equal(matchOwnerRoute(ctx({ sku: 'B63-BB-BL-1011', size: '1011', inCatalog: true, tab: 'BB', code: 'B63', shop: 'แพลนเนท' })), null);
  const market = buildLines(readOrderItems([{
    SKU: '5409161349-1729665190325-32', 'ชื่อสินค้า': 'กางเกงยีนส์', 'ชื่อตัวเลือก': '101/1 สีดำ, 32', 'จำนวน': '1',
  }]), lookup(CATALOG));
  assert.equal(market[0].group, 'CM');
  assert.equal(market[0].label, '101/1 สีดำ');
  assert.equal(market[0].kind, 'warehouse');
});

test('501/1-3 sizes 38-44 go to J.BIG from any warehouse; other sizes stay put', () => {
  assert.equal(line('5012-BB-NV-40').group, 'J.BIG', 'sheet shop แพลนเนท loses to the owner route');
  assert.equal(line('5012-BB-NV-40').note, 'กฎ: 501 38-44');
  assert.equal(line('5011-PK-MD-38').group, 'J.BIG');
  assert.equal(line('5011-PK-MD-44').group, 'J.BIG');
  assert.equal(line('5013-PK-BL-36').group, 'PK', 'size 36 is outside 38-44');
  assert.equal(matchOwnerRoute(ctx({ sku: '5012-PK-NV-37', code: '501/2', size: '37', inCatalog: true })) , null);
  assert.equal(matchOwnerRoute(ctx({ sku: '5012-PK-NV-45', code: '501/2', size: '45', inCatalog: true })), null);
  assert.equal(matchOwnerRoute(ctx({ sku: '5014-PK-NV-40', code: '501/4', size: '40', inCatalog: true })), null);
  const unknown = buildLines(readOrderItems([{ SKU: '5013-BB-BL-42', 'จำนวน': '2' }]), lookup(CATALOG));
  assert.equal(unknown[0].group, 'J.BIG');
  assert.equal(unknown[0].size, '42');
  assert.equal(unknown[0].label, '5013-BB-BL');
});

test('L68 goes to J.BIG; 200 family sizes 28-36 go to PK; BB with no shop goes to J.BIG', () => {
  assert.equal(line('L682-BB-BL-32').group, 'J.BIG');
  assert.equal(line('L682-BB-BL-32').note, 'กฎ: L68→J.BIG');
  assert.equal(matchOwnerRoute(ctx({ name: 'L68ดำ(ซิป)', option: '32' }))!.id, 'model-l68');
  assert.equal(matchOwnerRoute(ctx({ sku: 'XL68-BB-BL-32', code: 'XL68', inCatalog: true, tab: 'BB', shop: 'แพลนเนท' })), null);
  assert.equal(line('2003-PK-MR-32').group, 'PK');
  assert.equal(line('2003-PK-MR-32').note, 'กฎ: 200 28-36');
  assert.equal(line('2004-BB-BI-30').group, 'PK', 'sheet shop NBG loses');
  assert.equal(line('2005-PK-BL-28').group, 'PK');
  assert.equal(line('200-PK-MD-36').group, 'PK');
  assert.equal(line('2005-PK-BL-38').group, 'PK');
  assert.equal(line('2005-PK-BL-38').note, '', 'size 38 is the PK tab, not the 28-36 rule');
  assert.equal(line('200-BB-MD-27').group, 'NBG');
  assert.equal(line('8000-BB-LB-30').group, 'J.BIG');
  assert.equal(line('8000-BB-LB-30').note, 'กฎ: BB→J.BIG');
  assert.equal(line('OLD-BB-BL-30').note, 'กฎ: BB→J.BIG · ชีต: เลิกผลิต');
  assert.equal(line('J41-BB-BL-34').group, 'แพลนเนท');
  const sheet = sheetRows({ name: 'J.BIG', kind: 'supplier', lines: [line('L682-BB-BL-32'), line('5012-BB-NV-40')], pieces: 2 });
  assert.deepEqual(sheet.map((r) => r.note), ['กฎ: L68→J.BIG', 'กฎ: 501 38-44']);
});

test('jewelry goes to แพคของPK, and JW/CJ are the same SKU', () => {
  const hit = line('CWRI39-JW-GD-10');
  assert.equal(hit.group, 'แพคของPK');
  assert.equal(hit.kind, 'warehouse');
  assert.equal(hit.note, 'กฎ: แพคของPK');
  const viaCj = buildLines(readOrderItems([{ SKU: 'CWRI39-CJ-GD-10', 'จำนวน': '1', 'หมายเลขคำสั่งซื้อ': 'J1' }]), lookup(CATALOG));
  assert.equal(viaCj.length, 1);
  assert.equal(viaCj[0].group, 'แพคของPK');
  assert.equal(viaCj[0].sku, 'CWRI39-JW-GD-10', 'the catalog spelling');
  assert.deepEqual(viaCj[0].merged, ['CWRI39-CJ-GD-10']);
  assert.notEqual(viaCj[0].kind, 'review');
  // Both spellings really in the catalog: each keeps its own row, neither falls into ตรวจสอบ.
  const both = [
    CATALOG.find((r) => r.sku === 'CWRI39-JW-GD-10')!,
    row({ tab: 'JW', sku: 'CWRI39-CJ-GD-10', code: 'CWRI39', color: 'GD', size: '10', name: '6-กุหลาบทอง' }),
  ];
  const lines = buildLines(readOrderItems([
    { SKU: 'CWRI39-JW-GD-10', 'จำนวน': '1' }, { SKU: 'CWRI39-CJ-GD-10', 'จำนวน': '1' },
  ]), lookup(both));
  assert.deepEqual(lines.map((l) => [l.sku, l.group]).sort(), [['CWRI39-CJ-GD-10', 'แพคของPK'], ['CWRI39-JW-GD-10', 'แพคของPK']]);
});

test('a saved size rule or จำไว้ทุกวัน beats an owner route; a move on this round beats both', () => {
  const rows = CATALOG;
  const bySupplier = buildLines(readOrderItems([{ SKU: '1011-PK-BL-32', 'จำนวน': '1' }]), lookup(rows, [['PK|1011-PK-BL', 'ร้านจำ']]));
  assert.equal(bySupplier[0].group, 'ร้านจำ');
  assert.equal(bySupplier[0].note, '');
  const bySize = buildLines(readOrderItems([{ SKU: '5012-BB-NV-40', 'จำนวน': '1' }]), lookup(rows, [], [
    { product: 'BB|5012-BB-NV', sizes: ['40'], shop: 'PK' },
  ]));
  assert.equal(bySize[0].group, 'PK');
  assert.equal(bySize[0].kind, 'warehouse');
  const base = buildLines(readOrderItems([{ SKU: '5012-BB-NV-40', 'จำนวน': '2', 'หมายเลขคำสั่งซื้อ': 'M1' }]), lookup(rows));
  assert.equal(base[0].group, 'J.BIG');
  const moved = applyMoves(base, new Map([[`${base[0].group}\u0000${base[0].sku}`, 'ร้านทดสอบ']]), new Set());
  assert.equal(moved[0].group, 'ร้านทดสอบ');
  assert.equal(moved[0].moved, true);
  assert.equal(moved[0].from, 'J.BIG');
  assert.equal(moved[0].note, '');
  assert.deepEqual(moved[0].orders, ['M1']);
});

test('200 sizes 28-36 stay on PK, and a short PK balance still falls back to the one named shop', () => {
  assert.equal(PK_SHORT_SHOP, 'ส.ประสาน');
  const rows = [row({ tab: 'PK', sku: '2003-PK-MR-32', code: '200/3', color: 'MR', size: '32' })];
  const items = readOrderItems([{ SKU: '2003-PK-MR-32', 'จำนวน': '4', 'หมายเลขคำสั่งซื้อ': 'P1' }]);
  const pk = pkFallback({ skus: new Set(['2003-PK-MR-32']), balance: new Map([['2003-PK-MR-32', 1]]), cuts: [], roundId: '2026-12-02#3', active: true });
  const lines = buildLines(items, lookup(rows), undefined, pk);
  assert.deepEqual(lines.map((l) => [l.group, l.qty, l.note]), [
    ['PK', 1, 'กฎ: 200 28-36'],
    [PK_SHORT_SHOP, 3, PK_SHORT_NOTE],
  ]);
  assert.equal(sheetRows({ name: PK_SHORT_SHOP, kind: 'supplier', lines: lines.filter((l) => l.group === PK_SHORT_SHOP), pieces: 3 })[0].note, '');
});

test('print-all is one save of the round, not one per store, and a second click is the same id', async () => {
  const groups = groupLines(buildLines(readOrderItems([
    { SKU: '1011-PK-BL-32', 'จำนวน': '1' },
    { SKU: '5012-BB-NV-40', 'จำนวน': '1' },
    { SKU: 'J41-BB-BL-34', 'จำนวน': '1' },
    { SKU: 'NOPE-ZZ-BL-32', 'จำนวน': '1' },
  ]), lookup(CATALOG)));
  assert.ok(groups.some((g) => g.kind === 'review'));
  assert.ok(groups.filter((g) => g.kind !== 'review').length >= 2);
  const job = printAllJob(groups, '2026-12-02', 3);
  assert.equal(job.roundId, '2026-12-02#3');
  assert.deepEqual(job.sheets.map((g) => g.kind).includes('review'), false);
  assert.equal(job.sheets.length, groups.length - 1, 'one sheet list, not one save per store');
  assert.equal(printAllJob(groups, '2026-12-02', 3).roundId, job.roundId, 'same date+round overwrites');
  assert.equal(storePdfName('ส.ประสาน', '2026-12-02', 3), 'ส.ประสาน 2-12 รอบ3.pdf');
  assert.deepEqual(job.sheets.map((g) => storePdfName(g.name, '2026-12-02', 3)).length, job.sheets.length);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x00, 0x00, 0xff, 0xd9]);
  const pdf = jpegPagesPdf([{ jpeg }, { jpeg }]);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 8)), '%PDF-1.4');
  const text = new TextDecoder().decode(pdf.filter((b) => b === 0x09 || (b >= 0x20 && b < 0x7f) || b === 0x0a));
  assert.equal((text.match(/\/Type \/Page(?!s)/g) ?? []).length, 2);
  const name = storePdfName('ส.ประสาน', '2026-12-02', 3);
  const packed = await zip(new Map<string, Uint8Array>([[storePdfName(job.sheets[0].name, '2026-12-02', 3), pdf], [name, pdf]]));
  const files = await unzip(packed);
  assert.ok(files.has(name));
  assert.equal(new TextDecoder().decode(files.get(name)!.slice(0, 8)), '%PDF-1.4');
});
