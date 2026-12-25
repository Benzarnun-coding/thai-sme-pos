// Scanned returned parcels from the Google Sheet "ติดตามของตีกลับ BigSeller" (tab สแกนรับของ).
// Staff pull the scanned rows into a pending list on /catalog/stock, review them, then confirm.
// Only confirm adds 'in' stock moves. After confirm, columns H–I of สแกนรับของ are written so the row highlights.
// ออเดอร์ "ยกเลิกก่อนส่ง" ถูกตัดสต็อกไปแล้ว จึงต้องคืนเข้าสต็อกเมื่อสแกนรับของ

import { cleanSku, cleanText, skuKey } from '../web/src/catalog.ts';
import { SHOP_LOCS, isShopLoc, shopTab } from '../web/src/stockLocs.ts';
import { normTrack, trackHash } from '../web/src/returns.ts';
import { parseCsv } from './model.ts';
import { sheetCsv } from './catalog.ts';
import { BadRequest } from './validate.ts';
import { locOfSku } from './stockReturns.ts';
import { saveMoves, validateMoves, type Loc } from './stock.ts';
import { readSheetValues, sheetsToken, writeSheetValues } from './googleSheets.ts';

export const RETURN_SHEET_ID = '1NSMILq1uMXxljf0eIskuda90YgrE_y4dLiGjk26hBOk';
export const SCAN_GID = '234060947';
export const LIST_GID = '1918706931';
export const SCAN_TAB = 'สแกนรับของ';
export const CONFIRMED_TEXT = 'ยืนยันเข้าสต็อกแล้ว';
const SCAN_RANGE = `'${SCAN_TAB}'!A1:I`;

export interface SheetReturnItem { sku: string; qty: number; loc: Loc | null; known: boolean }
export interface SheetReturnRow {
  id: number;
  order_id: string;
  tracks: string[];
  condition: string;
  note: string;
  scanner: string;
  scanned_at: string;
  order_type: string;
  shop: string;
  items_raw: string;
  items: SheetReturnItem[];
  problems: string[];
  flags: string[];
  sheet_rows: number[];
  sheet_status: string;
  status: 'pending' | 'approved' | 'rejected' | 'already';
  created_by: string;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
}

export interface ScanLine {
  row: number;
  track: string;
  scanned_at: string;
  condition: string;
  scanner: string;
  note: string;
  match: string;
  order_id: string;
  sheet_status: string;
}

export interface ReturnOrder {
  order_id: string;
  shop: string;
  track: string;
  return_track: string;
  order_type: string;
  items_raw: string;
  qty: number;
}

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const WAREHOUSE = new Set(['PK', ...SHOP_LOCS.map((l) => l.toUpperCase())]);
const BAD_CONDITION = /ไม่ครบ|เสียหาย|ผิดรุ่น/;

/** Warehouse of a SKU: 2nd segment when it is a known tab (PK, BB, CM …), else the first known warehouse token (NI8-2-PK-NV-28). */
export function locOfReturnSku(sku: string): Loc | null {
  const direct = locOfSku(sku);
  if (direct) return direct;
  for (const part of cleanSku(sku).split('-')) {
    const tab = part.toUpperCase();
    if (!WAREHOUSE.has(tab)) continue;
    const loc = locOfSku(`x-${tab}-x-x`);
    if (loc) return loc;
  }
  return null;
}

/** "5012-PK-NV-34 x1, 5013-PK-BL-34 x1" → SKU + qty. "J419-BB-BR -30 x1" loses the stray space via cleanSku. */
export function parseReturnItems(text: string): { sku: string; qty: number }[] {
  const out: { sku: string; qty: number }[] = [];
  for (const part of String(text ?? '').split(',')) {
    const t = part.replace(/[\u200b-\u200d\u2060\ufeff]/g, '').trim();
    if (!t) continue;
    const m = /^(.*?)\s*[x×*]\s*(\d+)\s*$/i.exec(t);
    const sku = cleanSku(m ? m[1] : t);
    const qty = Math.max(1, Math.round(Number(m ? m[2] : 1) || 1));
    if (sku) out.push({ sku, qty });
  }
  return out;
}

