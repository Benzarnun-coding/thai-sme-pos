// Two Facebook pages, one Page365 shop (Benz 2026-12-23): which page each bill belongs to.
//
//   main    – the bill carries a Messenger customer id (customer_fbid). Only the main page is connected to Page365,
//             so that id can only come from there.
//   second  – only when a person says so on /catalog/sales. Page365 has nothing on a bill that names page two.
//   unknown – no customer id: page two's bills look like this, and so do the ones admins type by hand. Never guessed.
//
// With the switch on, only main-page bills are credited to the main account's ads and feed the rules, the goal and the
// Meta purchases. With it off every bill reads as main, i.e. everything works as it did before. Pages are recorded on
// every fetch either way.

export type ShopPage = 'main' | 'second' | 'unknown';
export const PAGES: ShopPage[] = ['main', 'second', 'unknown'];
export const PAGE_LABEL: Record<ShopPage, string> = { main: 'เพจหลัก', second: 'เพจสอง', unknown: 'ไม่ทราบเพจ' };

export const SPLIT_KEY = 'page_split';
/** Bills before this day count as the main page's (nobody sorted them). */
export const SPLIT_SINCE = '2026-12-15';
export interface SplitState { on: boolean; since: string }

export async function loadSplit(db: D1Database): Promise<SplitState> {
  const r = await db.prepare('SELECT value FROM meta_capi WHERE key = ?').bind(SPLIT_KEY).first<{ value: string }>();
  return { on: r?.value === 'on', since: SPLIT_SINCE };
}
export async function setSplit(db: D1Database, on: boolean): Promise<SplitState> {
  await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(SPLIT_KEY, on ? 'on' : 'off').run();
  return { on, since: SPLIT_SINCE };
}

/** The page of a bill as Page365 returns it. */
export const pageOfBill = (d: { customer_fbid?: string | null }): 'main' | 'unknown' => (d.customer_fbid ? 'main' : 'unknown');

/** The page a stored bill counts under: a person's choice, else what the bill showed, else unknown. */
export function effectivePage(split: SplitState, date: string, row: { auto_page?: string | null; manual_page?: string | null } | null | undefined): ShopPage {
  if (!split.on || date < split.since) return 'main';
  const p = row?.manual_page ?? row?.auto_page;
  return p === 'main' || p === 'second' ? p : 'unknown';
}

export const isMain = (o: { page?: ShopPage }) => (o.page ?? 'main') === 'main';

/** SQL for the same rule, for queries that add bills up in the database (p365_orders o LEFT JOIN p365_order_pages p). */
export const PAGE_JOIN = 'LEFT JOIN p365_order_pages p ON p.order_no = o.order_no AND p.date = o.date';
export const pageSql = (since: string) => `CASE WHEN o.date < '${since}' THEN 'main' WHEN COALESCE(p.manual_page, p.auto_page) IN ('main', 'second') THEN COALESCE(p.manual_page, p.auto_page) ELSE 'unknown' END`;

export interface BillPage { order_no: string; date: string; page: 'main' | 'unknown'; opener: string | null }

/** What the bills showed. A person's choice (manual_page) is never touched. */
export async function savePages(db: D1Database, rows: BillPage[]): Promise<void> {
  if (!rows.length) return;
  await db.prepare(`INSERT INTO p365_order_pages (order_no, date, auto_page, opener, updated_at)
    SELECT value->>'order_no', value->>'date', value->>'page', value->>'opener', ?1 FROM json_each(?2) WHERE true
    ON CONFLICT(order_no, date) DO UPDATE SET auto_page = excluded.auto_page, opener = COALESCE(excluded.opener, opener), updated_at = excluded.updated_at`)
    .bind(new Date().toISOString(), JSON.stringify(rows)).run();
}

/** A person's choice for one bill; null takes it back. Returns the bill, or null when it isn't in the books. */
export async function choosePage(db: D1Database, order_no: string, page: ShopPage | null, by: string): Promise<{ order_no: string; date: string; total: number } | null> {
  const o = await db.prepare('SELECT order_no, date, total FROM p365_orders WHERE order_no = ?').bind(order_no).first<{ order_no: string; date: string; total: number }>();
  if (!o) return null;
  const at = new Date().toISOString();
  await db.prepare(`INSERT INTO p365_order_pages (order_no, date, manual_page, manual_by, manual_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
    ON CONFLICT(order_no, date) DO UPDATE SET manual_page = excluded.manual_page, manual_by = excluded.manual_by, manual_at = excluded.manual_at, updated_at = excluded.updated_at`)
    .bind(order_no, o.date, page, page ? by : null, at).run();
  return o;
}

export interface PageBill { order_no: string; date: string; created_at: string; total: number; units: number; items: string; opener: string | null; auto_page: string | null; manual_page: string | null; manual_by: string | null }

