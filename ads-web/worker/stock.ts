// Stock we hold ourselves (Benz 2026-10-15): พี่เปีย's branch at BB ('pia') and the GoSell fulfillment warehouse
// ('gosell'), for the products in stock_items (5 models × sizes 28–36). Balance = Σ stock_moves.qty.
//   pia:    cut by the order sheets — rows in the "พี่เปีย" group of a saved round (put there by the page when stock
//           is there, or moved by hand), each order + SKU once (stock_orders), less pieces ticked "ของไม่มี".
//           Only rounds after the day of the starting balance count (the sheet covered the days before).
//   gosell: cut by a button after a GoSell file (the page sends order + SKU + qty; each order + SKU once).
//   shops:  AR / BB / BBW / BLD / BT / GG / CM / CN (idea #25): one place per catalog tab, any SKU of the tab, no starting
//           balance (typed received / counted); rows of the tab on a saved round cut it, only for SKUs that already
//           have stock entered, and not rows moved to พี่เปีย / GoSell / เก็บตกแทน.
//   pk:     our PK warehouse (2026-10-19): every size of our own codes, cut by the order sheets' "PK" sheet the same way.
// Which place keeps which SKU: stock_locs. A sold SKU cut from another SKU's stock: stock_links (601/1–3 → 501/1–3 at
// พี่เปีย). The order sheets' Facebook orders and typed lines (purchase_uploads.extra) are cut too.
// Received stock and count corrections are typed on /catalog/stock.

import { cleanSku, cleanText } from '../web/src/catalog.ts';
import { BadRequest } from './validate.ts';
import { isShopLoc, SHOP_LOCS, shopTab } from '../web/src/stockLocs.ts';

export const LOCS = ['pia', 'gosell', 'pk', ...SHOP_LOCS] as const;
export type Loc = (typeof LOCS)[number];
/** The order-sheet group that is the พี่เปีย branch (same as the page's STOCK_GROUP). */
export const STOCK_GROUP = 'พี่เปีย';
/** The order-sheet group of our PK warehouse (the catalog tab's name). */
export const PK_GROUP = 'PK';
/** Places cut by an order-sheet group. */
const SHEET_STOCK: { loc: Loc; group: string }[] = [{ loc: 'pia', group: STOCK_GROUP }, { loc: 'pk', group: PK_GROUP }];

export interface StockItem { sku: string; code: string; size: string; sort: number; locs: Loc[] }
export interface StockMove { id: number; loc: Loc; sku: string; qty: number; kind: 'open' | 'in' | 'out' | 'adjust'; ref: string; date: string; note: string; created_by: string; created_at: string }
export interface StockData {
  items: StockItem[];
  balances: { loc: Loc; sku: string; qty: number }[];
  /** The day of each location's starting balance; the order sheets cut from the day after */
  start: Partial<Record<Loc, string>>;
  /** Changes of the last 45 days, newest first */
  moves: StockMove[];
  /** Order + SKU already cut in the last 14 days (the order page keeps them in the พี่เปีย group). `qty` is how many that round cut. */
  cut: { loc: Loc; order_no: string; sku: string; ref: string; qty: number }[];
  /** Sold SKU → the SKU whose stock it is cut from, per place */
  links: { loc: Loc; sku: string; stock_sku: string }[];
  /** The shops' SKUs that have stock entries, with what the catalog says about them */
  shops: { loc: Loc; sku: string; code: string; name: string; color: string; size: string }[];
}