export function parseScanRows(rows: string[][]): ScanLine[] {
  const out: ScanLine[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const track = cleanText(r[0], 80);
    if (!track) continue;
    out.push({
      row: i + 1,
      track,
      scanned_at: cleanText(r[1], 40),
      condition: cleanText(r[2], 40),
      scanner: cleanText(r[3], 40),
      note: cleanText(r[4], 200),
      match: cleanText(r[5], 120),
      order_id: cleanText(r[6], 80),
      sheet_status: cleanText(r[7], 80),
    });
  }
  return out;
}

export function parseReturnOrders(rows: string[][]): Map<string, ReturnOrder> {
  const out = new Map<string, ReturnOrder>();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const order_id = cleanText(r[0], 80);
    if (!order_id) continue;
    out.set(order_id, {
      order_id,
      shop: cleanText(r[2], 80),
      track: cleanText(r[4], 80),
      return_track: cleanText(r[5], 80),
      order_type: cleanText(r[6], 40),
      items_raw: cleanText(r[8], 400),
      qty: Math.round(Number(r[9]) || 0),
    });
  }
  return out;
}

export function isDupMatch(match: string): boolean {
  return /🔁|ซ้ำ/.test(match);
}
export function isMissMatch(match: string, orderId: string): boolean {
  return !orderId || /❓|ไม่พบ/.test(match);
}

export function conditionFlags(condition: string): string[] {
  return BAD_CONDITION.test(condition) ? [`สภาพ: ${condition}`] : [];
}

/** Rows in สแกนรับของ that belong to this order (matched order ID in G, or scanned number in A). */
export function matchingScanRows(scans: ScanLine[], orderId: string, tracks: string[]): number[] {
  const want = new Set(tracks.map(normTrack).filter(Boolean));
  const id = orderId.trim();
  const rows: number[] = [];
  for (const s of scans) {
    if ((id && s.order_id === id) || want.has(normTrack(s.track))) rows.push(s.row);
  }
  return [...new Set(rows)];
}

export function bkkConfirmStamp(user: string, at = new Date()): string {
  const t = at.toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }).slice(0, 16);
  return user ? `${t} · ${user}` : t;
}

async function fetchCsvRows(gid: string): Promise<string[][]> {
  const res = await sheetCsv(RETURN_SHEET_ID, gid);
  return parseCsv(await res.text());
}

async function loadSkuIndex(db: D1Database): Promise<Map<string, { sku: string; loc: Loc }>> {
  const idx = new Map<string, { sku: string; loc: Loc }>();
  const pk = (await db.prepare("SELECT sku FROM stock_locs WHERE loc = 'pk'").all<{ sku: string }>()).results;
  for (const r of pk) idx.set(skuKey(r.sku), { sku: r.sku, loc: 'pk' });
  const shops = (await db.prepare(
    `SELECT tab, sku FROM catalog WHERE tab IN (SELECT value FROM json_each(?1))`,
  ).bind(JSON.stringify(SHOP_LOCS.map(shopTab))).all<{ tab: string; sku: string }>()).results;
  for (const r of shops) {
    const loc = r.tab.toLowerCase();
    if (isShopLoc(loc) && !idx.has(skuKey(r.sku))) idx.set(skuKey(r.sku), { sku: r.sku, loc });
  }
  return idx;
}

