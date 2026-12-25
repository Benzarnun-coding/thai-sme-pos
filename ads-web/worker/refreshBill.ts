// One bill already in the books whose amount changed in Page365 afterwards (Benz 2026-12-25: #39640 was read with only
// its 50 shipping, 299 later). Reads it again (GET only) and shows before → after; saves only with `apply`. The customer,
// campaign credit and page stay, and no other bill of the day is touched.
import { normaliseOrders, type StoredOrder } from './p365.ts';
import { bkkDay, newJob, step } from './p365Fetch.ts';

type Get = <T>(path: string) => Promise<T>;
export type BillNumbers = Pick<StoredOrder, 'total' | 'subtotal' | 'discount' | 'shipping' | 'cost' | 'payment' | 'paid_at' | 'units' | 'items'>;
export interface Refreshed { order_no: string; date: string; before: BillNumbers; after: BillNumbers | null; why: string | null; saved: boolean }

const pick = (o: BillNumbers): BillNumbers => ({ total: o.total, subtotal: o.subtotal, discount: o.discount, shipping: o.shipping, cost: o.cost, payment: o.payment, paid_at: o.paid_at, units: o.units, items: o.items });

export async function refreshBill(db: D1Database, get: Get, no: string, { apply = false } = {}): Promise<Refreshed | null> {
  const row = await db.prepare('SELECT * FROM p365_orders WHERE order_no = ?').bind(no).first<any>();
  if (!row) return null;
  const base = { order_no: no, date: row.date as string, before: pick({ ...row, items: JSON.parse(row.items || '[]') }) };
  const stop = (why: string, after: BillNumbers | null = null): Refreshed => ({ ...base, after, why, saved: false });

  const list = await get<{ orders?: { id: number; no: number; created_at: string }[] }>(`orders.json?page=1&search=${no}`);
  const hit = (list?.orders ?? []).find((x) => String(x.no) === no && bkkDay(x.created_at) === base.date);
  if (!hit) return stop('ไม่พบบิลใน Page365');
  // Same reading as the daily fetch: the bill, then the costs of its products. The customer is already known here.
  const job = { ...newJob(base.date, true), phase: 'detail' as const, pending: [hit.id] };
  const none = async () => new Map<string, string>();
  const done = await step(job, { get, storedHashes: none, lookupHashes: none });
  if (done.error) return stop(done.error);
  const lines = done.orders[0]?.variants?.length ?? 0;
  const o = (await normaliseOrders(done.orders, '')).orders[0];
  if (!o) return stop(`Page365 ไม่นับเป็นยอดขายแล้ว${done.excluded[0] ? ` (${done.excluded[0].stage})` : ''}`);
  const after = pick(o);
  if (!o.items.length || o.items.length !== lines) return stop('อ่านรหัสสินค้าไม่ครบ', after);
  if (o.cost === null) return stop('ไม่รู้ทุนของสินค้าบางตัว', after);
  if (apply) {
    await db.batch([
      db.prepare('UPDATE p365_orders SET total = ?, subtotal = ?, discount = ?, shipping = ?, cost = ?, payment = ?, paid_at = ?, units = ?, items = ? WHERE order_no = ? AND date = ?')
        .bind(o.total, o.subtotal, o.discount, o.shipping, o.cost, o.payment, o.paid_at, o.units, JSON.stringify(o.items), no, base.date),
      db.prepare('UPDATE actual_sales SET (pieces, revenue) = (SELECT SUM(units), SUM(total) FROM p365_orders WHERE date = ?1) WHERE date = ?1').bind(base.date),
    ]);
  }
  return { ...base, after, why: null, saved: apply };
}
