// PK stock sheet cut the moment a Page365 bill opens (Max's proposal, Benz 2026-12-10 "แก้ตามแมคทั้งหมดเลย").
// Max's Apps Script web app (bound to the "สต็อกคลัง PK" Google Sheet) takes one POST per bill event:
//   { bill_no, action: 'open' | 'cancel' | 'edit', items: [{ sku, size, qty }] }
// and cuts / gives back the pieces of the matching code + size. This file watches Page365 and sends those events.
// No AI: Page365's own web-app JSON (p365fill.ts `call`, GET only) and one fetch per event.
//
// - Which bills: every bill Page365 has (admins' own too), created after the switch went to dry/live, that counts as a
//   sale (p365Fetch.countsAsSale: not voided/expired; a draft only once it holds items and a total).
// - Which items: only PK-warehouse SKUs ("-PK-" in Page365's variant code, e.g. 20031-PK-NV-30); bills with none are
//   never sent. sku = the full code, size = its last part ("30"), code = the sku without the size ("20031-PK-NV").
// - open: first time a bill has PK items. edit: its PK items changed (items = the bill now, previous_items = what was
//   sent before, so the script gives those back and cuts the new ones). cancel: the bill was voided/expired/deleted or
//   lost all its PK items (items = what was sent before, to give back).
// - When: on Meta webhook deliveries without an order note (at most every 3 minutes) and the hourly cron. Each step
//   reads list page 1 (≈ the last 50 bills) + a few bills, within a small request budget (the free plan's 50).
// - Ships off. 'dry' runs everything and logs what it would send; 'live' POSTs to the STOCK_SHEET_URL secret (Max's
//   script link, given in chat only, never in git). A failed POST is retried on the next step.

import { countsAsSale, type DetailOrder, type ListOrder } from './p365Fetch.ts';

export type PushMode = 'off' | 'dry' | 'live';
export interface PushState { mode: PushMode; from: string | null; by?: string; at?: string }
export interface PushItem { sku: string; code: string; size: string; qty: number }
export interface PushEvent { bill_no: number; action: 'open' | 'edit' | 'cancel'; items: PushItem[]; previous_items?: PushItem[]; created_at: string; stage: string }

const STATE_KEY = 'stock_push';
const LOCK_KEY = 'stock_push_at';
/** Webhook deliveries come every few seconds in the day; one step every 3 minutes is plenty. */
export const MIN_GAP_MS = 3 * 60_000;
/** Bill reads per step (+1 list page, + up to MAX_POSTS sends) — kept small: the webhook's other jobs share the 50. */
export const MAX_DETAILS = 8;
export const MAX_POSTS = 6;
/** Drafts are re-read while they may still be filled (the auto-fill opens them empty first). */
const DRAFT_WATCH_MS = 24 * 3_600_000;
/** Sent bills off page 1 are re-read now and then for a late cancel. */
const SENT_WATCH_MS = 3 * 86_400_000;
const SENT_RECHECK_MS = 2 * 3_600_000;
const KEEP_DAYS = 14;

// ---- pure parts ----

const PK = /-PK-/i;

/** The bill's PK items, one per SKU (lines of the same SKU added up), sorted. */
export function pkItems(d: Pick<DetailOrder, 'items'> | null): PushItem[] {
  const by = new Map<string, number>();
  for (const it of d?.items ?? []) {
    const sku = (it.variant?.code ?? '').trim();
    if (!sku || !PK.test(sku) || !(it.quantity > 0)) continue;
    by.set(sku, (by.get(sku) ?? 0) + it.quantity);
  }
  return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([sku, qty]) => {
    const parts = sku.split('-');
    const last = parts[parts.length - 1];
    const sized = /^\d{2}$/.test(last);
    return { sku, code: sized ? parts.slice(0, -1).join('-') : sku, size: sized ? last : '', qty };
  });
}