function resolveItems(raw: string, idx: Map<string, { sku: string; loc: Loc }>): { items: SheetReturnItem[]; problems: string[] } {
  const parsed = parseReturnItems(raw);
  const problems: string[] = [];
  if (!parsed.length) problems.push('ไม่มีรายการสินค้า');
  const items: SheetReturnItem[] = parsed.map((p) => {
    if (p.sku === '?' || p.sku.startsWith('?')) {
      problems.push('รหัสสินค้าเป็น ?');
      return { sku: p.sku, qty: p.qty, loc: null, known: false };
    }
    const hit = idx.get(skuKey(p.sku));
    const loc = hit?.loc ?? locOfReturnSku(p.sku);
    if (!hit) problems.push(`ไม่พบ SKU ในสต็อก: ${p.sku}`);
    if (!loc) problems.push(`ไม่รู้คลังของ ${p.sku}`);
    return { sku: hit?.sku ?? p.sku, qty: p.qty, loc, known: !!hit };
  });
  return { items, problems: [...new Set(problems)] };
}

function rowFromDb(r: any): SheetReturnRow {
  const parse = <T>(s: string, fallback: T): T => { try { return JSON.parse(s || '') as T; } catch { return fallback; } };
  return {
    id: r.id, order_id: r.order_id, tracks: parse(r.tracks, []), condition: r.condition, note: r.note, scanner: r.scanner,
    scanned_at: r.scanned_at, order_type: r.order_type, shop: r.shop, items_raw: r.items_raw, items: parse(r.items, []),
    problems: parse(r.problems, []), flags: parse(r.flags, []), sheet_rows: parse(r.sheet_rows, []), sheet_status: r.sheet_status,
    status: r.status, created_by: r.created_by, created_at: r.created_at, decided_by: r.decided_by, decided_at: r.decided_at,
  };
}

export async function listSheetReturns(db: D1Database): Promise<SheetReturnRow[]> {
  const rows = (await db.prepare(
    `SELECT * FROM stock_sheet_returns
     WHERE status = 'pending' OR created_at >= ?1
     ORDER BY (status = 'pending') DESC, id DESC LIMIT 2000`,
  ).bind(new Date(Date.now() - 21 * 86400_000).toISOString()).all()).results;
  return rows.map(rowFromDb);
}

async function alreadyRestocked(db: D1Database, orderId: string, hashes: string[]): Promise<boolean> {
  if (await db.prepare("SELECT 1 FROM stock_sheet_returns WHERE order_id = ?1 AND status IN ('approved', 'already') LIMIT 1").bind(orderId).first()) return true;
  if (await db.prepare("SELECT 1 FROM stock_moves WHERE ref = ?1 AND kind = 'in' LIMIT 1").bind(`sheet-return:${orderId}`).first()) return true;
  for (const h of hashes) {
    if (await db.prepare("SELECT 1 FROM stock_returns WHERE track_hash = ?1 AND status != 'rejected' LIMIT 1").bind(h).first()) return true;
  }
  if (await db.prepare("SELECT 1 FROM stock_returns WHERE track_hash LIKE ?1 AND status != 'rejected' LIMIT 1").bind(`fb:${orderId}:%`).first()) return true;
  return false;
}