const today = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const minus = (iso: string, d: number) => new Date(Date.parse(iso) - d * 86400_000).toISOString().slice(0, 10);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function stockData(db: D1Database): Promise<StockData> {
  const [items, balances, start, moves, cut, links, shops] = await db.batch([
    db.prepare('SELECT i.sku, i.code, i.size, i.sort, GROUP_CONCAT(m.loc) AS locs FROM stock_items i JOIN stock_locs m ON m.sku = i.sku GROUP BY i.sku ORDER BY i.sort'),
    db.prepare('SELECT loc, sku, SUM(qty) AS qty FROM stock_moves GROUP BY loc, sku'),
    db.prepare("SELECT loc, MAX(date) AS date FROM stock_moves WHERE kind = 'open' GROUP BY loc"),
    db.prepare('SELECT * FROM stock_moves WHERE date >= ?1 ORDER BY date DESC, id DESC LIMIT 3000').bind(minus(today(), 45)),
    db.prepare(
      `SELECT s.loc, s.order_no, s.sku, s.ref, s.qty FROM stock_orders s
       WHERE s.ref >= ?1 OR s.ref LIKE 'gosell:%'`,
    ).bind(minus(today(), 14)),
    db.prepare('SELECT loc, sku, stock_sku FROM stock_links'),
    db.prepare(
      `SELECT m.loc, m.sku, c.code, c.name, c.color, c.size FROM (SELECT DISTINCT loc, sku FROM stock_moves WHERE loc IN (SELECT value FROM json_each(?1))) m
       LEFT JOIN catalog c ON c.tab = upper(m.loc) AND c.sku = m.sku ORDER BY m.loc, c.pos`,
    ).bind(JSON.stringify(SHOP_LOCS)),
  ]);
  return {
    items: (items.results as (Omit<StockItem, 'locs'> & { locs: string })[]).map((i) => ({ ...i, locs: i.locs.split(',') as Loc[] })),
    links: links.results as StockData['links'],
    shops: shops.results as StockData['shops'],
    balances: (balances.results as StockData['balances']).map((b) => ({ ...b, qty: Number(b.qty) || 0 })),
    start: Object.fromEntries((start.results as { loc: Loc; date: string }[]).map((r) => [r.loc, r.date])),
    moves: moves.results as StockMove[],
    cut: (cut.results as StockData['cut']).map((c) => ({ ...c, qty: Number(c.qty) || 0 })),
  };
}

/** Received stock ('in', +), a count correction ('adjust', ±) or a starting balance ('open', owners/admins only). */
export function validateMoves(input: any): { loc: Loc; kind: 'in' | 'adjust' | 'open'; date: string; note: string; items: { sku: string; qty: number }[] } {
  const loc = input?.loc;
  if (!LOCS.includes(loc)) throw new BadRequest('ไม่รู้ว่าเป็นสต็อกที่ไหน');
  const kind = input?.kind;
  if (kind !== 'in' && kind !== 'adjust' && kind !== 'open') throw new BadRequest('ไม่รู้ว่าเป็นของเข้าหรือปรับยอด');
  const date = typeof input?.date === 'string' && DAY.test(input.date) ? input.date : today();
  const raw: any[] = Array.isArray(input?.items) ? input.items : [];
  const items = raw.map((x) => ({ sku: cleanSku(x?.sku), qty: Math.round(Number(x?.qty)) }))
    .filter((x) => x.sku && Number.isFinite(x.qty) && x.qty !== 0);
  if (!items.length) throw new BadRequest('ใส่จำนวนอย่างน้อย 1 ช่อง');
  if (items.length > 200 || items.some((x) => Math.abs(x.qty) > 100_000)) throw new BadRequest('จำนวนไม่ถูกต้อง');
  if (kind === 'in' && items.some((x) => x.qty < 0)) throw new BadRequest('ของเข้าต้องเป็นจำนวนบวก · ถ้านับแล้วขาดให้ใช้ "ปรับยอด"');
  return { loc, kind, date, note: cleanText(input?.note, 200), items };
}