/** Bills a person may want to sort: the ones without a page, and the ones already chosen by hand (autoBy: see recordKnownMain, not written yet before the switch is first turned on). */
export async function pageBills(db: D1Database, from: string, to: string, autoBy: string): Promise<PageBill[]> {
  const { results } = await db.prepare(`SELECT o.order_no, o.date, o.created_at, o.total, o.units, o.items, p.opener, p.auto_page, p.manual_page, p.manual_by
    FROM p365_orders o ${PAGE_JOIN} LEFT JOIN p365_uploads u ON u.date = o.date
    WHERE o.date BETWEEN ?1 AND ?2 AND o.date >= ?3 AND (p.manual_page IS NOT NULL OR p.auto_page = 'unknown'
      OR (p.auto_page IS NULL AND NOT (u.uploaded_by = ?4 AND o.name_hash IS NOT NULL)))
    ORDER BY o.created_at DESC LIMIT 300`).bind(from, to, SPLIT_SINCE, autoBy).all<PageBill>();
  return results.map((r) => ({ ...r, items: (JSON.parse(r.items || '[]') as { sku: string; name: string; qty: number }[]).map((i) => `${i.name || i.sku} ×${i.qty}`).join(', ').slice(0, 160) }));
}

// ---- bills stored before pages were recorded, or uploaded as a file ----

/**
 * Days the system fetched itself: it only ever stores a name hash for a bill that had a Messenger customer id
 * (p365Fetch.ts), so those bills are the main page's. Files a person uploaded don't qualify (every bill has a name).
 */
export async function recordKnownMain(db: D1Database, autoBy: string): Promise<number> {
  const r = await db.prepare(`INSERT INTO p365_order_pages (order_no, date, auto_page, updated_at)
    SELECT o.order_no, o.date, 'main', ?1 FROM p365_orders o JOIN p365_uploads u ON u.date = o.date AND u.uploaded_by = ?2 ${PAGE_JOIN}
    WHERE o.date >= ?3 AND o.name_hash IS NOT NULL AND p.auto_page IS NULL
    ON CONFLICT(order_no, date) DO UPDATE SET auto_page = excluded.auto_page, updated_at = excluded.updated_at`).bind(new Date().toISOString(), autoBy, SPLIT_SINCE).run();
  return r.meta.changes ?? 0;
}

const FILL_KEY = 'page_split_fill';
const FILL_MAX_PAGES = 120;
interface FillJob { page: number; ids: [string, number][]; started_at: string }
interface ListBill { id: number; no: number; created_at: string }
type Get = <T>(path: string) => Promise<T>;
const bkkDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);

/**
 * Reads the page and opener of bills that have none yet (reads Page365 only): walks the bill list, newest first, for
 * their ids, then reads each bill. One step stays within `budget` requests; call again until `left` is 0.
 */
export async function fillPages(db: D1Database, get: Get, autoBy: string, budget = 35): Promise<{ left: number; read: number; dates: string[] }> {
  await recordKnownMain(db, autoBy);
  const { results } = await db.prepare(`SELECT o.order_no, o.date FROM p365_orders o ${PAGE_JOIN}
    WHERE o.date >= ?1 AND (p.auto_page IS NULL OR (p.auto_page = 'unknown' AND p.opener IS NULL)) ORDER BY o.date DESC`).bind(SPLIT_SINCE).all<{ order_no: string; date: string }>();
  if (!results.length) { await db.prepare('DELETE FROM meta_capi WHERE key = ?').bind(FILL_KEY).run(); return { left: 0, read: 0, dates: [] }; }
  const saved = await db.prepare('SELECT value FROM meta_capi WHERE key = ?').bind(FILL_KEY).first<{ value: string }>();
  let job: FillJob = saved ? JSON.parse(saved.value) : { page: 1, ids: [], started_at: new Date().toISOString() };
  // Bills opened meanwhile shift the list; a walk older than an hour starts over.
  if (Date.now() - Date.parse(job.started_at) > 3_600_000) job = { page: 1, ids: [], started_at: new Date().toISOString() };
  const want = new Map(results.map((r) => [`${r.order_no}|${r.date}`, r]));
  const have = new Map(job.ids);
  for (const k of have.keys()) if (!want.has(k)) have.delete(k);
  const oldest = results[results.length - 1].date;
  const rows: BillPage[] = [];
  let used = 0, end = job.page > FILL_MAX_PAGES;
  while (used < budget && !end && have.size < want.size) {
    const { orders = [] } = await get<{ orders?: ListBill[] }>(`orders.json?page=${job.page}`);
    used++; job.page++;
    for (const o of orders) { const k = `${o.no}|${bkkDay(o.created_at)}`; if (want.has(k)) have.set(k, o.id); }
    end = !orders.length || orders.every((o) => bkkDay(o.created_at) < oldest) || job.page > FILL_MAX_PAGES;
  }
  for (const [k, id] of [...have]) {
    if (used >= budget) break;
    const w = want.get(k)!;
    const d = await get<{ customer_fbid?: string | null; user?: { name?: string | null } | null } | null>(`orders/${id}.json`);
    used++;
    have.delete(k); want.delete(k);
    rows.push({ order_no: w.order_no, date: w.date, page: d ? pageOfBill(d) : 'unknown', opener: d?.user?.name?.trim() || '-' });
  }
  // The whole list was read and these weren't on it (deleted in Page365): unknown, and not asked for again.
  if (end) for (const [k, w] of [...want]) if (!have.has(k)) { rows.push({ ...w, page: 'unknown', opener: '-' }); want.delete(k); }
  await savePages(db, rows);
  if (want.size) await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(FILL_KEY, JSON.stringify({ ...job, ids: [...have] })).run();
  else await db.prepare('DELETE FROM meta_capi WHERE key = ?').bind(FILL_KEY).run();
  return { left: want.size, read: rows.length, dates: [...new Set(rows.map((r) => r.date))].sort() };
}