export async function syncSheetReturns(db: D1Database, user: string): Promise<{ added: number; updated: number; skipped: number; unmatched: number }> {
  const [scanRows, listRows, idx] = await Promise.all([fetchCsvRows(SCAN_GID), fetchCsvRows(LIST_GID), loadSkuIndex(db)]);
  const scans = parseScanRows(scanRows);
  const orders = parseReturnOrders(listRows);
  const existing = new Map((await db.prepare('SELECT order_id, status FROM stock_sheet_returns').all<{ order_id: string; status: string }>()).results.map((r) => [r.order_id, r.status]));

  type Group = { order_id: string; tracks: string[]; rows: number[]; condition: string; note: string; scanner: string; scanned_at: string; sheet_status: string; unmatched: boolean };
  const groups = new Map<string, Group>();
  let unmatched = 0;
  for (const s of scans) {
    const miss = isMissMatch(s.match, s.order_id);
    const key = miss ? `?:${normTrack(s.track)}` : s.order_id;
    if (miss) unmatched++;
    const g = groups.get(key) ?? { order_id: key, tracks: [], rows: [], condition: '', note: '', scanner: '', scanned_at: '', sheet_status: '', unmatched: miss };
    if (!g.tracks.includes(s.track)) g.tracks.push(s.track);
    g.rows.push(s.row);
    if (!g.condition && s.condition) g.condition = s.condition;
    if (!g.note && s.note) g.note = s.note;
    if (!g.scanner && s.scanner) g.scanner = s.scanner;
    if (!g.scanned_at && s.scanned_at) g.scanned_at = s.scanned_at;
    if (s.sheet_status) g.sheet_status = s.sheet_status;
    groups.set(key, g);
  }

  const now = new Date().toISOString();
  let added = 0, updated = 0, skipped = 0;
  for (const g of groups.values()) {
    const prev = existing.get(g.order_id);
    if (prev && prev !== 'pending') { skipped++; continue; }
    const hashes = await Promise.all(g.tracks.map((t) => trackHash(t)));
    const order = g.unmatched ? undefined : orders.get(g.order_id);
    const problems: string[] = [];
    if (g.unmatched) problems.push('จับคู่เลขออเดอร์ไม่ได้');
    if (!g.unmatched && !order) problems.push('ไม่พบออเดอร์ในแท็บรายการตีกลับ');
    const resolved = resolveItems(order?.items_raw ?? '', idx);
    problems.push(...resolved.problems);
    const flags = conditionFlags(g.condition);
    if (await alreadyRestocked(db, g.order_id, hashes)) problems.push('เคยคืนเข้าสต็อกแล้ว');
    const payload = {
      tracks: JSON.stringify(g.tracks), track_hashes: JSON.stringify(hashes), condition: g.condition, note: g.note,
      scanner: g.scanner, scanned_at: g.scanned_at, order_type: order?.order_type ?? '', shop: order?.shop ?? '',
      items_raw: order?.items_raw ?? '', items: JSON.stringify(resolved.items), problems: JSON.stringify([...new Set(problems)]),
      flags: JSON.stringify(flags), sheet_rows: JSON.stringify(g.rows), sheet_status: g.sheet_status,
    };
    if (prev === 'pending') {
      await db.prepare(
        `UPDATE stock_sheet_returns SET tracks=?2, track_hashes=?3, condition=?4, note=?5, scanner=?6, scanned_at=?7,
         order_type=?8, shop=?9, items_raw=?10, items=?11, problems=?12, flags=?13, sheet_rows=?14, sheet_status=?15
         WHERE order_id=?1 AND status='pending'`,
      ).bind(g.order_id, payload.tracks, payload.track_hashes, payload.condition, payload.note, payload.scanner, payload.scanned_at,
        payload.order_type, payload.shop, payload.items_raw, payload.items, payload.problems, payload.flags, payload.sheet_rows, payload.sheet_status).run();
      updated++;
    } else {
      await db.prepare(
        `INSERT INTO stock_sheet_returns (order_id, tracks, track_hashes, condition, note, scanner, scanned_at, order_type, shop,
          items_raw, items, problems, flags, sheet_rows, sheet_status, status, created_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'pending', ?16, ?17)`,
      ).bind(g.order_id, payload.tracks, payload.track_hashes, payload.condition, payload.note, payload.scanner, payload.scanned_at,
        payload.order_type, payload.shop, payload.items_raw, payload.items, payload.problems, payload.flags, payload.sheet_rows,
        payload.sheet_status, user, now).run();
      added++;
    }
  }
  return { added, updated, skipped, unmatched };
}

function blocking(row: SheetReturnRow): string[] {
  return row.problems.filter((p) => p !== 'เคยคืนเข้าสต็อกแล้ว');
}