export async function saveMoves(db: D1Database, m: ReturnType<typeof validateMoves>, user: string, ref = ''): Promise<number> {
  const known = new Set(((await (isShopLoc(m.loc)
    ? db.prepare('SELECT sku FROM catalog WHERE tab = ?1 AND sku IN (SELECT value FROM json_each(?2))').bind(shopTab(m.loc), JSON.stringify(m.items.map((x) => x.sku)))
    : db.prepare('SELECT sku FROM stock_locs WHERE loc = ?1').bind(m.loc)).all<{ sku: string }>()).results).map((r) => r.sku));
  const bad = m.items.filter((x) => !known.has(x.sku));
  if (bad.length) throw new BadRequest(`ไม่ใช่สินค้าในสต็อก: ${bad.map((x) => x.sku).join(', ')}`);
  const now = new Date().toISOString();
  const rows = m.items.map((x) => ({ loc: m.loc, sku: x.sku, qty: x.qty, kind: m.kind, ref, date: m.date, note: m.note, created_by: user, created_at: now }));
  await insertMoves(db, rows);
  if (m.kind === 'in' && m.loc === 'pia') await cutPkForPia(db, rows);
  return rows.length;
}

/** Stock received at พี่เปีย (BB) comes out of PK's: same SKU, same pieces, only once PK has a starting balance. The out row's ref points back to the received one. */
async function cutPkForPia(db: D1Database, received: Omit<StockMove, 'id'>[]): Promise<void> {
  const pk = await db.prepare(
    `SELECT m.sku FROM stock_locs m WHERE m.loc = 'pk' AND m.sku IN (SELECT value ->> '$.sku' FROM json_each(?1))
       AND EXISTS (SELECT 1 FROM stock_moves o WHERE o.loc = 'pk' AND o.kind = 'open')`,
  ).bind(JSON.stringify(received)).all<{ sku: string }>();
  const has = new Set(pk.results.map((r) => r.sku));
  await insertMoves(db, received.filter((r) => has.has(r.sku)).map((r) => ({
    ...r, loc: 'pk' as const, qty: -r.qty, kind: 'out' as const, ref: pkCutRef(r), note: `รับของเข้าพี่เปีย${r.note ? ` · ${r.note}` : ''}`,
  })));
}

const pkCutRef = (r: Pick<StockMove, 'sku' | 'created_at' | 'created_by'>) => `pia-in:${r.created_at}:${r.created_by}`;

/** Removes a typed change (received / correction / starting balance); cuts by orders are undone from their round. */
export async function deleteMove(db: D1Database, id: number): Promise<boolean> {
  const row = await db.prepare("SELECT loc, sku, kind, created_at, created_by FROM stock_moves WHERE id = ?1").bind(id).first<StockMove>();
  const r = await db.prepare("DELETE FROM stock_moves WHERE id = ?1 AND kind IN ('in', 'adjust', 'open')").bind(id).run();
  if ((r.meta.changes ?? 0) > 0 && row?.kind === 'in' && row.loc === 'pia') {
    await db.prepare("DELETE FROM stock_moves WHERE loc = 'pk' AND kind = 'out' AND sku = ?1 AND ref = ?2").bind(row.sku, pkCutRef(row)).run();
  }
  return (r.meta.changes ?? 0) > 0;
}

async function insertMoves(db: D1Database, rows: Omit<StockMove, 'id'>[]): Promise<void> {
  if (!rows.length) return;
  await db.prepare(
    `INSERT INTO stock_moves (loc, sku, qty, kind, ref, date, note, created_by, created_at)
     SELECT value ->> '$.loc', value ->> '$.sku', value ->> '$.qty', value ->> '$.kind', value ->> '$.ref', value ->> '$.date',
            value ->> '$.note', value ->> '$.created_by', value ->> '$.created_at'
     FROM json_each(?1)`,
  ).bind(JSON.stringify(rows)).run();
}

/**
 * Re-cuts the stock an order-sheet round takes, for each place cut by a group (พี่เปีย ← "พี่เปีย", PK ← "PK"), from what
 * is in that group now (called after the round is saved, ticked or deleted). Bigseller orders come from purchase_items,
 * Facebook orders and typed lines from the round's `extra`. Orders + SKUs already cut by another round are left alone;
 * this round's cut is replaced. Pieces ticked "ของไม่มี" are not cut.
 */