// ---- page two's ad spend: read only ----
// Deliberately not a MetaClient: this file has one GET and no way to change anything in that account.

export interface SecondSpendEnv { DB: D1Database; META_ACCESS_TOKEN?: string; META_AD_ACCOUNT_ID_2?: string; META_API_VERSION?: string; DEV_MOCK_META?: string }
export interface SecondSpend { rows: { date: string; spend: number }[] | null; error: string | null }

const TOO_OLD_MS = 30 * 60_000;

async function readInsights(env: SecondSpendEnv, params: Record<string, string>): Promise<{ date_start: string; spend: string }[]> {
  const url = new URL(`https://graph.facebook.com/${env.META_API_VERSION ?? 'v21.0'}/${env.META_AD_ACCOUNT_ID_2}/insights`);
  for (const [k, v] of Object.entries({ level: 'account', fields: 'spend', limit: '100', ...params, access_token: env.META_ACCESS_TOKEN! })) url.searchParams.set(k, v);
  const res = await fetch(url);
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || body.error || !Array.isArray(body.data)) throw new Error(body.error?.message ?? `Meta ${res.status}`);
  return body.data;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Page two's spend per day. Every day of the range is in `rows` when it could be read (a day without ads is a real 0);
 * otherwise rows is null and `error` says why: never a 0 that only means "couldn't read". The daily rows are checked
 * against Meta's own total for the range, because its daily report has come back almost empty before (metadata.ts).
 */
export async function secondPageSpend(env: SecondSpendEnv, from: string, to: string): Promise<SecondSpend> {
  if (from > to) return { rows: [], error: null };
  if (env.DEV_MOCK_META === 'true') return { rows: null, error: 'โหมดทดลอง ไม่มีบัญชีแอดเพจสอง' };
  if (!env.META_ACCESS_TOKEN || !env.META_AD_ACCOUNT_ID_2) return { rows: null, error: 'ยังไม่ได้ตั้งบัญชีแอดเพจสอง' };
  const key = `page2spend:${from}:${to}`;
  const old = await env.DB.prepare('SELECT fetched_at, data FROM meta_cache WHERE key = ?').bind(key).first<{ fetched_at: string; data: string }>();
  if (old && Date.now() - Date.parse(old.fetched_at) < TOO_OLD_MS) return { rows: JSON.parse(old.data), error: null };
  try {
    const range = JSON.stringify({ since: from, until: to });
    const [daily, whole] = await Promise.all([readInsights(env, { time_range: range, time_increment: '1' }), readInsights(env, { time_range: range })]);
    const by = new Map<string, number>();
    for (const r of daily) by.set(r.date_start, (by.get(r.date_start) ?? 0) + (Number(r.spend) || 0));
    const sum = [...by.values()].reduce((a, b) => a + b, 0), total = whole.reduce((a, r) => a + (Number(r.spend) || 0), 0);
    if (Math.abs(sum - total) > Math.max(1, total * 0.01)) throw new Error(`Meta ส่งยอดรายวันไม่ครบ (${Math.round(sum)} จาก ${Math.round(total)} บาท)`);
    const rows: { date: string; spend: number }[] = [];
    for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) { const date = new Date(t).toISOString().slice(0, 10); rows.push({ date, spend: round2(by.get(date) ?? 0) }); }
    await env.DB.prepare('INSERT INTO meta_cache (key, fetched_at, data) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET fetched_at = excluded.fetched_at, data = excluded.data').bind(key, new Date().toISOString(), JSON.stringify(rows)).run();
    return { rows, error: null };
  } catch (err: any) {
    return { rows: null, error: String(err?.message ?? err).slice(0, 200) };
  }
}
