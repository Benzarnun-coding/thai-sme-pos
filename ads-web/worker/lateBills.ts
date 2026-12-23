// Bills filled in after their day was read (Benz 2026-12-23). The morning fetch (p365Fetch.ts) reads yesterday once, at
// 08:00; a draft still empty then is left out, and when an admin fills it later nothing looked again: 104 paid bills,
// 59,362 baht, were missing for 15–22 Dec. This walks Page365's bill list for the last days (read only) and adds the bills
// that hold an order now but aren't in the books. It only ever adds: a bill already in the books, one marked "ไม่นับ",
// and a day a person uploaded as a file are left alone.
//
// Same job and steps as the day fetch (details → costs → names); only the list phase differs. Switch `p365_late`, ships
// off; a dry job (nothing saved) runs from the sales page at any time.

import { duplicateBills, loadExcluded, loadOrders, normaliseOrders, oddPriceBills, type StoredOrder } from './p365.ts';
import { AUTO_BY, bkkDay, newJob, SKIP_STAGES, step, STEP_BUDGET, type FetchJob, type StepDeps } from './p365Fetch.ts';

export const LATE_SWITCH = 'p365_late';
export const LATE_LIVE = 'p365_late_job';
export const LATE_DRY = 'p365_late_dry';
/** Days looked back each morning, and the most one run by hand may cover. */
export const LATE_DAYS = 8;
export const LATE_MAX_DAYS = 31;
const MAX_LIST_PAGES = 160;

export interface LateDay { date: string; bills: number; total: number; no_customer: number }
export interface LateJob extends FetchJob { from: string; to: string; dates: string[]; days: LateDay[]; tries_failed: number }
interface ListRow { id: number; no: number; stage: string; created_at: string; total: number | string }

export const newLateJob = (from: string, to: string, dates: string[], dry: boolean, now = new Date()): LateJob =>
  ({ ...newJob(to, dry, now), from, to, dates, days: [], tries_failed: 0 });

/** Days of the range the system fetched itself (a person's file is taken as complete). */
export async function autoDays(db: D1Database, from: string, to: string): Promise<string[]> {
  const { results } = await db.prepare('SELECT date FROM p365_uploads WHERE date BETWEEN ? AND ? AND uploaded_by = ? ORDER BY date').bind(from, to, AUTO_BY).all<{ date: string }>();
  return results.map((r) => r.date);
}

/** Bill numbers that must not be added: in the books already (any day), or marked as not a sale. */
export async function knownBills(db: D1Database, nos: number[]): Promise<Set<string>> {
  const [{ results }, excluded] = await Promise.all([
    db.prepare('SELECT order_no FROM p365_orders WHERE order_no IN (SELECT CAST(value AS TEXT) FROM json_each(?))').bind(JSON.stringify(nos)).all<{ order_no: string }>(),
    loadExcluded(db),
  ]);
  return new Set([...results.map((r) => r.order_no), ...excluded.map((x) => x.order_no)]);
}

/** One step within the request budget; `ready` = everything read. */
export async function lateStep(db: D1Database, job: LateJob, deps: StepDeps, budget = STEP_BUDGET): Promise<LateJob> {
  job.error = null;
  if (!job.dates.length) { job.phase = 'ready'; return job; }
  let used = 0;
  if (job.phase === 'list') {
    try {
      const days = new Set(job.dates);
      while (used < budget) {
        const { orders = [] } = await deps.get<{ orders?: ListRow[] }>(`orders.json?page=${job.page}`);
        used++;
        const rows = orders.filter((o) => days.has(bkkDay(o.created_at)) && !SKIP_STAGES.has(o.stage) && Number(o.total) > 0);
        const known = rows.length ? await knownBills(db, rows.map((o) => o.no)) : new Set<string>();
        for (const o of rows) if (!known.has(String(o.no)) && !job.pending.includes(o.id)) job.pending.push(o.id);
        job.page++;
        if (!orders.length || orders.every((o) => bkkDay(o.created_at) < job.dates[0]) || job.page > MAX_LIST_PAGES) { job.phase = 'detail'; break; }
      }
    } catch (err: any) { job.error = String(err?.message ?? err).slice(0, 300); }
    job.requests += used;
    if (job.phase === 'list' || job.error) { job.steps++; return job; }
  }
  if (used < budget) await step(job, deps, budget - used);
  return job;
}

/** What of a finished job may be added: normalised like a file, minus duplicates of the day's bills and impossible prices. */
export async function lateBills(db: D1Database, job: LateJob, salt: string): Promise<{ add: StoredOrder[]; left: { order: StoredOrder; why: string }[] }> {
  if (!job.orders.length) return { add: [], left: [] };
  const { orders } = await normaliseOrders(job.orders, salt);
  const [have, known] = await Promise.all([loadOrders(db, job.dates), knownBills(db, orders.map((o) => Number(o.order_no)))]);
  const fresh = orders.filter((o) => job.dates.includes(o.date) && !known.has(o.order_no));
  const why = new Map<string, string>();
  const all = [...have, ...fresh].sort((a, b) => a.created_at.localeCompare(b.created_at));
  // Of two copies the one already in the books stays, whichever was opened first.
  const isFresh = new Set(fresh.map((o) => o.order_no));
  for (const d of duplicateBills(all)) { const [no, of] = isFresh.has(d.order.order_no) ? [d.order.order_no, d.of] : [d.of, d.order.order_no]; why.set(no, `บิลซ้ำกับ #${of}`); }
  for (const o of oddPriceBills(fresh)) why.set(o.order_no, 'ราคาผิดปกติ');
  return { add: fresh.filter((o) => !why.has(o.order_no)), left: fresh.filter((o) => why.has(o.order_no)).map((order) => ({ order, why: why.get(order.order_no)! })) };
}

export function lateDays(add: StoredOrder[], noCustomer: Set<string>): LateDay[] {
  const by = new Map<string, LateDay>();
  for (const o of add) {
    const d = by.get(o.date) ?? { date: o.date, bills: 0, total: 0, no_customer: 0 };
    d.bills++; d.total += o.total; if (noCustomer.has(o.order_no)) d.no_customer++;
    by.set(o.date, d);
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** This morning's job: a new one once a day, given up after 3 failed steps (tomorrow looks back over the same days). */
export function lateAction(job: LateJob | null, today: string): 'new' | 'step' | 'skip' {
  if (!job || bkkDay(job.started_at) !== today) return 'new';
  return job.phase === 'done' || job.tries_failed >= 3 ? 'skip' : 'step';
}
