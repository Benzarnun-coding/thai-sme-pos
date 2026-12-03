// A Page365 bill an admin has said not to count. Sales, profit, the goal and campaign ROAS
// all read p365_orders, so the row is deleted there, and the next upload or fetch skips it.
// The bill is not voided in Page365, and taking it off this list does not put the row back.

export interface Exclusion {
  order_no: string;
  reason: string;
  created_by: string;
  created_at: string;
}

export interface DaySnapshot { orders: number; pieces: number; revenue: number }

/** Shown on the day's actual_sales row after a stored bill is removed. */
export const EXCLUSION_NOTE = 'มีบิลที่ตั้งว่าไม่นับ — ยอดนี้ไม่รวมบิลนั้น';

/** Page365 export numbers sometimes arrive as "36649.0" or "#36649". */
export function parseOrderNo(raw: unknown): string | null {
  const no = String(raw ?? '').replace(/^#/, '').replace(/\.0+$/, '').trim();
  return /^\d{1,12}$/.test(no) ? no : null;
}

export function readExclusion(input: unknown): { order_no: string; reason: string } | { error: string } {
  const o = (input ?? {}) as { order_no?: unknown; reason?: unknown };
  const order_no = parseOrderNo(o.order_no);
  if (!order_no) return { error: 'เลขบิลต้องเป็นตัวเลข' };
  const reason = String(o.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (reason.length < 3) return { error: 'ต้องบอกเหตุผลสั้นๆ ว่าทำไมไม่นับ' };
  return { order_no, reason };
}

/** Split a file or a fetch into bills to save and bills on the exclusion list. */
export function partitionExcluded<T extends { order_no: string }>(orders: T[], excluded: Set<string>): { keep: T[]; dropped: T[] } {
  const keep: T[] = [];
  const dropped: T[] = [];
  for (const o of orders) (excluded.has(o.order_no) ? dropped : keep).push(o);
  return { keep, dropped };
}

export async function listExclusions(db: D1Database): Promise<Exclusion[]> {
  const { results } = await db.prepare('SELECT order_no, reason, created_by, created_at FROM p365_exclusions ORDER BY created_at DESC').all<Exclusion>();
  return results;
}

export async function exclusionSet(db: D1Database): Promise<Set<string>> {
  const { results } = await db.prepare('SELECT order_no FROM p365_exclusions').all<{ order_no: string }>();
  return new Set(results.map((r) => r.order_no));
}

/** Rewrite the day's stored totals from the bills still in p365_orders. No row yet → nothing to update. */
export async function refreshDayTotals(db: D1Database, date: string, by: string, now = new Date().toISOString()): Promise<DaySnapshot> {
  const row = await db.prepare(
    'SELECT COUNT(*) AS orders, COALESCE(SUM(units), 0) AS pieces, COALESCE(SUM(total), 0) AS revenue FROM p365_orders WHERE date = ?',
  ).bind(date).first<{ orders: number; pieces: number; revenue: number }>();
  const snap: DaySnapshot = {
    orders: Number(row?.orders ?? 0),
    pieces: Number(row?.pieces ?? 0),
    revenue: Math.round(Number(row?.revenue ?? 0) * 100) / 100,
  };
  await db.prepare(
    'UPDATE actual_sales SET orders = ?2, pieces = ?3, revenue = ?4, note = ?5, updated_by = ?6, updated_at = ?7 WHERE date = ?1',
  ).bind(date, snap.orders, snap.pieces, snap.revenue, EXCLUSION_NOTE, by, now).run();
  await db.prepare('UPDATE p365_uploads SET orders = ?2 WHERE date = ?1').bind(date, snap.orders).run();
  return snap;
}

/**
 * Remember the bill and, if it is already stored, drop that one row and recompute the day.
 * Other bills, including one with the same total, stay.
 */
export async function addExclusion(db: D1Database, order_no: string, reason: string, by: string): Promise<{ order_no: string; date: string | null; removed: boolean; snapshot: DaySnapshot | null }> {
  const now = new Date().toISOString();
  const existing = await db.prepare('SELECT date FROM p365_orders WHERE order_no = ?').bind(order_no).first<{ date: string }>();
  await db.prepare(
    `INSERT INTO p365_exclusions (order_no, reason, created_by, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(order_no) DO UPDATE SET reason = excluded.reason, created_by = excluded.created_by, created_at = excluded.created_at`,
  ).bind(order_no, reason, by, now).run();
  if (!existing) return { order_no, date: null, removed: false, snapshot: null };
  await db.prepare('DELETE FROM p365_orders WHERE order_no = ?').bind(order_no).run();
  return { order_no, date: existing.date, removed: true, snapshot: await refreshDayTotals(db, existing.date, by, now) };
}

/** Stop skipping this bill. Does not put a deleted row back; the next upload or fetch of that day can. */
export async function removeExclusion(db: D1Database, order_no: string): Promise<boolean> {
  const r = await db.prepare('DELETE FROM p365_exclusions WHERE order_no = ?').bind(order_no).run();
  return (r.meta?.changes ?? 0) > 0;
}
