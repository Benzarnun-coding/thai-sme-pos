// One bill's promo discount typed wrong or forgotten in Page365 (Benz 2026-12-25: #41425 and #41434 went out at 1,157
// instead of 599). Shows the bill and what its total would become; writes only with `apply`, one bill at a time, on the
// owner's request — never from a schedule. Only the discount changes: the stage, items, shipping, name and address are
// sent back or left as they are, and the bill is read back afterwards. A shipped, voided or expired bill is refused.
import { P365Error, type P365Order } from './p365fill.ts';

type Call = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;
const OPEN = new Set(['draft', 'unpaid', 'transferred', 'paid']);
export interface DiscountChange {
  order_no: string; stage: string; customer_name: string | null; cod: boolean; shipping: number; items: string[];
  before: { total: number; discount: number }; after: { total: number; discount: number }; why: string | null; saved: boolean;
  contact: ReturnType<typeof contact>;
}

const lines = (o: P365Order) => o.items.map((i) => `${i.variant?.code ?? i.name}×${i.quantity}@${Number(i.price)}`).sort();
/** Everything that must be the same after the write. */
const FIELDS = ['stage', 'cod', 'shipping_cost', 'customer_name', 'customer_phone', 'customer_address', 'structural_address', 'items'] as const;
const value = (o: P365Order, f: (typeof FIELDS)[number]) => {
  if (f === 'items') return lines(o).join(',');
  if (f === 'shipping_cost') return String(Number(o.shipping_cost ?? 0));
  if (f === 'structural_address') { const a = o.structural_address; return a ? [a.street, a.subdistrict, a.district, a.province, a.postal_code].map((x) => x ?? '').join('|') : ''; }
  return String(o[f] ?? '');
};
/** Whether the parcel can still be addressed, without showing the customer's details. */
const contact = (o: P365Order) => {
  const a = o.structural_address, text = o.customer_address ?? '';
  const parts = [a?.street, a?.subdistrict, a?.district, a?.province, a?.postal_code];
  return { phone_digits: (o.customer_phone ?? '').replace(/\D/g, '').length, address_length: text.length, structural: parts.map((x) => (x ?? '').length), in_address: parts.map((x) => !!x && text.includes(x)) };
};

/** `from` = the total the person saw; a bill changed since then isn't written. */
export async function setBillTotal(call: Call, no: string, to: number, { apply = false, from = null as number | null } = {}): Promise<DiscountChange | null> {
  const list = await call<{ orders?: { id: number; no: number }[] }>(`orders.json?page=1&search=${no}`);
  const hit = (list?.orders ?? []).find((x) => String(x.no) === no);
  if (!hit) return null;
  const o = await call<P365Order>(`orders/${hit.id}.json`);
  const goods = o.items.reduce((s, i) => s + Number(i.price) * i.quantity, 0);
  const shipping = Number(o.shipping_cost ?? 0), total = Number(o.total), discount = goods + shipping - to;
  const out: DiscountChange = {
    order_no: no, stage: o.stage, customer_name: o.customer_name, cod: o.cod, shipping, items: lines(o),
    before: { total, discount: Number(o.discount ?? 0) }, after: { total: to, discount }, why: null, saved: false, contact: contact(o),
  };
  const stop = (why: string) => ({ ...out, why });
  if (!OPEN.has(o.stage)) return stop(`บิลอยู่ขั้น "${o.stage}" แล้ว — แก้ไม่ได้`);
  if (Math.abs(goods + shipping - out.before.discount - total) > 0.5) return stop('ยอดในบิลไม่เท่ากับ สินค้า + ค่าส่ง − ส่วนลด — แก้เองใน Page365');
  if (o.items.some((i) => !i.variant?.id)) return stop('มีสินค้าที่อ่านรหัสไม่ได้ — แก้เองใน Page365');
  if (!(to > 0) || discount < 0) return stop('ยอดใหม่ต้องมากกว่า 0 และไม่เกินสินค้า + ค่าส่ง');
  if (to === total) return stop('ยอดในบิลเท่านี้อยู่แล้ว');
  if (!apply) return out;
  if (from !== total) return stop(`ยอดในบิลตอนนี้ ${total} ไม่ใช่ ${from} — ดูใหม่ก่อน`);
  const items = o.items.map((i) => ({ id: i.id, name: i.name, note: i.note, price: i.price, quantity: i.quantity, product_id: i.variant!.id }));
  await call(`orders/${o.id}.json`, { method: 'PUT', body: { order: { stage: o.stage, discount }, order_items: items } });
  const back = await call<P365Order>(`orders/${o.id}.json`);
  const moved = FIELDS.filter((f) => value(back, f) !== value(o, f));
  if (Number(back.total) !== to || moved.length) {
    throw new P365Error(`บันทึกแล้วแต่อ่านกลับไม่ตรง: บิล #${no} ยอด ${back.total} ขั้น ${back.stage}${moved.length ? ` ช่องที่เปลี่ยน: ${moved.join(', ')}` : ''} — เปิดดูใน Page365`, 'check');
  }
  return { ...out, saved: true };
}