const key = (items: PushItem[]) => items.map((i) => `${i.sku}x${i.qty}`).join(',');

/** What to send for a bill, given what was sent before (null = nothing / given back). `d` null = the bill is gone. */
export function decide(prev: PushItem[] | null, d: DetailOrder | null): { action: PushEvent['action']; items: PushItem[]; previous_items?: PushItem[] } | null {
  const alive = !!d && countsAsSale(d);
  const now = alive ? pkItems(d) : [];
  if (!prev || !prev.length) return now.length ? { action: 'open', items: now } : null;
  if (!now.length) return { action: 'cancel', items: prev };
  if (key(now) !== key(prev)) return { action: 'edit', items: now, previous_items: prev };
  return null;
}

export interface Row { bill_no: number; bill_id: number; created_at: string; stage: string; sent_items: string | null; checked_at: string | null; retry: number }

/** Which bills to read this step, most urgent first: new on page 1, stage changed, failed sends, drafts, old sent ones. */
export function pickBills(list: ListOrder[], rows: Map<number, Row>, from: string, now: Date, max = MAX_DETAILS): { id: number; no: number }[] {
  const out: { id: number; no: number }[] = [];
  const seen = new Set<number>();
  const add = (id: number, no: number) => { if (out.length < max && !seen.has(no)) { seen.add(no); out.push({ id, no }); } };
  const fresh = list.filter((o) => o.created_at >= from);
  for (const o of fresh) if (!rows.has(o.no)) add(o.id, o.no);
  for (const o of fresh) { const r = rows.get(o.no); if (r && r.stage !== o.stage) add(o.id, o.no); }
  const all = [...rows.values()];
  const byCheck = (a: Row, b: Row) => (a.checked_at ?? '').localeCompare(b.checked_at ?? '');
  for (const r of all.filter((r) => r.retry > 0).sort(byCheck)) add(r.bill_id, r.bill_no);
  const t = now.getTime();
  for (const r of all.filter((r) => r.stage === 'draft' && t - Date.parse(r.created_at) < DRAFT_WATCH_MS).sort(byCheck)) add(r.bill_id, r.bill_no);
  for (const r of all.filter((r) => r.sent_items && r.sent_items !== '[]' && t - Date.parse(r.created_at) < SENT_WATCH_MS && (!r.checked_at || t - Date.parse(r.checked_at) > SENT_RECHECK_MS)).sort(byCheck)) add(r.bill_id, r.bill_no);
  return out;
}

// ---- storage ----

export async function loadPushState(db: D1Database): Promise<PushState> {
  const r = await db.prepare('SELECT value FROM meta_capi WHERE key = ?').bind(STATE_KEY).first<{ value: string }>().catch(() => null);
  try { const s = r?.value ? JSON.parse(r.value) : null; if (s && ['off', 'dry', 'live'].includes(s.mode)) return s; } catch { /* default */ }
  return { mode: 'off', from: null };
}

/** A new mode starts from now: bills opened before it were already counted in the sheet by hand. */
export async function savePushState(db: D1Database, mode: PushMode, by: string, now = new Date()): Promise<PushState> {
  const prev = await loadPushState(db);
  const s: PushState = { mode, from: mode === prev.mode ? prev.from : mode === 'off' ? null : now.toISOString(), by, at: now.toISOString() };
  await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(STATE_KEY, JSON.stringify(s)).run();
  // dry and live keep separate books; switching clears the one being started so it begins clean.
  if (mode !== prev.mode && mode !== 'off') await db.prepare('DELETE FROM stock_push WHERE mode = ?').bind(mode).run();
  return s;
}

export interface LogRow { id: number; at: string; mode: string; bill_no: number; action: string; payload: string; ok: number; response: string | null }
export async function loadLog(db: D1Database, limit = 50): Promise<LogRow[]> {
  const { results } = await db.prepare('SELECT * FROM stock_push_log ORDER BY id DESC LIMIT ?').bind(limit).all<LogRow>();
  return results;
}

