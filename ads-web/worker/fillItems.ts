// Bills stored without items because their letter sizes (L, 4XL, FE) weren't read before 25 Dec 2026 (p365.ts parseItems).
// Reads each one again from Page365 (GET only) and fills `items` + `units`, then the day's pieces. Money, cost, campaign
// credit and page are never touched. December only (Benz 2026-12-25): earlier months stay as they are.
import { parseItems, type OrderItem } from './p365.ts';
import { toUploaded, bkkDay, type DetailOrder } from './p365Fetch.ts';

export const FILL_FROM = '2026-12-01', FILL_TO = '2026-12-31';
type Get = <T>(path: string) => Promise<T>;
export interface FilledBill { order_no: string; date: string; total: number; units: number; items: OrderItem[]; why: string | null; codes?: string[] }

/** One step of ≤ `max` bills after `after` (two reads each). Saves only with `apply`; call again with `next` until it is null. */
export async function fillItems(db: D1Database, get: Get, { apply = false, after = '', max = 15 } = {}): Promise<{ bills: FilledBill[]; next: string | null; saved: number }> {
  const { results } = await db.prepare(`SELECT order_no, date, total FROM p365_orders
    WHERE items = '[]' AND date BETWEEN ? AND ? AND order_no > ? ORDER BY order_no LIMIT ?`).bind(FILL_FROM, FILL_TO, after, max).all<{ order_no: string; date: string; total: number }>();
  const bills: FilledBill[] = [];
  for (const o of results) {
    const no = (why: string, codes?: string[]) => bills.push({ ...o, units: 0, items: [], why, codes });
    const list = await get<{ orders?: { id: number; no: number; created_at: string }[] }>(`orders.json?page=1&search=${o.order_no}`);
    const hit = (list?.orders ?? []).find((x) => String(x.no) === o.order_no && bkkDay(x.created_at) === o.date);
    if (!hit) { no('ไม่พบบิลใน Page365'); continue; }
    const d = await get<DetailOrder>(`orders/${hit.id}.json`);
    if (Math.abs(Number(d.total) - o.total) > 0.01) { no(`ยอดใน Page365 เป็น ${Number(d.total)}`); continue; }
    const items = parseItems(toUploaded(d).item_detail);
    const units = items.reduce((n, it) => n + it.qty, 0);
    // All lines or none: a half-read bill would look complete.
    if (!items.length || items.length !== (d.items ?? []).length) { no('อ่านรหัสสินค้าไม่ครบ', (d.items ?? []).map((it) => it.variant?.code ?? '-')); continue; }
    bills.push({ ...o, units, items, why: null });
  }
  const ok = bills.filter((b) => !b.why);
  if (apply && ok.length) {
    await db.batch([
      ...ok.map((b) => db.prepare("UPDATE p365_orders SET items = ?, units = ? WHERE order_no = ? AND date = ? AND items = '[]'").bind(JSON.stringify(b.items), b.units, b.order_no, b.date)),
      ...[...new Set(ok.map((b) => b.date))].map((date) => db.prepare('UPDATE actual_sales SET pieces = (SELECT SUM(units) FROM p365_orders WHERE date = ?1) WHERE date = ?1').bind(date)),
    ]);
  }
  return { bills, next: results.length === max ? results[results.length - 1].order_no : null, saved: apply ? ok.length : 0 };
}
