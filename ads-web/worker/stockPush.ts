// PK stock on the website cut the moment a Page365 bill opens (Max's request, Benz 2026-12-10: "ย้ายไปตัดตอนเปิดบิลเลย").
// Before: the PK warehouse balance only dropped when someone saved an order-sheet round, so between rounds the admins
// saw stock that was already sold and could sell more than PK holds.
//
// Now a bill's PK pieces are held ("จอง") from the moment it opens: stock_moves 'out' + stock_orders (loc 'pk',
// order 'fb:<bill no>', ref 'p365:<bill no>'). Edited bill → the hold is replaced; voided / expired / deleted, or
// the PK pieces taken out → the hold is given back. When the order sheet's Facebook round (round 0) that contains the
// bill is saved, the round releases the hold (stock.ts `releaseBillHolds`) and cuts as it always did, along its own
// routes (PK sheet, GoSell, พี่เปีย, a supplier …), so the round stays the final word and nothing is cut twice.
// No AI: Page365's own web-app JSON (p365fill.ts `call`, GET only).
//
// - Which bills: every Page365 bill (admins' own too) created after the switch was set, counted as a sale as in
//   p365Fetch (`countsAsSale`: not voided/expired; a draft only once it holds items and a total).
// - Which pieces: SKUs the PK stock keeps (stock_locs 'pk'), except what the round would send elsewhere — a SKU GoSell
//   keeps while GoSell has it (Facebook orders go to GoSell first), a พี่เปีย bill model (PP-…) while พี่เปีย has it.
// - When: Meta webhook deliveries without an order note (at most every 3 minutes) and the hourly cron.
// - Ships off. 'dry' logs what it would hold without touching stock; 'live' holds for real. Owner switches it on
//   the stock page (PK tab). A new mode counts only bills opened after it.

import { countsAsSale, type DetailOrder, type ListOrder } from './p365Fetch.ts';

export type PushMode = 'off' | 'dry' | 'live';
export interface PushState { mode: PushMode; from: string | null; by?: string; at?: string }
export interface PushItem { sku: string; qty: number }
export interface PushEvent { bill_no: number; action: 'open' | 'edit' | 'cancel'; items: PushItem[]; previous_items?: PushItem[]; created_at: string; stage: string }

const STATE_KEY = 'stock_push';
const LOCK_KEY = 'stock_push_at';
/** Webhook deliveries come every few seconds in the day; one step every 3 minutes is plenty. */
export const MIN_GAP_MS = 3 * 60_000;
/** Bill reads per step on a webhook delivery — kept small: the webhook's other jobs share the free plan's 50 requests. */
export const MAX_DETAILS = 8;
/** Bill reads per step from the hourly cron or the button (a request of its own). */
export const MAX_DETAILS_FORCED = 30;
/** List pages read back per step to reach the newest bill already known (50 bills a page). */
export const MAX_PAGES = 3;
const PAGE_SIZE = 50;
/** Drafts are re-read while they may still be filled (the auto-fill opens them empty first). */
const DRAFT_WATCH_MS = 24 * 3_600_000;
/** Held bills off page 1 are re-read now and then for a late cancel or edit. */
const SENT_WATCH_MS = 3 * 86_400_000;
const SENT_RECHECK_MS = 2 * 3_600_000;
const KEEP_DAYS = 14;

export const holdRef = (billNo: number | string) => `p365:${billNo}`;
export const holdOrder = (billNo: number | string) => `fb:${billNo}`;

// ---- pure parts ----

/** Where the round would take a SKU from, as far as stock goes. */
export interface Places {
  pk: Set<string>;           // SKUs PK stock keeps
  gosell: Set<string>;       // SKUs GoSell keeps
  piaBill: (sku: string) => boolean; // a พี่เปีย bill model (PP-…)
  balance: (loc: 'pk' | 'gosell' | 'pia', sku: string) => number;
  started: { pk: boolean; gosell: boolean; pia: boolean };
}

/** The bill's pieces to hold at PK, one per SKU (lines of the same SKU added up), sorted. */
export function pkItems(d: Pick<DetailOrder, 'items'> | null, places: Places): PushItem[] {
  const by = new Map<string, number>();
  for (const it of d?.items ?? []) {
    const sku = (it.variant?.code ?? '').trim().toUpperCase();
    if (sku && it.quantity > 0) by.set(sku, (by.get(sku) ?? 0) + it.quantity);
  }
  if (!places.started.pk) return [];
  const out: PushItem[] = [];
  for (const [sku, qty] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
    if (!places.pk.has(sku)) continue;
    // Same order as the order page's Facebook placement: GoSell first, then พี่เปีย's bill models, else PK.
    if (places.started.gosell && places.gosell.has(sku) && places.balance('gosell', sku) >= qty) continue;
    if (places.started.pia && places.piaBill(sku) && places.balance('pia', sku) >= qty) continue;
    out.push({ sku, qty });
  }
  return out;
}

