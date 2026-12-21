// The bill goes to the customer by itself (Benz 2026-11-30, December full loop: "กดส่งบิลเองเลย").
// Until now the system filled a draft and an admin pressed Page365's "save and send". Numbers before this (notes
// since 17 Nov, `fill_audit`): 2,055 filled bills ended as filled, 48 (2.3%) were changed by an admin (31 items,
// 8 size, 5 payment). So only CLEAN fills are sent: no warning at all, not a correction, then after a 30-minute
// wait (an admin can still change or send it), read again: still a draft, items and total exactly as filled, a
// phone and a postcode. Anything else is left for a person, as before.
// Switch: meta_capi `auto_send` = 'on' sends (PUT orders/{id}/advance.json — the web app's save-and-send, next stage
// + bill to the customer); anything else is a dry run that only records what it would have sent
// (`auto_send_dry:<no>`), shown on the Log tab. Ships as a dry run; Benz switches it on after looking.
//
// Ready to ship (Benz 2026-12-01: "แอดมินสรุปแชท = คอนเฟิร์ม" → the bill goes to เตรียมส่ง, so at 10:00 an admin only
// exports that tab for the courier). A bill the system just sent is moved on to Page365's `paid` stage (its tab
// "เตรียมส่ง" — checked 1 Dec: bills shown there are stored as `paid`), COD and transfer alike: the admin's summary is
// the confirmation, no slip check. Bills with warnings never get here (they stay drafts for เนย). Request:
// PUT orders/change_stage.json {orders: [id], stage: 'paid'}, then a read-back; audit `bill.ready` / `bill.ready_failed`.
// Switch: meta_capi `auto_ready` = 'on'; anything else is a dry run (`auto_ready_dry:<no>`). Ships as a dry run.

import { addressFlag } from './addressFlag.ts';
import { call, type P365Env, type P365Order } from './p365fill.ts';

export const WAIT_MIN = 30;
const QUEUE = 'auto_send_q:';

export const READY_STAGE = 'paid';
/** wait before reading a moved bill back */
export let READBACK_MS = 1500;
export const setReadbackMs = (ms: number) => { READBACK_MS = ms; };

export async function autoReadyMode(db: D1Database): Promise<'on' | 'dry'> {
  const r = await db.prepare("SELECT value FROM meta_capi WHERE key = 'auto_ready'").first<{ value: string }>().catch(() => null);
  return r?.value === 'on' ? 'on' : 'dry';
}

export interface Queued { id: number; no: number; total: number; items: number; at: string }

export async function autoSendMode(db: D1Database): Promise<'on' | 'dry'> {
  const r = await db.prepare("SELECT value FROM meta_capi WHERE key = 'auto_send'").first<{ value: string }>().catch(() => null);
  return r?.value === 'on' ? 'on' : 'dry';
}

/** After a clean fill (no warnings): the bill waits WAIT_MIN minutes, then autoSendStep looks at it again. */
export async function queueSend(db: D1Database, o: Pick<P365Order, 'id' | 'no' | 'total' | 'items'>, at = new Date()): Promise<void> {
  const q: Queued = { id: o.id, no: o.no, total: Number(o.total), items: o.items.reduce((t, i) => t + i.quantity, 0), at: at.toISOString() };
  await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(`${QUEUE}${o.no}`, JSON.stringify(q)).run();
}

/** Why this bill may not be sent by the system now (null = send). */
export function holdReason(q: Queued, now: P365Order): string | null {
  if (now.stage !== 'draft') return `บิลไปขั้น ${now.stage} แล้ว (มีคนส่งหรือแก้เอง)`;
  const items = now.items.reduce((t, i) => t + i.quantity, 0);
  if (!now.items.length || items !== q.items) return 'รายการสินค้าเปลี่ยนจากที่ระบบใส่';
  if (Math.abs(Number(now.total) - q.total) > 0.5) return `ยอดเปลี่ยนจาก ${q.total} เป็น ${now.total}`;
  const phone = String(now.customer_phone ?? '').replace(/\D/g, '');
  if (phone.length < 9 || phone.length > 10) return 'ไม่มีเบอร์โทรที่ใช้ได้';
  if (!/^\d{5}$/.test(String(now.structural_address?.postal_code ?? '').trim())) return 'ไม่มีรหัสไปรษณีย์';
  // The carrier can't key an address without อำเภอ/ตำบล (Max, Benz 21 Dec): such a bill carries ⛔ and waits for a person.
  const flag = addressFlag(now.structural_address);
  if (flag) return flag.replace('⛔', '');
  return null;
}

export interface SendResult { no: number; sent: boolean; dry: boolean; why: string | null; ready?: 'moved' | 'failed' | 'later' | 'dry' }