async function addStockFor(db: D1Database, row: SheetReturnRow, user: string): Promise<void> {
  const byLoc = new Map<Loc, { sku: string; qty: number }[]>();
  for (const it of row.items) {
    if (!it.loc || !it.known) throw new BadRequest(`คืนเข้าสต็อกไม่ได้: ${it.sku}`);
    byLoc.set(it.loc, [...(byLoc.get(it.loc) ?? []), { sku: it.sku, qty: it.qty }]);
  }
  if (!byLoc.size) throw new BadRequest('ไม่มีสินค้าให้คืนเข้าสต็อก');
  const note = cleanText(`พัสดุตีกลับชีต #${row.order_id}${row.condition ? ` · ${row.condition}` : ''}`, 200);
  for (const [loc, items] of byLoc) {
    await saveMoves(db, validateMoves({ loc, kind: 'in', date: today(), note, items }), user, `sheet-return:${row.order_id}`);
  }
  const now = new Date().toISOString();
  const hashes: string[] = JSON.parse((await db.prepare('SELECT track_hashes FROM stock_sheet_returns WHERE id = ?1').bind(row.id).first<{ track_hashes: string }>())?.track_hashes ?? '[]');
  const tail = (row.tracks[0] ?? row.order_id).slice(-4);
  const recs = hashes.flatMap((hash) => row.items.filter((i) => i.loc).map((i) => ({ loc: i.loc, sku: i.sku, qty: i.qty, hash, tail })));
  if (recs.length) {
    await db.prepare(
      `INSERT INTO stock_returns (loc, sku, qty, track_hash, track_tail, status, created_by, created_at, decided_by, decided_at)
       SELECT value ->> '$.loc', value ->> '$.sku', value ->> '$.qty', value ->> '$.hash', value ->> '$.tail', 'approved', ?2, ?3, ?2, ?3
       FROM json_each(?1)`,
    ).bind(JSON.stringify(recs), user, now).run();
  }
}

export async function decideSheetReturn(db: D1Database, id: number, approve: boolean, user: string): Promise<SheetReturnRow> {
  const raw = await db.prepare('SELECT * FROM stock_sheet_returns WHERE id = ?1').bind(id).first();
  if (!raw) throw new BadRequest('ไม่พบรายการนี้');
  const row = rowFromDb(raw);
  if (row.status !== 'pending') throw new BadRequest('รายการนี้ตัดสินไปแล้ว');
  if (!approve) {
    const claim = await db.prepare("UPDATE stock_sheet_returns SET status='rejected', decided_by=?2, decided_at=?3 WHERE id=?1 AND status='pending'")
      .bind(id, user, new Date().toISOString()).run();
    if ((claim.meta.changes ?? 0) === 0) throw new BadRequest('รายการนี้ตัดสินไปแล้ว');
    return rowFromDb(await db.prepare('SELECT * FROM stock_sheet_returns WHERE id = ?1').bind(id).first());
  }
  if (row.order_id.startsWith('?:')) throw new BadRequest('แถวนี้ยังจับคู่เลขออเดอร์ไม่ได้');
  const already = row.problems.includes('เคยคืนเข้าสต็อกแล้ว') || await alreadyRestocked(db, row.order_id, JSON.parse(String((raw as { track_hashes?: string }).track_hashes || '[]')));
  if (!already && blocking(row).length) throw new BadRequest(`ยังยืนยันไม่ได้: ${blocking(row).join(' · ')}`);
  const claim = await db.prepare("UPDATE stock_sheet_returns SET status=?2, decided_by=?3, decided_at=?4 WHERE id=?1 AND status='pending'")
    .bind(id, already ? 'already' : 'approved', user, new Date().toISOString()).run();
  if ((claim.meta.changes ?? 0) === 0) throw new BadRequest('รายการนี้ตัดสินไปแล้ว');
  if (!already) {
    try { await addStockFor(db, row, user); }
    catch (e) {
      await db.prepare("UPDATE stock_sheet_returns SET status='pending', decided_by=NULL, decided_at=NULL WHERE id=?1").bind(id).run();
      throw e;
    }
  }
  return rowFromDb(await db.prepare('SELECT * FROM stock_sheet_returns WHERE id = ?1').bind(id).first());
}

