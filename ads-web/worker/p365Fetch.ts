// Page365 orders fetched by the system instead of เคน's morning export (Benz 2026-11-30: the last daily hand step).
// Reads only: Page365's own web-app JSON with the P365_COOKIE session (p365fill.ts `call`, GET only) — the bill list
// `orders.json?page=N` (50 a page, newest first) and each bill `orders/{id}.json`. Nothing is written to Page365.
//
// A day is ~200 bills and the free plan allows 50 outside requests per run, so a day is fetched in steps (a job
// kept in meta_capi), one step per 10-minute morning tick: list pages → bill details → product costs → names.
// The result goes through the same path as an uploaded file (normaliseOrders → saveOrders → recredit …), marked
// uploaded_by "auto:page365". A file a person uploaded for that day always wins (see `manualFileFor`).
//
// What the export gave and where it comes from here:
//   Order no. / Created At / Total / Subtotal / Discount → the bill's no, created_at, total, subtotal, discount
//   Shipping Cost (the COD +50)  → shipping_cost
//   Payment Provider             → "cod" when the bill is COD, else "transfer" (only "cod" changes the fees)
//   Item Detail                  → rebuilt as "name (SKU) xN THB line-total" from the items, so parseItems reads it
//   Cost                         → Σ variant cost × qty (variant cost from the bill, else from products/{id}.json)
//   Profile name (hashed)        → no name is read at all: the customer's PSID (customer_fbid) → the name hash
//                                  this system already stored for that PSID (order notes / ad chats, same salt),
//                                  else Meta's profile name hashed on the spot (nameHashes, as the webhook does)
//   the team's "รวม" filter      → every bill created that day except draft / voided / expired; 0-baht exchange
//                                  slips are skipped by normaliseOrders as before

import type { StoredOrder, UploadedOrder } from './p365.ts';
import { pageOfBill, type ShopPage } from './pageSplit.ts';

export const AUTO_BY = 'auto:page365';
export const SWITCH_KEY = 'p365_fetch';
export const LIVE_KEY = 'p365_fetch_job';
export const DRY_KEY = 'p365_fetch_dry';
/** Outside requests one step may use (free plan: 50 per run; the rest is headroom). */
export const STEP_BUDGET = 40;
const PAGE_SIZE = 50;
const MAX_PAGES = 30;
/** Stages that are never sales. */
export const SKIP_STAGES = new Set(['voided', 'expired']);
/**
 * A draft counts when it holds the order (items and a total): since 30 Nov the system fills every draft from the
 * admin's order note and sends the clean ones itself, so at the 08:00 fetch most of yesterday's orders were still
 * drafts (1 Dec: 161 of ~210 left out, 53 orders counted — the morning rules cut 11 budgets and paused 7 on it).
 * The team's "รวม" export left drafts out because it was taken late morning, after the admins had sent the bills.
 * An empty draft (opened, nothing in it) is still left out.
 */
export const countsAsSale = (d: { stage: string; total: number | string; items?: unknown[] | null }) =>
  !SKIP_STAGES.has(d.stage) && (d.stage !== 'draft' || ((d.items?.length ?? 0) > 0 && Number(d.total) > 0));

export interface ListOrder { id: number; no: number; stage: string; created_at: string }
export interface DetailOrder {
  id: number; no: number; stage: string; created_at: string; cod?: boolean | null; customer_fbid?: string | null;
  total: number | string; subtotal?: number | string | null; discount?: number | string | null; shipping_cost?: number | string | null;
  paid_at?: string | null;
  user?: { name?: string | null } | null;
  items?: { name: string; price: number | string; quantity: number; variant?: { id: number; code: string | null; product_id: number; cost?: number | string | null } | null }[];
}
/** One fetched bill as the export would have had it; psid only until the name hash is found, then dropped. page / opener: pageSplit.ts. */
export interface FetchedOrder extends UploadedOrder { page?: ShopPage; opener?: string | null; psid?: string | null; name_hash?: string | null; variants?: { id: number; product_id: number; qty: number; cost: number | null }[] }