/** Whatever the bill says about its parcel (tracking number etc.), to see whether Page365 makes one on this move. */
export function trackingOf(o: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries((o ?? {}) as Record<string, unknown>)) if (/track|parcel|shipment|courier/i.test(k) && v != null && typeof v !== 'object') out[k] = v as string;
  return out;
}

/** A bill just sent → เตรียมส่ง (or the dry run's record). */
export async function moveToReady(env: P365Env & { DB: D1Database }, q: Queued, mode: 'on' | 'dry', now: Date): Promise<'moved' | 'failed' | 'later' | 'dry'> {
  if (mode === 'dry') {
    await env.DB.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(`auto_ready_dry:${q.no}`, JSON.stringify({ ...q, would_at: now.toISOString() })).run();
    return 'dry';
  }
  let error: string | null = null;
  await call(env, 'orders/change_stage.json', { method: 'PUT', body: { orders: [q.id], stage: READY_STAGE } }).catch((err) => { error = String(err?.message ?? err); });
  // Page365 applies the move a moment later (2 Dec: 11 of 35 read back as unpaid right after an OK answer, and the
  // 30-minute sweep found them moved or moved them). Wait a little; still unpaid with no error = the sweep's job,
  // not a failure for the watchdog.
  await new Promise((r) => setTimeout(r, READBACK_MS));
  const after = await call<P365Order>(env, `orders/${q.id}.json`).catch(() => null);
  const ok = after?.stage === READY_STAGE;
  const action = ok ? 'bill.ready' : error ? 'bill.ready_failed' : 'bill.ready_later';
  await env.DB.prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(now.toISOString(), 'อัตโนมัติ', action, String(q.no), JSON.stringify({ stage: after?.stage ?? null, error, ...trackingOf(after) })).run();
  return ok ? 'moved' : error ? 'failed' : 'later';
}

/**
 * Bills waited long enough: read again, send (or record the dry run), drop from the queue. At most `limit` per call
 * (each is 2–3 Page365 requests; the webhook delivery has a request budget).
 */
export async function autoSendStep(env: P365Env & { DB: D1Database }, now = new Date(), limit = 3): Promise<SendResult[]> {
  const { results } = await env.DB.prepare(`SELECT key, value FROM meta_capi WHERE key LIKE '${QUEUE}%'`).all<{ key: string; value: string }>();
  const due = results.map((r) => ({ key: r.key, q: JSON.parse(r.value) as Queued }))
    .filter((x) => now.getTime() - Date.parse(x.q.at) >= WAIT_MIN * 60_000).sort((a, b) => a.q.at.localeCompare(b.q.at)).slice(0, limit);
  if (!due.length) return [];
  const mode = await autoSendMode(env.DB);
  const readyMode = await autoReadyMode(env.DB);
  const out: SendResult[] = [];
  for (const { key, q } of due) {
    const bill = await call<P365Order>(env, `orders/${q.id}.json`).catch(() => null);
    const why = bill ? holdReason(q, bill) : 'อ่านบิลไม่ได้';
    let sent = false;
    if (!why && mode === 'on') {
      await call(env, `orders/${q.id}/advance.json`, { method: 'PUT' });
      const after = await call<P365Order>(env, `orders/${q.id}.json`).catch(() => null);
      sent = !!after && after.stage !== 'draft';
      await env.DB.prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)')
        .bind(now.toISOString(), 'อัตโนมัติ', sent ? 'bill.sent' : 'bill.send_failed', String(q.no), JSON.stringify({ stage: after?.stage ?? null, total: q.total })).run();
    }
    let ready: SendResult['ready'];
    if (sent) ready = await moveToReady(env, q, readyMode, now).catch(() => 'failed' as const);
    if (!why && mode === 'dry') await env.DB.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(`auto_send_dry:${q.no}`, JSON.stringify({ ...q, would_at: now.toISOString() })).run();
    await env.DB.prepare('DELETE FROM meta_capi WHERE key = ?').bind(key).run();
    out.push({ no: q.no, sent, dry: mode === 'dry', why, ...(ready ? { ready } : {}) });
  }
  return out;
}

/** The dry run's list for the Log tab: what would have been sent, newest first. */
export async function dryList(db: D1Database, limit = 50, prefix = 'auto_send_dry:'): Promise<(Queued & { would_at: string })[]> {
  const { results } = await db.prepare(`SELECT value FROM meta_capi WHERE key LIKE '${prefix}%'`).all<{ value: string }>();
  return results.map((r) => JSON.parse(r.value)).sort((a, b) => String(b.would_at).localeCompare(String(a.would_at))).slice(0, limit);
}