export async function decideSheetReturns(db: D1Database, ids: number[], approve: boolean, user: string): Promise<{ ok: number; errors: { id: number; error: string }[] }> {
  const errors: { id: number; error: string }[] = [];
  let ok = 0;
  for (const id of ids) {
    try { await decideSheetReturn(db, id, approve, user); ok++; }
    catch (e: any) { errors.push({ id, error: e.message ?? String(e) }); }
  }
  return { ok, errors };
}

/** Write H–I for matching scan rows. Never writes columns A–G. */
export async function writeSheetConfirm(env: { GOOGLE_SA_KEY?: string }, row: SheetReturnRow, user: string): Promise<void> {
  const token = await sheetsToken(env.GOOGLE_SA_KEY);
  const values = await readSheetValues(token, RETURN_SHEET_ID, SCAN_RANGE);
  const header = values[0] ?? [];
  const scans = parseScanRows(values);
  const tracks = row.tracks;
  const orderId = row.order_id.startsWith('?:') ? '' : row.order_id;
  const rows = matchingScanRows(scans, orderId, tracks);
  if (!rows.length) throw new Error('ไม่พบแถวในแท็บสแกนรับของ');
  const stamp = bkkConfirmStamp(user);
  const data: { range: string; values: string[][] }[] = [];
  if (cleanText(header[7], 40) !== 'สถานะคืนเข้าสต็อก') data.push({ range: `'${SCAN_TAB}'!H1`, values: [['สถานะคืนเข้าสต็อก']] });
  if (cleanText(header[8], 40) !== 'เวลายืนยันเข้าสต็อก') data.push({ range: `'${SCAN_TAB}'!I1`, values: [['เวลายืนยันเข้าสต็อก']] });
  for (const n of rows) {
    data.push({ range: `'${SCAN_TAB}'!H${n}`, values: [[CONFIRMED_TEXT]] });
    data.push({ range: `'${SCAN_TAB}'!I${n}`, values: [[stamp]] });
  }
  await writeSheetValues(token, RETURN_SHEET_ID, data);
}

export async function syncSheetStatus(db: D1Database, env: { GOOGLE_SA_KEY?: string }, id: number, user: string): Promise<SheetReturnRow> {
  const raw = await db.prepare('SELECT * FROM stock_sheet_returns WHERE id = ?1').bind(id).first();
  if (!raw) throw new BadRequest('ไม่พบรายการนี้');
  const row = rowFromDb(raw);
  if (row.status !== 'approved' && row.status !== 'already') throw new BadRequest('เขียนชีตได้หลังยืนยันแล้วเท่านั้น');
  try {
    await writeSheetConfirm(env, row, row.decided_by || user);
    await db.prepare("UPDATE stock_sheet_returns SET sheet_status = 'ok' WHERE id = ?1").bind(id).run();
  } catch (e: any) {
    await db.prepare('UPDATE stock_sheet_returns SET sheet_status = ?2 WHERE id = ?1').bind(id, `error: ${String(e.message ?? e).slice(0, 180)}`).run();
    throw e;
  }
  return rowFromDb(await db.prepare('SELECT * FROM stock_sheet_returns WHERE id = ?1').bind(id).first());
}

export async function confirmAndWrite(db: D1Database, env: { GOOGLE_SA_KEY?: string }, ids: number[], user: string): Promise<{
  decided: { ok: number; errors: { id: number; error: string }[] };
  sheet: { ok: number; errors: { id: number; error: string }[] };
}> {
  const decided = await decideSheetReturns(db, ids, true, user);
  const sheet = { ok: 0, errors: [] as { id: number; error: string }[] };
  for (const id of ids) {
    const raw = await db.prepare("SELECT status FROM stock_sheet_returns WHERE id = ?1").bind(id).first<{ status: string }>();
    if (raw?.status !== 'approved' && raw?.status !== 'already') continue;
    try { await syncSheetStatus(db, env, id, user); sheet.ok++; }
    catch (e: any) { sheet.errors.push({ id, error: e.message ?? String(e) }); }
  }
  return { decided, sheet };
}
