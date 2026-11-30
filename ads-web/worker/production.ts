// /catalog/production — "สั่งผลิต" (idea #43, Moss): a tracking list of production orders for stock, each moved by hand
// through the steps spec → quote → sample → order (confirmed + deposit) → QC → done. Nothing here touches stock or costs.

import { BadRequest } from './validate.ts';

export const STAGES = ['spec', 'quote', 'sample', 'order', 'qc', 'done'] as const;
export type ProdStage = (typeof STAGES)[number];

export interface ProductionOrder {
  id: number; code: string; spec: string; moq: number | null; qty: number | null; factory: string;
  unit_price: number | null; extra_cost: number | null; lead_days: number | null; needs_sample: number;
  stage: ProdStage; deposit: number | null; note: string; created_by: string; created_at: string; updated_at: string;
}
export interface ProductionInput {
  code: string; spec: string; moq: number | null; qty: number | null; factory: string; unit_price: number | null;
  extra_cost: number | null; lead_days: number | null; needs_sample: boolean; stage: ProdStage; deposit: number | null; note: string;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function optNum(v: unknown, what: string, int = false): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e9 || (int && !Number.isInteger(v))) throw new BadRequest(`${what}: ต้องเป็นตัวเลขไม่ติดลบ${int ? ' (จำนวนเต็ม)' : ''}`);
  return v;
}

/** Checks a row from the page; throws BadRequest with a Thai message. */
export function validateProduction(input: any): ProductionInput {
  const code = text(input?.code, 40);
  if (!code) throw new BadRequest('ใส่รหัสสินค้า (เช่น 501/1)');
  const stage = input?.stage ?? 'spec';
  if (!STAGES.includes(stage)) throw new BadRequest('ขั้นตอนไม่ถูกต้อง');
  return {
    code, spec: text(input?.spec, 2000), moq: optNum(input?.moq, 'MOQ', true), qty: optNum(input?.qty, 'จำนวนที่สั่ง', true),
    factory: text(input?.factory, 100), unit_price: optNum(input?.unit_price, 'ราคาต่อหน่วย'), extra_cost: optNum(input?.extra_cost, 'ค่าใช้จ่ายแฝง'),
    lead_days: optNum(input?.lead_days, 'ระยะเวลาผลิต', true), needs_sample: input?.needs_sample !== false, stage, deposit: optNum(input?.deposit, 'มัดจำ'),
    note: text(input?.note, 2000),
  };
}

/** Money to pay for the order: qty × unit price + extra costs (null while either of qty / price is unknown). */
export function orderTotal(o: { qty: number | null; unit_price: number | null; extra_cost: number | null }): number | null {
  if (o.qty == null || o.unit_price == null) return null;
  return o.qty * o.unit_price + (o.extra_cost ?? 0);
}

export async function listProduction(db: D1Database): Promise<ProductionOrder[]> {
  const { results } = await db.prepare('SELECT * FROM production_orders ORDER BY (stage = \'done\'), updated_at DESC LIMIT 500').all<ProductionOrder>();
  return results;
}

export async function saveProduction(db: D1Database, by: string, id: number | null, p: ProductionInput): Promise<number> {
  const now = new Date().toISOString();
  const v = [p.code, p.spec, p.moq, p.qty, p.factory, p.unit_price, p.extra_cost, p.lead_days, p.needs_sample ? 1 : 0, p.stage, p.deposit, p.note];
  if (id === null) {
    const r = await db.prepare(`INSERT INTO production_orders (code, spec, moq, qty, factory, unit_price, extra_cost, lead_days, needs_sample, stage, deposit, note, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(...v, by, now, now).run();
    return Number(r.meta.last_row_id);
  }
  const r = await db.prepare(`UPDATE production_orders SET code = ?, spec = ?, moq = ?, qty = ?, factory = ?, unit_price = ?, extra_cost = ?, lead_days = ?, needs_sample = ?, stage = ?, deposit = ?, note = ?, updated_at = ? WHERE id = ?`)
    .bind(...v, now, id).run();
  if (!(r.meta.changes ?? 0)) throw new BadRequest('ไม่พบรายการนี้');
  return id;
}

export async function deleteProduction(db: D1Database, id: number): Promise<boolean> {
  const r = await db.prepare('DELETE FROM production_orders WHERE id = ?').bind(id).run();
  return (r.meta.changes ?? 0) > 0;
}