// ---- the sweep: every summarised bill that is sent goes to เตรียมส่ง ----
// The move above only covers bills the system itself sent. A warned bill that เนย / อูนิ checked and sent by hand, and
// the bills sent before the switch went on (1 Dec: 111), stayed in ยังไม่จ่าย, so the 10:00 export from the เตรียมส่ง
// tab would miss them (Benz 1 Dec: "ทำต่อให้หมด"). At most every 30 minutes (webhook deliveries, own request budget):
// Page365's order list (50 a page, newest first, a few pages back to READY_HOURS) → bills still `unpaid` that an
// admin's order note filled (order_notes.fill_order_no) → one change_stage for all of them. Bills an admin opened with no
// summary are never moved. Same switch as the move (`auto_ready`); dry run records `auto_ready_sweep_dry`.

export const READY_HOURS = 36;
const SWEEP_EVERY_MIN = 30;
/** bills moved per step: list pages + 2 requests a bill stay under the 50 a run */
export const MOVE_MAX = 18;

export interface SweepResult { looked: number; moved: number[]; dry: boolean; error: string | null }

/** Which listed bills move: unpaid, and filled from an admin's order note. */
export function sweepPick(list: { id: number; no: number; stage: string }[], noted: Set<number>): { id: number; no: number }[] {
  return list.filter((o) => o.stage === 'unpaid' && noted.has(o.no)).map(({ id, no }) => ({ id, no }));
}

export async function readySweep(env: P365Env & { DB: D1Database }, now = new Date(), opts: { force?: boolean; maxPages?: number } = {}): Promise<SweepResult | null> {
  const gate = await env.DB.prepare("SELECT value FROM meta_capi WHERE key = 'ready_sweep_at'").first<{ value: string }>().catch(() => null);
  if (!opts.force && gate && now.getTime() - Date.parse(gate.value) < SWEEP_EVERY_MIN * 60_000) return null;
  await env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('ready_sweep_at', ?)").bind(now.toISOString()).run();
  const since = new Date(now.getTime() - READY_HOURS * 3_600_000);
  const { results } = await env.DB.prepare('SELECT DISTINCT fill_order_no AS no FROM order_notes WHERE fill_order_no IS NOT NULL AND at >= ?').bind(since.toISOString()).all<{ no: number }>();
  const noted = new Set(results.map((r) => Number(r.no)));
  if (!noted.size) return { looked: 0, moved: [], dry: false, error: null };
  const list: { id: number; no: number; stage: string; created_at: string }[] = [];
  for (let page = 1; page <= (opts.maxPages ?? 10); page++) {
    const r = await call<{ orders: { id: number; no: number; stage: string; created_at: string }[] }>(env, `orders.json?page=${page}`);
    const rows = r?.orders ?? [];
    list.push(...rows);
    if (!rows.length || Date.parse(rows[rows.length - 1].created_at) < since.getTime()) break;
  }
  const pick = sweepPick(list, noted);
  const mode = await autoReadyMode(env.DB);
  if (!pick.length) return { looked: list.length, moved: [], dry: mode === 'dry', error: null };
  if (mode === 'dry') {
    await env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('auto_ready_sweep_dry', ?)").bind(JSON.stringify({ at: now.toISOString(), nos: pick.map((p) => p.no) })).run();
    return { looked: list.length, moved: [], dry: true, error: null };
  }
  // One bill per request: a list of 33 ids in one change_stage answered OK and moved none (1 Dec), while one id moves.
  // Each step stays inside the request budget (MOVE_MAX); the rest go 30 minutes later. Each move is read back.
  const moved: number[] = []; const later: number[] = []; const failed: { no: number; stage: string | null; error: string | null }[] = [];
  for (const p of pick.slice(0, MOVE_MAX)) {
    let error: string | null = null;
    await call(env, 'orders/change_stage.json', { method: 'PUT', body: { orders: [p.id], stage: READY_STAGE } }).catch((err) => { error = String(err?.message ?? err); });
    const after = await call<P365Order>(env, `orders/${p.id}.json`).catch(() => null);
    if (after?.stage === READY_STAGE) moved.push(p.no); else if (error) failed.push({ no: p.no, stage: after?.stage ?? null, error }); else later.push(p.no);
  }
  await env.DB.prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(now.toISOString(), 'อัตโนมัติ', failed.length ? 'bill.ready_failed' : 'bill.ready_sweep', String(moved.length), JSON.stringify({ moved, later, failed, left: Math.max(0, pick.length - MOVE_MAX) })).run();
  return { looked: list.length, moved, dry: false, error: failed.length ? `ย้ายไม่ได้ ${failed.length} ใบ: ${failed.slice(0, 5).map((f) => `#${f.no} (${f.stage ?? '?'})`).join(', ')}` : null };
}