export async function syncRoundStock(db: D1Database, uploadId: string, user: string): Promise<void> {
  await releaseBillHolds(db, uploadId);
  for (const { loc, group } of SHEET_STOCK) await syncPlace(db, uploadId, user, loc, group);
  for (const loc of SHOP_LOCS) await syncPlace(db, uploadId, user, loc, shopTab(loc));
}

/**
 * PK pieces held since a Page365 bill opened (stockPush.ts, ref 'p365:<bill>') are given back when the round holding
 * that bill's Facebook order is saved: from then on the round cuts it along its own routes, as before.
 */
export async function releaseBillHolds(db: D1Database, uploadId: string): Promise<void> {
  const BILLS = `SELECT DISTINCT replace(trim(j.value ->> '$.order'), '#', '') AS no FROM purchase_uploads u, json_each(u.extra) j
    WHERE u.id = ?1 AND COALESCE(j.value ->> '$.source', '') <> 'manual' AND COALESCE(j.value ->> '$.order', '') <> ''`;
  await db.batch([
    db.prepare(`DELETE FROM stock_moves WHERE loc = 'pk' AND ref IN (SELECT 'p365:' || no FROM (${BILLS}))`).bind(uploadId),
    db.prepare(`DELETE FROM stock_orders WHERE loc = 'pk' AND ref IN (SELECT 'p365:' || no FROM (${BILLS}))`).bind(uploadId),
    db.prepare(`UPDATE stock_push SET done = 1 WHERE CAST(bill_no AS TEXT) IN (${BILLS})`).bind(uploadId),
  ]);
}

/** Groups of our own stock / the missing sheet: rows there are not cut from a shop's stock. */
const NOT_SHOP_GROUPS = [STOCK_GROUP, 'GoSell', 'เก็บตกแทน'];