export interface FetchJob {
  /** late bills (lateBills.ts): the job covers these days instead of `date` */
  dates?: string[];
  /** which attempt of the day this is (1 = the first); see `fetchAction` */
  tries?: number;
  date: string;
  dry: boolean;
  started_at: string;
  phase: 'list' | 'detail' | 'cost' | 'names' | 'ready' | 'done';
  page: number;
  pending: number[];              // bill ids still to read
  excluded: { no: number; stage: string }[];
  orders: FetchedOrder[];
  costs: Record<string, number | null>; // variant id → cost (from products/{id}.json)
  requests: number;
  steps: number;
  error: string | null;
  finished_at: string | null;
  result: { saved: boolean; why: string; orders: number } | null;
  compare: Compare | null;
}

export const newJob = (date: string, dry: boolean, now = new Date()): FetchJob => ({
  date, dry, started_at: now.toISOString(), phase: 'list', page: 1, pending: [], excluded: [], orders: [], costs: {}, requests: 0, steps: 0, error: null, finished_at: null, result: null, compare: null,
});

/** "YYYY-MM-DD" (Bangkok) of an ISO time. */
export const bkkDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);

/** One list page: which bills of `date` to read, which are left out (stage), and whether older pages are still needed. */
export function sortPage(date: string, orders: ListOrder[]): { take: ListOrder[]; skip: ListOrder[]; more: boolean } {
  const day = orders.filter((o) => bkkDay(o.created_at) === date);
  return {
    take: day.filter((o) => !SKIP_STAGES.has(o.stage)),
    skip: day.filter((o) => SKIP_STAGES.has(o.stage)),
    // Newest first: once a whole page is older than the day, nothing older can belong to it.
    more: orders.length >= PAGE_SIZE && orders.some((o) => bkkDay(o.created_at) >= date),
  };
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** A bill as the export row: same fields, item detail in the export's own words. */
export function toUploaded(d: DetailOrder): FetchedOrder {
  const items = d.items ?? [];
  const detail = items.map((it) => `${it.name} (${it.variant?.code ?? ''}) x${it.quantity} THB ${(Number(it.price) * it.quantity).toFixed(1)}`).join(' ');
  return {
    order_no: String(d.no),
    created_at: d.created_at,
    total: Number(d.total),
    subtotal: num(d.subtotal), discount: num(d.discount), shipping: num(d.shipping_cost),
    cost: null,
    payment: d.cod ? 'cod' : 'transfer',
    paid_at: d.paid_at ?? null,
    item_detail: detail || null,
    psid: d.customer_fbid ?? null,
    page: pageOfBill(d),
    opener: d.user?.name?.trim() || '-',
    variants: items.filter((it) => it.variant).map((it) => ({ id: it.variant!.id, product_id: it.variant!.product_id, qty: it.quantity, cost: num(it.variant!.cost) })),
  };
}

/** Product ids whose variant costs are still unknown. */
export function productsToLookUp(orders: FetchedOrder[], costs: Record<string, number | null>): number[] {
  const out = new Set<number>();
  for (const o of orders) for (const v of o.variants ?? []) if (v.cost === null && !(String(v.id) in costs)) out.add(v.product_id);
  return [...out];
}

/** Order cost = Σ variant cost × qty; null when any piece's cost is unknown (the export left those blank too). */
export function orderCost(o: FetchedOrder, costs: Record<string, number | null>): number | null {
  const vs = o.variants ?? [];
  if (!vs.length) return null;
  let sum = 0;
  for (const v of vs) {
    const c = v.cost ?? costs[String(v.id)] ?? null;
    if (c === null) return null;
    sum += c * v.qty;
  }
  return Math.round(sum * 100) / 100;
}

export interface StepDeps {
  get: <T>(path: string) => Promise<T>;
  /** PSID → name hash already stored by this system (order notes, ad chats). */
  storedHashes: (psids: string[]) => Promise<Map<string, string>>;
  /** PSID → name hash from Meta's profile name (2 requests each), for the PSIDs not stored. */
  lookupHashes: (psids: string[], maxRequests: number) => Promise<Map<string, string>>;
}

/** One step of the job within `budget` outside requests. Mutates and returns the job. */
export async function step(job: FetchJob, deps: StepDeps, budget = STEP_BUDGET): Promise<FetchJob> {
  let used = 0;
  job.steps++;
  try {
    while (job.phase === 'list' && used < budget) {
      const r = await deps.get<{ orders: ListOrder[] }>(`orders.json?page=${job.page}`);
      used++;
      const { take, skip, more } = sortPage(job.date, r.orders ?? []);
      const known = new Set(job.pending);
      for (const o of take) if (!known.has(o.id)) job.pending.push(o.id);
      for (const o of skip) if (!job.excluded.some((x) => x.no === o.no)) job.excluded.push({ no: o.no, stage: o.stage });
      if (!more || job.page >= MAX_PAGES) { job.phase = 'detail'; break; }
      job.page++;
    }
    while (job.phase === 'detail' && used < budget) {
      const id = job.pending[0];
      if (id === undefined) { job.phase = 'cost'; break; }
      const d = await deps.get<DetailOrder>(`orders/${id}.json`);
      used++;
      job.pending.shift();
      // A bill can move between steps; the stage is checked again on the full bill.
      // A bill deleted since the list was read answers with no body (1 Dec: "reading 'stage'" stopped three steps).
      if (!d) continue;
      if (!countsAsSale(d)) { job.excluded.push({ no: d.no, stage: d.stage === 'draft' ? 'draft (ว่าง)' : d.stage }); continue; }
      if (!(job.dates ?? [job.date]).includes(bkkDay(d.created_at))) continue;
      if (!job.orders.some((o) => o.order_no === String(d.no))) job.orders.push(toUploaded(d));
    }
    while (job.phase === 'cost' && used < budget) {
      const pid = productsToLookUp(job.orders, job.costs)[0];
      if (pid === undefined) {
        for (const o of job.orders) o.cost = orderCost(o, job.costs);
        job.phase = 'names';
        break;
      }
      const p = await deps.get<{ variants?: { id: number; cost?: number | string | null }[] }>(`products/${pid}.json`).catch(() => null);
      used++;
      const vs = p?.variants ?? [];
      for (const v of vs) job.costs[String(v.id)] = num(v.cost);
      // Variants the product no longer lists stay unknown (cost null), so the lookup isn't repeated forever.
      for (const o of job.orders) for (const v of o.variants ?? []) if (v.product_id === pid && !(String(v.id) in job.costs)) job.costs[String(v.id)] = null;
    }
    if (job.phase === 'names') {
      const want = [...new Set(job.orders.filter((o) => o.psid && !o.name_hash).map((o) => o.psid!))];
      const stored = await deps.storedHashes(want);
      const rest = want.filter((p) => !stored.has(p));
      // No room left in this step to ask Meta: try the names next step instead of giving up on them.
      const canLook = budget - used >= 2;
      const looked = rest.length && canLook ? await deps.lookupHashes(rest, budget - used) : new Map<string, string>();
      used += Math.min(rest.length * 2, Math.max(0, budget - used));
      for (const o of job.orders) if (o.psid) o.name_hash = stored.get(o.psid) ?? looked.get(o.psid) ?? o.name_hash ?? null;
      const left = rest.filter((p) => !looked.has(p));
      // Whatever Meta couldn't name in this step is tried once more next step, then left without a hash.
      if (!left.length || job.steps > 12 || (canLook && looked.size === 0)) {
        for (const o of job.orders) delete o.psid;
        job.phase = 'ready';
      }
    }
  } catch (err: any) {
    job.error = String(err?.message ?? err).slice(0, 300);
  }
  job.requests += used;
  return job;
}

// ---- dry run: fetched vs the file a person uploaded ----

export interface Totals { orders: number; revenue: number; units: number; shipping: number; cost: number; cost_known: number; cod: number; hashed: number }
export interface Compare {
  date: string;
  fetched: Totals;
  file: Totals | null;
  only_fetched: string[];
  only_file: string[];
  /** orders in both whose numbers differ */
  differ: { order_no: string; fields: string[] }[];
  same_customer: number;   // both have a name hash and they are equal
  other_customer: number;  // both have one and they differ
  excluded: { stage: string; n: number }[];
}

type Comparable = Pick<StoredOrder, 'order_no' | 'total' | 'units' | 'shipping' | 'cost' | 'payment' | 'name_hash' | 'items'>;

export function totals(os: Comparable[]): Totals {
  const t: Totals = { orders: 0, revenue: 0, units: 0, shipping: 0, cost: 0, cost_known: 0, cod: 0, hashed: 0 };
  for (const o of os) {
    t.orders++; t.revenue += o.total; t.units += o.units; t.shipping += o.shipping ?? 0;
    if (o.cost !== null) { t.cost += o.cost; t.cost_known++; }
    if (o.payment === 'cod') t.cod++;
    if (o.name_hash) t.hashed++;
  }
  return t;
}

export function compareDay(date: string, fetched: Comparable[], file: Comparable[] | null, excluded: { no: number; stage: string }[] = []): Compare {
  const byNo = new Map((file ?? []).map((o) => [o.order_no, o]));
  const fetchedNos = new Set(fetched.map((o) => o.order_no));
  const differ: Compare['differ'] = [];
  let same = 0, other = 0;
  for (const o of fetched) {
    const f = byNo.get(o.order_no);
    if (!f) continue;
    const fields: string[] = [];
    if (Math.abs(o.total - f.total) > 0.5) fields.push(`ยอด ${f.total} → ${o.total}`);
    if (o.units !== f.units) fields.push(`ตัว ${f.units} → ${o.units}`);
    if (Math.abs((o.shipping ?? 0) - (f.shipping ?? 0)) > 0.5) fields.push(`ค่าส่ง ${f.shipping ?? 0} → ${o.shipping ?? 0}`);
    if ((o.cost === null) !== (f.cost === null) || (o.cost !== null && f.cost !== null && Math.abs(o.cost - f.cost) > 0.5)) fields.push(`ทุน ${f.cost ?? '–'} → ${o.cost ?? '–'}`);
    if ((o.payment === 'cod') !== (f.payment === 'cod')) fields.push(`จ่าย ${f.payment ?? '–'} → ${o.payment ?? '–'}`);
    const skus = (x: Comparable) => x.items.map((i) => `${i.sku}x${i.qty}`).sort().join(',');
    if (skus(o) !== skus(f)) fields.push(`สินค้า ${skus(f)} → ${skus(o)}`);
    if (fields.length) differ.push({ order_no: o.order_no, fields });
    if (o.name_hash && f.name_hash) { if (o.name_hash === f.name_hash) same++; else other++; }
  }
  const ex = new Map<string, number>();
  for (const e of excluded) ex.set(e.stage, (ex.get(e.stage) ?? 0) + 1);
  return {
    date,
    fetched: totals(fetched),
    file: file ? totals(file) : null,
    only_fetched: fetched.filter((o) => !byNo.has(o.order_no)).map((o) => o.order_no),
    only_file: (file ?? []).filter((o) => !fetchedNos.has(o.order_no)).map((o) => o.order_no),
    differ,
    same_customer: same,
    other_customer: other,
    excluded: [...ex].map(([stage, n]) => ({ stage, n })),
  };
}

// ---- storage ----

export async function loadJob(db: D1Database, key: string): Promise<FetchJob | null> {
  const r = await db.prepare('SELECT value FROM meta_capi WHERE key = ?').bind(key).first<{ value: string }>().catch(() => null);
  if (!r?.value) return null;
  try { return JSON.parse(r.value) as FetchJob; } catch { return null; }
}
export async function saveJob(db: D1Database, key: string, job: FetchJob): Promise<void> {
  await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(key, JSON.stringify(job)).run();
}
export async function fetchOn(db: D1Database): Promise<boolean> {
  const r = await db.prepare('SELECT value FROM meta_capi WHERE key = ?').bind(SWITCH_KEY).first<{ value: string }>().catch(() => null);
  return r?.value === 'on';
}
export async function setFetchOn(db: D1Database, on: boolean): Promise<void> {
  await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(SWITCH_KEY, on ? 'on' : 'off').run();
}
/** Who put the day in: null = nobody yet; a person's file wins over the system's fetch. */
export async function uploadedBy(db: D1Database, date: string): Promise<string | null> {
  const r = await db.prepare('SELECT uploaded_by FROM p365_uploads WHERE date = ?').bind(date).first<{ uploaded_by: string }>().catch(() => null);
  return r?.uploaded_by ?? null;
}
export const manualFileFor = (by: string | null) => by !== null && by !== AUTO_BY;

/** The live dependencies: `get` is p365fill.ts `call` (kept out of this file so it loads in plain Node tests). */
export function p365Deps(env: { DB: D1Database }, get: StepDeps['get'], lookup: StepDeps['lookupHashes']): StepDeps {
  return {
    get,
    storedHashes: async (psids) => {
      const out = new Map<string, string>();
      if (!psids.length) return out;
      const { results } = await env.DB.prepare(`SELECT psid, name_hash FROM (
          SELECT psid, name_hash, at FROM order_notes WHERE name_hash IS NOT NULL AND psid IN (SELECT value FROM json_each(?1))
          UNION ALL SELECT psid, name_hash, at FROM ad_referrals WHERE name_hash IS NOT NULL AND psid IN (SELECT value FROM json_each(?1))
        ) ORDER BY at`).bind(JSON.stringify(psids)).all<{ psid: string; name_hash: string }>();
      for (const r of results) out.set(r.psid, r.name_hash); // latest wins
      return out;
    },
    lookupHashes: lookup,
  };
}

// ---- the fetch repairs itself (Benz 2026-12-01: "มันต้องแก้ด้วยตัวเองได้") ----

export const MAX_TRIES = 4;
export const RETRY_AFTER_MIN = 45;

/**
 * What the morning tick does with yesterday's job. A day that ended without being saved (too few orders against the
 * admins' notes, nothing found) or a job stuck on an error is started again from scratch 45 minutes later, up to 4
 * attempts in the morning window — so a bad first read at 08:00 (1 Dec: 53 of 206) is redone by the system, not by a
 * person uploading a file. After the last attempt the watchdog says the day is missing.
 */
export function fetchAction(job: Pick<FetchJob, 'date' | 'phase' | 'steps' | 'error' | 'result' | 'finished_at' | 'started_at' | 'tries'> | null, date: string, now: Date): 'new' | 'step' | 'retry' | 'skip' {
  if (!job || job.date !== date) return 'new';
  const tries = job.tries ?? 1;
  const since = (iso: string | null | undefined) => (iso ? (now.getTime() - Date.parse(iso)) / 60_000 : Infinity);
  if (job.phase === 'done') {
    if (job.result?.saved) return 'skip';
    return tries < MAX_TRIES && since(job.finished_at) >= RETRY_AFTER_MIN ? 'retry' : 'skip';
  }
  if (job.error && job.steps >= 20) return tries < MAX_TRIES && since(job.started_at) >= RETRY_AFTER_MIN ? 'retry' : 'skip';
  return 'step';
}