const key = (items: PushItem[]) => items.map((i) => `${i.sku}x${i.qty}`).join(',');

/** What to do with a bill's hold, given what is held now (null/[] = nothing). `now` = the pieces it should hold. */
export function decide(prev: PushItem[] | null, alive: boolean, now: PushItem[]): { action: PushEvent['action']; items: PushItem[]; previous_items?: PushItem[] } | null {
  const want = alive ? now : [];
  if (!prev || !prev.length) return want.length ? { action: 'open', items: want } : null;
  if (!want.length) return { action: 'cancel', items: prev };
  if (key(want) !== key(prev)) return { action: 'edit', items: want, previous_items: prev };
  return null;
}

export interface Row { bill_no: number; bill_id: number; created_at: string; stage: string; sent_items: string | null; checked_at: string | null; retry: number; done: number }

/**
 * Read one more list page? Yes while the page is full, its oldest bill is after the switch, and it has not yet reached
 * the newest bill already noted — otherwise bills that came in faster than they were read slip off page 1 for good
 * (13 Dec morning: 50 of 324 bills never seen, bills every 20–30 s from 06:47).
 */
export function needOlderPage(page: ListOrder[], newestKnown: number, from: string): boolean {
  if (page.length < PAGE_SIZE) return false;
  const oldest = page.reduce((a, b) => (b.no < a.no ? b : a));
  return after(oldest.created_at, from) && oldest.no > newestKnown + 1;
}

/** Which bills to read this step, most urgent first: noted but never read (oldest first), stage changed, retries, drafts, old held ones. */
export function pickBills(list: ListOrder[], rows: Map<number, Row>, from: string, now: Date, max = MAX_DETAILS): { id: number; no: number }[] {
  const out: { id: number; no: number }[] = [];
  const seen = new Set<number>();
  const add = (id: number, no: number) => { if (out.length < max && !seen.has(no)) { seen.add(no); out.push({ id, no }); } };
  const live = (r: Row | undefined) => !r || !r.done;
  // Page365 writes times with +07:00 and `from` is UTC: compare instants, not strings (10 Dec: 14:30 bills passed a 16:52 switch).
  const fresh = list.filter((o) => after(o.created_at, from));
  for (const o of fresh) if (!rows.has(o.no)) add(o.id, o.no);
  for (const r of [...rows.values()].filter((r) => !r.checked_at && !r.done).sort((a, b) => a.bill_no - b.bill_no)) add(r.bill_id, r.bill_no);
  for (const o of fresh) { const r = rows.get(o.no); if (r && live(r) && r.stage !== o.stage) add(o.id, o.no); }
  const all = [...rows.values()].filter((r) => live(r));
  const byCheck = (a: Row, b: Row) => (a.checked_at ?? '').localeCompare(b.checked_at ?? '');
  for (const r of all.filter((r) => r.retry > 0).sort(byCheck)) add(r.bill_id, r.bill_no);
  const t = now.getTime();
  for (const r of all.filter((r) => r.stage === 'draft' && t - Date.parse(r.created_at) < DRAFT_WATCH_MS).sort(byCheck)) add(r.bill_id, r.bill_no);
  for (const r of all.filter((r) => r.sent_items && r.sent_items !== '[]' && t - Date.parse(r.created_at) < SENT_WATCH_MS && (!r.checked_at || t - Date.parse(r.checked_at) > SENT_RECHECK_MS)).sort(byCheck)) add(r.bill_id, r.bill_no);
  return out;
}

/** `iso` is at or after `from` (any time zone in either). */
export const after = (iso: string, from: string) => Date.parse(iso) >= Date.parse(from);

/** "YYYY-MM-DD" (Bangkok) of an ISO time. */
const bkkDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);

// ---- storage ----

export async function loadPushState(db: D1Database): Promise<PushState> {
  const r = await db.prepare('SELECT value FROM meta_capi WHERE key = ?').bind(STATE_KEY).first<{ value: string }>().catch(() => null);
  try { const s = r?.value ? JSON.parse(r.value) : null; if (s && ['off', 'dry', 'live'].includes(s.mode)) return s; } catch { /* default */ }
  return { mode: 'off', from: null };
}