/** `group` is an order-sheet group name, or for a shop place the catalog tab its rows come from. */
async function syncPlace(db: D1Database, uploadId: string, user: string, loc: Loc, group: string): Promise<void> {
  const shop = isShopLoc(loc);
  const [up, start] = await db.batch([
    db.prepare('SELECT date FROM purchase_uploads WHERE id = ?1').bind(uploadId),
    db.prepare("SELECT MAX(date) AS date FROM stock_moves WHERE loc = ?1 AND kind = 'open'").bind(loc),
  ]);
  const date = (up.results[0] as { date: string } | undefined)?.date;
  const from = (start.results[0] as { date: string | null } | undefined)?.date;
  const clear = [
    db.prepare('DELETE FROM stock_orders WHERE loc = ?2 AND ref = ?1').bind(uploadId, loc),
    db.prepare("DELETE FROM stock_moves WHERE loc = ?2 AND kind = 'out' AND ref = ?1").bind(uploadId, loc),
  ];
  // Deleted round, no starting balance yet, or a day the starting balance already covered: nothing to cut.
  if (!date || !DAY.test(date) || (!shop && (!from || date <= from))) { await db.batch(clear); return; }
  // A shop has no starting balance: its rows are cut only for SKUs that had stock entered on or before the round's day.
  const inGroup = shop
    ? `upper(l.tab) = ?2 AND l.kind <> 'review' AND l.grp NOT IN (${NOT_SHOP_GROUPS.map((g) => `'${g}'`).join(', ')})`
    : 'l.grp = ?2';
  const kept = (sku: string) => shop
    ? `EXISTS (SELECT 1 FROM stock_moves s WHERE s.loc = ?3 AND s.sku = ${sku} AND s.kind <> 'out' AND s.date <= '${date}')`
    : `EXISTS (SELECT 1 FROM stock_locs m WHERE m.loc = ?3 AND m.sku = ${sku})`;
  // An extra item's SKU as the page reads it: through a forced match, or a match of a SKU the catalog doesn't know.
  // `raw` must be qualified (p.sku): a bare "sku" inside these subqueries is catalog_aliases.sku / catalog.sku, which
  // silently skipped every matched SKU (idea #7, 2026-10-21: 501-BB-MD-31 → 5011-PK-MD-31 never cut at พี่เปีย).
  const RESOLVE = (raw: string) => `upper(COALESCE((SELECT a.sku FROM catalog_aliases a WHERE a.alias = upper(${raw})
      AND (a.force = 1 OR NOT EXISTS (SELECT 1 FROM catalog c WHERE upper(c.sku) = upper(${raw})))), ${raw}))`;
  const [, , , cut, missing] = await db.batch([
    ...clear,
    db.prepare(
      `WITH items AS (
         SELECT p.order_no AS key, p.order_no AS match, ${RESOLVE('p.sku')} AS sku, p.qty FROM purchase_items p WHERE p.upload_id = ?1
         UNION ALL
         SELECT CASE WHEN j.value ->> '$.source' = 'manual' OR COALESCE(j.value ->> '$.order', '') = '' THEN 'เพิ่มเอง#' || ?1 || '#' || j.key
                     ELSE 'fb:' || (j.value ->> '$.order') END,
                CASE WHEN j.value ->> '$.source' = 'manual' THEN NULL ELSE j.value ->> '$.order' END,
                ${RESOLVE("(j.value ->> '$.sku')")}, j.value ->> '$.qty'
         FROM purchase_uploads u, json_each(u.extra) j WHERE u.id = ?1
       )
       INSERT OR IGNORE INTO stock_orders (loc, order_no, sku, ref, qty)
       SELECT ?3, it.key, COALESCE(k.stock_sku, l.sku), ?1, SUM(it.qty)
       FROM items it
       JOIN purchase_lines l ON l.upload_id = ?1 AND upper(l.sku) = it.sku AND ${inGroup}
       LEFT JOIN stock_links k ON k.loc = ?3 AND k.sku = l.sku
       WHERE ${kept('COALESCE(k.stock_sku, l.sku)')} AND (it.match IS NULL OR EXISTS (SELECT 1 FROM json_each(l.orders) o WHERE o.value = it.match))
       GROUP BY it.key, COALESCE(k.stock_sku, l.sku)`,
    ).bind(uploadId, group, loc),
    db.prepare('SELECT sku, SUM(qty) AS qty FROM stock_orders WHERE loc = ?2 AND ref = ?1 GROUP BY sku').bind(uploadId, loc),
    db.prepare(
      `SELECT COALESCE(k.stock_sku, l.sku) AS sku, SUM(l.missing) AS missing FROM purchase_lines l
       LEFT JOIN stock_links k ON k.loc = ?3 AND k.sku = l.sku
       WHERE l.upload_id = ?1 AND ${inGroup} AND ${kept('COALESCE(k.stock_sku, l.sku)')} GROUP BY COALESCE(k.stock_sku, l.sku)`,
    ).bind(uploadId, group, loc),
  ]);
  const miss = new Map((missing.results as { sku: string; missing: number }[]).map((r) => [r.sku, Number(r.missing) || 0]));
  const now = new Date().toISOString();
  const rows = (cut.results as { sku: string; qty: number }[])
    .map((c) => ({ sku: c.sku, qty: Math.max(0, Number(c.qty) - Math.min(Number(c.qty), miss.get(c.sku) ?? 0)) }))
    .filter((x) => x.qty > 0)
    .map((x) => ({ loc, sku: x.sku, qty: -x.qty, kind: 'out' as const, ref: uploadId, date, note: '', created_by: user, created_at: now }));
  await insertMoves(db, rows);
}

