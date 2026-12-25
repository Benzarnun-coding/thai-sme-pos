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
import { validateMoves, type Loc } from './stock.ts';
import { readSheetValues, sheetsToken, writeSheetValues } from './googleSheets.ts';

export const RETURN_SHEET_ID = '1NSMILq1uMXxljf0eIskuda90YgrE_y4dLiGjk26hBOk';
export const SCAN_GID = '234060947';
export const LIST_GID = '1918706931';
export const SCAN_TAB = 'สแกนรับของ';
export const CONFIRMED_TEXT = 'ยืนยันเข้าสต็อกแล้ว';
const MOVE_REF = 'sheet-return:';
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
const GOOD_CONDITION = 'ครบ';
const ALREADY = 'เคยคืนเข้าสต็อกแล้ว';
/** Orders per confirm request. The number of queries doesn't grow with it; it keeps one press short. */
export const MAX_DECIDE = 50;
/** Rows per upsert statement: the sheet has ~1,000 scans and D1 caps queries per request, so never one query per row. */
const SYNC_CHUNK = 200;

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

/** Only 'ครบ' may go in with the batch button; a blank or bad condition needs someone to look at that order. */
export function conditionFlags(condition: string): string[] {
  if (!condition) return ['ยังไม่ได้ระบุสภาพ'];
  return condition === GOOD_CONDITION ? [] : [`สภาพ: ${condition}`];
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

/** Which of these orders already went back into stock (this card, or the scan card by parcel / Facebook order). Always 4 queries. */
async function restockedOrders(db: D1Database, orders: { order_id: string; hashes: string[] }[]): Promise<Set<string>> {
  const ids = JSON.stringify(orders.map((o) => o.order_id));
  const [decided, moved, scanned, facebook] = await db.batch<{ v: string }>([
    db.prepare("SELECT order_id AS v FROM stock_sheet_returns WHERE status IN ('approved', 'already') AND order_id IN (SELECT value FROM json_each(?1))").bind(ids),
    db.prepare(`SELECT substr(ref, ${MOVE_REF.length + 1}) AS v FROM stock_moves WHERE kind = 'in' AND ref IN (SELECT '${MOVE_REF}' || value FROM json_each(?1))`).bind(ids),
    db.prepare("SELECT track_hash AS v FROM stock_returns WHERE status != 'rejected' AND track_hash IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(orders.flatMap((o) => o.hashes))),
    db.prepare("SELECT DISTINCT track_hash AS v FROM stock_returns WHERE status != 'rejected' AND track_hash >= 'fb:' AND track_hash < 'fb;'"),
  ]);
  const done = new Set([...decided.results, ...moved.results].map((r) => r.v));
  for (const r of facebook.results) done.add(r.v.split(':')[1]);
  const hashes = new Set(scanned.results.map((r) => r.v));
  return new Set(orders.filter((o) => done.has(o.order_id) || o.hashes.some((h) => hashes.has(h))).map((o) => o.order_id));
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
    // Scanned twice with different conditions: keep the bad one.
    if (s.condition && (!g.condition || g.condition === GOOD_CONDITION)) g.condition = s.condition;
    if (!g.note && s.note) g.note = s.note;
    if (!g.scanner && s.scanner) g.scanner = s.scanner;
    if (!g.scanned_at && s.scanned_at) g.scanned_at = s.scanned_at;
    if (s.sheet_status) g.sheet_status = s.sheet_status;
    groups.set(key, g);
  }

  const now = new Date().toISOString();
  let updated = 0, skipped = 0;
  const open: (Group & { hashes: string[] })[] = [];
  for (const g of groups.values()) {
    const prev = existing.get(g.order_id);
    if (prev && prev !== 'pending') { skipped++; continue; }
    if (prev) updated++;
    open.push({ ...g, hashes: await Promise.all(g.tracks.map((t) => trackHash(t))) });
  }
  const restocked = await restockedOrders(db, open);
  const recs = open.map((g) => {
    const order = g.unmatched ? undefined : orders.get(g.order_id);
    const resolved = resolveItems(order?.items_raw ?? '', idx);
    const problems = [
      ...(g.unmatched ? ['จับคู่เลขออเดอร์ไม่ได้'] : order ? [] : ['ไม่พบออเดอร์ในแท็บรายการตีกลับ']),
      ...resolved.problems,
      ...(restocked.has(g.order_id) ? [ALREADY] : []),
    ];
    return {
      order_id: g.order_id, tracks: JSON.stringify(g.tracks), track_hashes: JSON.stringify(g.hashes), condition: g.condition, note: g.note,
      scanner: g.scanner, scanned_at: g.scanned_at, order_type: order?.order_type ?? '', shop: order?.shop ?? '',
      items_raw: order?.items_raw ?? '', items: JSON.stringify(resolved.items), problems: JSON.stringify([...new Set(problems)]),
      flags: JSON.stringify(conditionFlags(g.condition)), sheet_rows: JSON.stringify(g.rows), sheet_status: g.sheet_status,
    };
  });
  const cols = ['order_id', 'tracks', 'track_hashes', 'condition', 'note', 'scanner', 'scanned_at', 'order_type', 'shop', 'items_raw', 'items', 'problems', 'flags', 'sheet_rows', 'sheet_status'];
  const upserts: D1PreparedStatement[] = [];
  for (let i = 0; i < recs.length; i += SYNC_CHUNK) {
    upserts.push(db.prepare(
      `INSERT INTO stock_sheet_returns (${cols.join(', ')}, status, created_by, created_at)
       SELECT ${cols.map((c) => `value ->> '$.${c}'`).join(', ')}, 'pending', ?2, ?3 FROM json_each(?1) WHERE true
       ON CONFLICT (order_id) DO UPDATE SET ${cols.slice(1).map((c) => `${c} = excluded.${c}`).join(', ')}
       WHERE stock_sheet_returns.status = 'pending'`,
    ).bind(JSON.stringify(recs.slice(i, i + SYNC_CHUNK)), user, now));
  }
  if (upserts.length) await db.batch(upserts);
  return { added: recs.length - updated, updated, skipped, unmatched };
}

const blocking = (row: SheetReturnRow) => row.problems.filter((p) => p !== ALREADY);

async function rowsByIds(db: D1Database, ids: number[]): Promise<(SheetReturnRow & { hashes: string[] })[]> {
  const rows = (await db.prepare('SELECT * FROM stock_sheet_returns WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id').bind(JSON.stringify(ids)).all<any>()).results;
  return rows.map((r) => ({ ...rowFromDb(r), hashes: JSON.parse(r.track_hashes || '[]') as string[] }));
}

/** Of these items, the ones that are still in our stock lists: "loc|sku". */
async function knownItems(db: D1Database, items: SheetReturnItem[]): Promise<Set<string>> {
  const json = JSON.stringify(items.map((i) => ({ loc: i.loc, tab: i.loc && isShopLoc(i.loc) ? shopTab(i.loc) : '', sku: i.sku })));
  const [pk, shops] = await db.batch<{ loc: string; sku: string }>([
    db.prepare("SELECT s.loc, s.sku FROM json_each(?1) j CROSS JOIN stock_locs s ON s.loc = j.value ->> '$.loc' AND s.sku = j.value ->> '$.sku'").bind(json),
    db.prepare("SELECT j.value ->> '$.loc' AS loc, c.sku FROM json_each(?1) j CROSS JOIN catalog c ON c.tab = j.value ->> '$.tab' AND c.sku = j.value ->> '$.sku'").bind(json),
  ]);
  return new Set([...pk.results.filter((r) => r.loc === 'pk'), ...shops.results].map((r) => `${r.loc}|${r.sku}`));
}

export interface Decided { ok: number; errors: { id: number; error: string }[] }

/**
 * Confirm or skip up to MAX_DECIDE orders. Everything that can be refused is checked first; then the stock moves of every
 * warehouse, the parcel history and the status change go in as one transaction. So an order is either fully in stock and
 * confirmed, or untouched and still pending, and a second press at the same moment adds nothing (the inserts need 'pending').
 */
export async function decideSheetReturns(db: D1Database, idsIn: number[], approve: boolean, user: string): Promise<Decided> {
  const ids = [...new Set(idsIn)];
  if (ids.length > MAX_DECIDE) throw new BadRequest(`ยืนยันได้ครั้งละไม่เกิน ${MAX_DECIDE} รายการ`);
  const errors: Decided['errors'] = [];
  const rows = await rowsByIds(db, ids);
  const found = new Set(rows.map((r) => r.id));
  for (const id of ids) if (!found.has(id)) errors.push({ id, error: 'ไม่พบรายการนี้' });
  const pending = rows.filter((r) => r.status === 'pending' || (errors.push({ id: r.id, error: 'รายการนี้ตัดสินไปแล้ว' }), false));
  const now = new Date().toISOString();

  const decisions: { id: number; status: 'approved' | 'already' | 'rejected' }[] = [];
  const moves: object[] = [];
  const history: object[] = [];
  if (!approve) decisions.push(...pending.map((r) => ({ id: r.id, status: 'rejected' as const })));
  else if (pending.length) {
    const restocked = await restockedOrders(db, pending);
    const known = await knownItems(db, pending.flatMap((r) => r.items));
    const seen = new Set<string>(); // parcels in this press, so one parcel under two orders goes in once
    for (const row of pending) {
      try {
        if (row.order_id.startsWith('?:')) throw new BadRequest('แถวนี้ยังจับคู่เลขออเดอร์ไม่ได้');
        if (restocked.has(row.order_id) || row.problems.includes(ALREADY) || row.hashes.some((h) => seen.has(h))) {
          decisions.push({ id: row.id, status: 'already' });
          continue;
        }
        if (blocking(row).length) throw new BadRequest(`ยังยืนยันไม่ได้: ${blocking(row).join(' · ')}`);
        const flags = conditionFlags(row.condition);
        if (ids.length > 1 && flags.length) throw new BadRequest(`#${row.order_id} ${flags.join(' · ')} — ต้องดูของแล้วยืนยันทีละรายการ`);
        if (!row.items.length) throw new BadRequest('ไม่มีสินค้าให้คืนเข้าสต็อก');
        const gone = row.items.filter((i) => !i.loc || !known.has(`${i.loc}|${i.sku}`));
        if (gone.length) throw new BadRequest(`ไม่ใช่สินค้าในสต็อก: ${gone.map((i) => i.sku).join(', ')}`);
        const note = `พัสดุตีกลับชีต #${row.order_id}${row.condition ? ` · ${row.condition}` : ''}`;
        const checked = [...new Set(row.items.map((i) => i.loc!))].map((loc) =>
          validateMoves({ loc, kind: 'in', date: today(), note, items: row.items.filter((i) => i.loc === loc) }));
        for (const m of checked) for (const i of m.items) moves.push({ id: row.id, loc: m.loc, sku: i.sku, qty: i.qty, ref: MOVE_REF + row.order_id, date: m.date, note: m.note });
        const tail = (row.tracks[0] ?? row.order_id).slice(-4);
        for (const hash of row.hashes) {
          seen.add(hash);
          for (const i of row.items) history.push({ id: row.id, loc: i.loc, sku: i.sku, qty: i.qty, hash, tail });
        }
        decisions.push({ id: row.id, status: 'approved' });
      } catch (e: any) { errors.push({ id: row.id, error: e.message ?? String(e) }); }
    }
  }
  if (!decisions.length) return { ok: 0, errors };

  const stillPending = "JOIN stock_sheet_returns p ON p.id = j.value ->> '$.id' AND p.status = 'pending'";
  const res = await db.batch<{ id: number }>([
    db.prepare(
      `INSERT INTO stock_moves (loc, sku, qty, kind, ref, date, note, created_by, created_at)
       SELECT j.value ->> '$.loc', j.value ->> '$.sku', j.value ->> '$.qty', 'in', j.value ->> '$.ref', j.value ->> '$.date', j.value ->> '$.note', ?2, ?3
       FROM json_each(?1) j ${stillPending}`,
    ).bind(JSON.stringify(moves), user, now),
    db.prepare(
      `INSERT INTO stock_returns (loc, sku, qty, track_hash, track_tail, status, created_by, created_at, decided_by, decided_at)
       SELECT j.value ->> '$.loc', j.value ->> '$.sku', j.value ->> '$.qty', j.value ->> '$.hash', j.value ->> '$.tail', 'approved', ?2, ?3, ?2, ?3
       FROM json_each(?1) j ${stillPending}`,
    ).bind(JSON.stringify(history), user, now),
    // Last: the inserts above only run for rows that are still pending.
    db.prepare(
      `UPDATE stock_sheet_returns SET decided_by = ?2, decided_at = ?3,
         status = (SELECT j.value ->> '$.status' FROM json_each(?1) j WHERE j.value ->> '$.id' = stock_sheet_returns.id)
       WHERE status = 'pending' AND id IN (SELECT value ->> '$.id' FROM json_each(?1)) RETURNING id`,
    ).bind(JSON.stringify(decisions), user, now),
  ]);
  const done = new Set(res[2].results.map((r) => r.id));
  for (const d of decisions) if (!done.has(d.id)) errors.push({ id: d.id, error: 'รายการนี้ตัดสินไปแล้ว' });
  return { ok: done.size, errors };
}

/** Write H–I for the scan rows of these orders: one read and one write for all of them. Never writes columns A–G. */
export async function writeSheetConfirm(env: { GOOGLE_SA_KEY?: string }, rows: SheetReturnRow[], user: string): Promise<Decided> {
  const token = await sheetsToken(env.GOOGLE_SA_KEY);
  const values = await readSheetValues(token, RETURN_SHEET_ID, SCAN_RANGE);
  const header = values[0] ?? [];
  const scans = parseScanRows(values);
  const data: { range: string; values: string[][] }[] = [];
  if (cleanText(header[7], 40) !== 'สถานะคืนเข้าสต็อก') data.push({ range: `'${SCAN_TAB}'!H1`, values: [['สถานะคืนเข้าสต็อก']] });
  if (cleanText(header[8], 40) !== 'เวลายืนยันเข้าสต็อก') data.push({ range: `'${SCAN_TAB}'!I1`, values: [['เวลายืนยันเข้าสต็อก']] });
  const errors: Decided['errors'] = [];
  for (const row of rows) {
    const lines = matchingScanRows(scans, row.order_id.startsWith('?:') ? '' : row.order_id, row.tracks);
    if (!lines.length) { errors.push({ id: row.id, error: 'ไม่พบแถวในแท็บสแกนรับของ' }); continue; }
    const stamp = bkkConfirmStamp(row.decided_by || user, row.decided_at ? new Date(row.decided_at) : new Date());
    for (const n of lines) {
      data.push({ range: `'${SCAN_TAB}'!H${n}`, values: [[CONFIRMED_TEXT]] });
      data.push({ range: `'${SCAN_TAB}'!I${n}`, values: [[stamp]] });
    }
  }
  if (errors.length < rows.length) await writeSheetValues(token, RETURN_SHEET_ID, data);
  return { ok: rows.length - errors.length, errors };
}

/** Writes the sheet for confirmed orders and remembers per order whether it worked. The stock is never undone from here. */
export async function syncSheetStatus(db: D1Database, env: { GOOGLE_SA_KEY?: string }, ids: number[], user: string): Promise<Decided> {
  const rows = (await rowsByIds(db, ids)).filter((r) => r.status === 'approved' || r.status === 'already');
  if (!rows.length) return { ok: 0, errors: [] };
  let out: Decided;
  try { out = await writeSheetConfirm(env, rows, user); }
  catch (e: any) { out = { ok: 0, errors: rows.map((r) => ({ id: r.id, error: String(e.message ?? e) })) }; }
  const bad = new Map(out.errors.map((e) => [e.id, e.error]));
  await db.prepare(
    `UPDATE stock_sheet_returns SET sheet_status = (SELECT j.value ->> '$.s' FROM json_each(?1) j WHERE j.value ->> '$.id' = stock_sheet_returns.id)
     WHERE id IN (SELECT value ->> '$.id' FROM json_each(?1))`,
  ).bind(JSON.stringify(rows.map((r) => ({ id: r.id, s: bad.has(r.id) ? `error: ${bad.get(r.id)!.slice(0, 180)}` : 'ok' })))).run();
  return out;
}

export async function confirmAndWrite(db: D1Database, env: { GOOGLE_SA_KEY?: string }, ids: number[], user: string): Promise<{ decided: Decided; sheet: Decided }> {
  const decided = await decideSheetReturns(db, ids, true, user);
  return { decided, sheet: await syncSheetStatus(db, env, ids, user) };
}