/** A new mode starts from now: bills opened before it are left to the order-sheet rounds, as before. */
export async function savePushState(db: D1Database, mode: PushMode, by: string, now = new Date()): Promise<PushState> {
  const prev = await loadPushState(db);
  const s: PushState = { mode, from: mode === prev.mode ? prev.from : mode === 'off' ? null : now.toISOString(), by, at: now.toISOString() };
  await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(STATE_KEY, JSON.stringify(s)).run();
  // dry and live keep separate books; switching clears the one being started so it begins clean (holds stay: a live
  // hold is only given back by its bill or its round).
  if (mode !== prev.mode && mode !== 'off') await db.prepare('DELETE FROM stock_push WHERE mode = ?').bind(mode).run();
  return s;
}

export interface LogRow { id: number; at: string; mode: string; bill_no: number; action: string; payload: string; ok: number; response: string | null }
export async function loadLog(db: D1Database, limit = 50): Promise<LogRow[]> {
  const { results } = await db.prepare('SELECT * FROM stock_push_log ORDER BY id DESC LIMIT ?').bind(limit).all<LogRow>();
  return results;
}

/** What the order sheets and stock page need to decide where a Facebook order ships from (see `Places`). */
export async function loadPlaces(db: D1Database, piaBill: (sku: string) => boolean): Promise<Places> {
  const [locs, bal, start, links] = await db.batch([
    db.prepare("SELECT loc, upper(sku) AS sku FROM stock_locs WHERE loc IN ('pk', 'gosell', 'pia')"),
    db.prepare("SELECT loc, upper(sku) AS sku, SUM(qty) AS qty FROM stock_moves WHERE loc IN ('pk', 'gosell', 'pia') GROUP BY loc, upper(sku)"),
    db.prepare("SELECT DISTINCT loc FROM stock_moves WHERE kind = 'open' AND loc IN ('pk', 'gosell', 'pia')"),
    db.prepare("SELECT upper(sku) AS sku, upper(stock_sku) AS stock_sku FROM stock_links WHERE loc = 'pia'"),
  ]);
  const set = (loc: string) => new Set((locs.results as { loc: string; sku: string }[]).filter((r) => r.loc === loc).map((r) => r.sku));
  const b = new Map((bal.results as { loc: string; sku: string; qty: number }[]).map((r) => [`${r.loc}|${r.sku}`, Number(r.qty) || 0]));
  const link = new Map((links.results as { sku: string; stock_sku: string }[]).map((r) => [r.sku, r.stock_sku]));
  const started = new Set((start.results as { loc: string }[]).map((r) => r.loc));
  return {
    pk: set('pk'), gosell: set('gosell'), piaBill,
    balance: (loc, sku) => b.get(`${loc}|${loc === 'pia' ? link.get(sku) ?? sku : sku}`) ?? 0,
    started: { pk: started.has('pk'), gosell: started.has('gosell'), pia: started.has('pia') },
  };
}

/** Replaces a bill's PK hold with `items` (empty = give it all back). */
async function writeHold(db: D1Database, billNo: number, items: PushItem[], date: string, at: string): Promise<void> {
  const ref = holdRef(billNo);
  const rows = items.map((i) => ({ sku: i.sku, qty: i.qty }));
  await db.batch([
    db.prepare("DELETE FROM stock_moves WHERE loc = 'pk' AND ref = ?").bind(ref),
    db.prepare("DELETE FROM stock_orders WHERE loc = 'pk' AND ref = ?").bind(ref),
    db.prepare(
      `INSERT OR IGNORE INTO stock_orders (loc, order_no, sku, ref, qty)
       SELECT 'pk', ?2, value ->> '$.sku', ?3, value ->> '$.qty' FROM json_each(?1)`,
    ).bind(JSON.stringify(rows), holdOrder(billNo), ref),
    db.prepare(
      `INSERT INTO stock_moves (loc, sku, qty, kind, ref, date, note, created_by, created_at)
       SELECT 'pk', value ->> '$.sku', -(value ->> '$.qty'), 'out', ?2, ?3, ?4, 'auto:page365', ?5 FROM json_each(?1)`,
    ).bind(JSON.stringify(rows), ref, date, `จองตามบิล #${billNo}`, at),
  ]);
}

// ---- one step ----

export interface PushDeps {
  get: <T>(path: string) => Promise<T>;
  places: () => Promise<Places>;
}

export interface StepResult { mode: PushMode; read: number; sent: number; failed: number; skipped?: string }