/** GoSell: cut the orders of a file sent to GoSell. `dry` only says what would be cut. */
export async function gosellCut(db: D1Database, input: any, user: string): Promise<{ cut: { sku: string; qty: number }[]; orders: number; already: number; other: number }> {
  const file = cleanText(input?.file, 120) || 'ไฟล์ GoSell';
  const raw: any[] = Array.isArray(input?.lines) ? input.lines.slice(0, 5000) : [];
  const known = new Set(((await db.prepare("SELECT sku FROM stock_locs WHERE loc = 'gosell'").all<{ sku: string }>()).results).map((r) => r.sku));
  const lines = raw.map((x) => ({ order_no: cleanText(x?.order_no, 40), sku: cleanSku(x?.sku), qty: Math.round(Number(x?.qty)) }))
    .filter((x) => x.order_no && x.sku && x.qty > 0 && x.qty < 1000);
  const ours = lines.filter((x) => known.has(x.sku));
  const done = ours.length ? new Set(((await db.prepare(
    "SELECT order_no || '|' || sku AS k FROM stock_orders WHERE loc = 'gosell' AND order_no IN (SELECT value FROM json_each(?1))",
  ).bind(JSON.stringify([...new Set(ours.map((x) => x.order_no))])).all<{ k: string }>()).results).map((r) => r.k)) : new Set<string>();
  const todo = new Map<string, { order_no: string; sku: string; qty: number }>();
  for (const x of ours) {
    const k = `${x.order_no}|${x.sku}`;
    if (done.has(k)) continue;
    const t = todo.get(k) ?? { ...x, qty: 0 };
    t.qty += x.qty;
    todo.set(k, t);
  }
  const bySku = new Map<string, number>();
  for (const t of todo.values()) bySku.set(t.sku, (bySku.get(t.sku) ?? 0) + t.qty);
  const result = {
    cut: [...bySku].map(([sku, qty]) => ({ sku, qty })),
    orders: new Set([...todo.values()].map((t) => t.order_no)).size,
    already: new Set(ours.filter((x) => done.has(`${x.order_no}|${x.sku}`)).map((x) => x.order_no)).size,
    other: lines.length - ours.length,
  };
  if (input?.dry || !todo.size) return result;
  const ref = `gosell:${today()}:${Date.now()}`;
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO stock_orders (loc, order_no, sku, ref, qty)
       SELECT 'gosell', value ->> '$.order_no', value ->> '$.sku', ?2, value ->> '$.qty' FROM json_each(?1)`,
    ).bind(JSON.stringify([...todo.values()]), ref),
    db.prepare(
      `INSERT INTO stock_moves (loc, sku, qty, kind, ref, date, note, created_by, created_at)
       SELECT 'gosell', value ->> '$.sku', -(value ->> '$.qty'), 'out', ?2, ?3, ?4, ?5, ?6 FROM json_each(?1)`,
    ).bind(JSON.stringify(result.cut), ref, today(), `${file} · ${result.orders} ออเดอร์`, user, now),
  ]);
  return result;
}

/** Sizes at or under `low` pieces, for the morning report. */
export async function lowStock(db: D1Database, low = 5): Promise<{ loc: Loc; code: string; size: string; qty: number }[]> {
  const { results } = await db.prepare(
    `SELECT m.loc, i.code, i.size, SUM(m.qty) AS qty FROM stock_moves m JOIN stock_items i ON i.sku = m.sku
     WHERE m.loc IN ('pia', 'gosell', 'pk')
     GROUP BY m.loc, m.sku HAVING SUM(m.qty) <= ?1 ORDER BY m.loc, i.sort`,
  ).bind(low).all<{ loc: Loc; code: string; size: string; qty: number }>();
  return results;
}

/** Does พี่เปีย's stock hold `qty` of this SKU now? (the SKU may be cut from another one: `stock_links`; no stock entered = no.) */
export async function piaHas(db: D1Database, sku: string, qty: number): Promise<boolean> {
  const r = await db.prepare(
    `SELECT COALESCE(SUM(qty), 0) AS qty FROM stock_moves
     WHERE loc = 'pia' AND upper(sku) = upper(COALESCE((SELECT stock_sku FROM stock_links WHERE loc = 'pia' AND upper(sku) = upper(?1)), ?1))`,
  ).bind(sku).first<{ qty: number }>();
  return (Number(r?.qty) || 0) >= Math.max(1, qty);
}

/** Picks one SKU per size for a product code from the PK tab (first colour in sheet order). */
export function pickStockSkus(rows: { sku: string; size: string }[]): { sku: string; size: string }[] {
  const bySize = new Map<string, { sku: string; size: string }>();
  for (const r of rows) if (r.size && !bySize.has(r.size)) bySize.set(r.size, r);
  return [...bySize.values()];
}

/** Idea #45: puts a product code on a place's list (all its sizes, SKUs of the catalog's PK tab). Returns the sizes. */
export async function addStockCode(db: D1Database, loc: unknown, rawCode: unknown): Promise<string[]> {
  if (loc !== 'pia' && loc !== 'gosell' && loc !== 'pk') throw new BadRequest('เพิ่มรหัสได้เฉพาะ พี่เปีย / GoSell / PK');
  const code = cleanText(rawCode, 40);
  if (!code) throw new BadRequest('ใส่รหัสสินค้า');
  const have = await db.prepare('SELECT 1 FROM stock_items i JOIN stock_locs m ON m.sku = i.sku WHERE m.loc = ?2 AND lower(i.code) = lower(?1) LIMIT 1').bind(code, loc).first();
  if (have) throw new BadRequest(`รหัส ${code} อยู่ในสต็อกนี้แล้ว`);
  const found = await db.prepare("SELECT sku, size, code FROM catalog WHERE tab = 'PK' AND lower(code) = lower(?1) ORDER BY pos").bind(code).all<{ sku: string; size: string; code: string }>();
  const picked = pickStockSkus(found.results);
  if (!picked.length) throw new BadRequest(`ไม่พบรหัส ${code} ในแคตตาล็อก (แท็บ PK) · ตรวจตัวสะกด หรือซิงก์แคตตาล็อกก่อน`);
  const realCode = found.results[0].code;
  // a code that is already a stock item (kept at another place) keeps its SKUs; only the place link is added
  const known = await db.prepare('SELECT sku, size FROM stock_items WHERE lower(code) = lower(?1)').bind(realCode).all<{ sku: string; size: string }>();
  const skus = known.results.length ? known.results : picked;
  const max = (await db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM stock_items').first<{ m: number }>())?.m ?? 0;
  const rows = skus.map((p, i) => ({ sku: p.sku, code: realCode, size: p.size, sort: max + 1 + i }));
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO stock_items (sku, code, size, sort) SELECT value ->> '$.sku', value ->> '$.code', value ->> '$.size', value ->> '$.sort' FROM json_each(?1)`).bind(JSON.stringify(rows)),
    db.prepare(`INSERT OR IGNORE INTO stock_locs (loc, sku) SELECT ?2, value ->> '$.sku' FROM json_each(?1)`).bind(JSON.stringify(rows), loc),
  ]);
  return skus.map((p) => p.size);
}

/** Idea #45: takes a product code off a place's list. Past moves stay; adding the code again brings the balance back. */
export async function removeStockCode(db: D1Database, loc: unknown, rawCode: unknown): Promise<number> {
  if (loc !== 'pia' && loc !== 'gosell' && loc !== 'pk') throw new BadRequest('ลบรหัสได้เฉพาะ พี่เปีย / GoSell / PK');
  const code = cleanText(rawCode, 40);
  const [r] = await db.batch([
    db.prepare('DELETE FROM stock_locs WHERE loc = ?2 AND sku IN (SELECT sku FROM stock_items WHERE code = ?1)').bind(code, loc),
    db.prepare('DELETE FROM stock_items WHERE code = ?1 AND sku NOT IN (SELECT sku FROM stock_locs)').bind(code),
  ]);
  return r.meta.changes ?? 0;
}