// ---- one step ----

export interface PushDeps {
  get: <T>(path: string) => Promise<T>;
  /** POST the event to Max's script; returns its answer text. Throws on a failed send. */
  post: (e: PushEvent) => Promise<string>;
}

export interface StepResult { mode: PushMode; read: number; sent: number; failed: number; skipped?: string }

export async function pushStep(db: D1Database, deps: PushDeps, opts: { force?: boolean; now?: Date } = {}): Promise<StepResult> {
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
  const list = (await deps.get<{ orders: ListOrder[] }>('orders.json?page=1'))?.orders ?? [];
  const { results } = await db.prepare('SELECT bill_no, bill_id, created_at, stage, sent_items, checked_at, retry FROM stock_push WHERE mode = ?').bind(mode).all<Row>();
  const rows = new Map(results.map((r) => [r.bill_no, r]));
  const at = now.toISOString();
  let posts = 0;
  for (const b of pickBills(list, rows, state.from, now)) {
    const d = await deps.get<DetailOrder | null>(`orders/${b.id}.json`).catch((err) => (/404/.test(String(err?.message)) ? null : Promise.reject(err)));
    res.read++;
    const row = rows.get(b.no);
    if (d && d.created_at < state.from) continue; // older than the switch: the sheet already has it
    const prev: PushItem[] | null = row?.sent_items ? JSON.parse(row.sent_items) : null;
    const act = decide(prev, d);
    const listed = list.find((o) => o.no === b.no);
    const stage = d?.stage ?? 'deleted';
    const created = d?.created_at ?? row?.created_at ?? listed?.created_at ?? at;
    let sent = prev;
    let retry = 0;
    if (act && posts < MAX_POSTS) {
      posts++;
      const ev: PushEvent = { bill_no: b.no, action: act.action, items: act.items, ...(act.previous_items ? { previous_items: act.previous_items } : {}), created_at: created, stage };
      let ok = 1, answer: string | null = mode === 'dry' ? 'dry run — ไม่ได้ส่ง' : null;
      if (mode === 'live') {
        try { answer = (await deps.post(ev)).slice(0, 300); } catch (err: any) { ok = 0; answer = String(err?.message ?? err).slice(0, 300); }
      }
      await db.prepare('INSERT INTO stock_push_log (at, mode, bill_no, action, payload, ok, response) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(at, mode, b.no, ev.action, JSON.stringify(ev), ok, answer).run();
      if (ok) { res.sent++; sent = act.action === 'cancel' ? [] : act.items; } else { res.failed++; retry = (row?.retry ?? 0) + 1; }
    } else if (act) retry = Math.max(1, row?.retry ?? 0); // out of sends this step: first in line next step
    await db.prepare(`INSERT OR REPLACE INTO stock_push (mode, bill_no, bill_id, created_at, stage, sent_items, checked_at, retry) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(mode, b.no, b.id, created, stage, sent ? JSON.stringify(sent) : null, at, retry).run();
  }
  const cut = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
  await db.prepare('DELETE FROM stock_push WHERE created_at < ?').bind(cut).run();
  await db.prepare('DELETE FROM stock_push_log WHERE at < ?').bind(cut).run();
  return res;
}

/** The live send to Max's Apps Script web app (follows Google's redirect to the script's answer). */
export async function postToSheet(url: string, e: PushEvent): Promise<string> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(e), redirect: 'follow' });
  const text = await r.text();
  if (!r.ok) throw new Error(`สคริปต์ชีตตอบ ${r.status}: ${text.slice(0, 200)}`);
  // Apps Script answers 200 with its own error page when doPost throws.
  if (/<title>Error<\/title>|Exception:|TypeError:/i.test(text)) throw new Error(`สคริปต์ชีตผิดพลาด: ${text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200)}`);
  return text;
}