export async function pushStep(db: D1Database, deps: PushDeps, opts: { force?: boolean; now?: Date; maxDetails?: number } = {}): Promise<StepResult> {
  const now = opts.now ?? new Date();
  const state = await loadPushState(db);
  const res: StepResult = { mode: state.mode, read: 0, sent: 0, failed: 0 };
  if (state.mode === 'off' || !state.from) return { ...res, skipped: 'ปิดอยู่' };
  if (!opts.force) {
    const last = await db.prepare('SELECT value FROM meta_capi WHERE key = ?').bind(LOCK_KEY).first<{ value: string }>().catch(() => null);
    if (last && now.getTime() - Date.parse(last.value) < MIN_GAP_MS) return { ...res, skipped: 'เพิ่งรันไป' };
  }
  await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(LOCK_KEY, now.toISOString()).run();

  const mode = state.mode;
  const { results } = await db.prepare('SELECT bill_no, bill_id, created_at, stage, sent_items, checked_at, retry, done FROM stock_push WHERE mode = ?').bind(mode).all<Row>();
  const rows = new Map(results.map((r) => [r.bill_no, r]));
  const newestKnown = results.reduce((m, r) => Math.max(m, r.bill_no), 0);
  const list: ListOrder[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const got = (await deps.get<{ orders: ListOrder[] }>(`orders.json?page=${page}`))?.orders ?? [];
    list.push(...got);
    if (!needOlderPage(got, newestKnown, state.from!)) break;
  }
  // Every bill seen in the list is noted at once (not read yet: checked_at NULL), so it is read in a later step even
  // after it has slipped off the first pages.
  const noted = list.filter((o) => after(o.created_at, state.from!) && !rows.has(o.no));
  if (noted.length) {
    await db.prepare(
      `INSERT OR IGNORE INTO stock_push (mode, bill_no, bill_id, created_at, stage, sent_items, checked_at, retry)
       SELECT ?1, value ->> '$.no', value ->> '$.id', value ->> '$.created_at', value ->> '$.stage', NULL, NULL, 0 FROM json_each(?2)`,
    ).bind(mode, JSON.stringify(noted.map(({ id, no, created_at, stage }) => ({ id, no, created_at, stage })))).run();
    for (const o of noted) rows.set(o.no, { bill_no: o.no, bill_id: o.id, created_at: o.created_at, stage: o.stage, sent_items: null, checked_at: null, retry: 0, done: 0 });
  }
  const picked = pickBills(list, rows, state.from, now, opts.maxDetails ?? (opts.force ? MAX_DETAILS_FORCED : MAX_DETAILS));
  if (!picked.length) return res;
  const places = await deps.places();
  const at = now.toISOString();
  for (const b of picked) {
    const d = await deps.get<DetailOrder | null>(`orders/${b.id}.json`).catch((err) => (/404/.test(String(err?.message)) ? null : Promise.reject(err)));
    res.read++;
    const row = rows.get(b.no);
    if (d && !after(d.created_at, state.from)) { // older than the switch: left to the rounds, never read again
      await db.prepare('UPDATE stock_push SET checked_at = ?, done = 1 WHERE mode = ? AND bill_no = ?').bind(at, mode, b.no).run();
      continue;
    }
    const prev: PushItem[] | null = row?.sent_items ? JSON.parse(row.sent_items) : null;
    const act = decide(prev, !!d && countsAsSale(d), pkItems(d, places));
    const stage = d?.stage ?? 'deleted';
    const created = d?.created_at ?? row?.created_at ?? list.find((o) => o.no === b.no)?.created_at ?? at;
    let held = prev;
    let retry = 0;
    if (act) {
      const ev: PushEvent = { bill_no: b.no, action: act.action, items: act.items, ...(act.previous_items ? { previous_items: act.previous_items } : {}), created_at: created, stage };
      let ok = 1, answer = mode === 'dry' ? 'ทดลอง — ไม่ได้ตัดจริง' : 'ตัดสต็อก PK แล้ว';
      if (mode === 'live') {
        try { await writeHold(db, b.no, act.action === 'cancel' ? [] : act.items, bkkDay(created), at); } catch (err: any) { ok = 0; answer = String(err?.message ?? err).slice(0, 300); }
      }
      await db.prepare('INSERT INTO stock_push_log (at, mode, bill_no, action, payload, ok, response) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(at, mode, b.no, ev.action, JSON.stringify(ev), ok, answer).run();
      if (ok) { res.sent++; held = act.action === 'cancel' ? [] : act.items; } else { res.failed++; retry = (row?.retry ?? 0) + 1; }
    }
    await db.prepare(`INSERT INTO stock_push (mode, bill_no, bill_id, created_at, stage, sent_items, checked_at, retry) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (mode, bill_no) DO UPDATE SET bill_id = excluded.bill_id, created_at = excluded.created_at, stage = excluded.stage,
          sent_items = excluded.sent_items, checked_at = excluded.checked_at, retry = excluded.retry`)
      .bind(mode, b.no, b.id, created, stage, held ? JSON.stringify(held) : null, at, retry).run();
  }
  const cut = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
  await db.prepare('DELETE FROM stock_push WHERE created_at < ?').bind(cut).run();
  await db.prepare('DELETE FROM stock_push_log WHERE at < ?').bind(cut).run();
  return res;
}
