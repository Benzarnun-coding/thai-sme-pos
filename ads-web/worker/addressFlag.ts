// "⛔ขาดตำบล PK-0674 สมชาย": a bill whose address has no ตำบล/แขวง (or no อำเภอ/เขต) carries the mark in front of
// its name (Benz 21 Dec, from Max: "ขาด อำเภอ หรือ ตำบล บิลจะไม่อ่าน ไม่คีย์"). Page365 lets such a bill be sent — of
// 20 bills the system asked a ตำบล for 10–21 Dec, 17 reached "paid" with it still blank — so the name is what stops a
// person: it shows in Page365's bill list and goes on to the carrier's file. The fill puts it on; once the address is
// complete (the customer answered, or a person typed it into Page365) `flagStep` takes it off. Live from the start
// (Benz 21 Dec: "ขึ้นระบบจริงเลย"). Kept in meta_capi `addr_flag:<no>` = {id, at, checked} (bill and times only).

import { audit } from './db.ts';
import { call, type P365Env, type P365Order } from './p365fill.ts';

type Place = { subdistrict?: string | null; district?: string | null } | null | undefined;

const FLAG_RE = /^⛔\S*\s+/;
/** A bill already in these stages is past the point where the name matters: its record is dropped. */
const OPEN = new Set(['draft', 'unpaid', 'transferred', 'paid']);
const KEEP_MS = 7 * 86_400_000;

/** The mark an address needs: no อำเภอ/เขต → ⛔ขาดอำเภอ, else no ตำบล/แขวง → ⛔ขาดตำบล, else none. */
export function addressFlag(s: Place): string {
  if (!(s?.district ?? '').trim()) return '⛔ขาดอำเภอ';
  if (!(s?.subdistrict ?? '').trim()) return '⛔ขาดตำบล';
  return '';
}

/** The name with any ⛔ mark (and the "PK-1234 " prefix) taken off. */
export function bareName(name: string): string {
  return name.replace(FLAG_RE, '').replace(/^[A-Z]{1,3}-\d{4}\s+/, '').trim();
}

/** The name with the mark this address needs (old mark replaced, none when complete). */
export function flagName(name: string, s: Place): string {
  const rest = name.replace(FLAG_RE, '').trim();
  const f = addressFlag(s);
  return f ? `${f} ${rest}` : rest;
}

/** A bill filled with a mark: watched until its address is complete. */
export async function rememberFlag(db: D1Database, o: Pick<P365Order, 'id' | 'no' | 'customer_name'>): Promise<void> {
  if (!FLAG_RE.test(o.customer_name ?? '')) return;
  const now = new Date().toISOString();
  await db.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(`addr_flag:${o.no}`, JSON.stringify({ id: o.id, at: now, checked: now })).run();
}

interface Watched { key: string; id: number; at: string; checked: string }

/**
 * A few marked bills per sweep, the longest unchecked first: address complete now → mark off (items and total read
 * back unchanged); a person took the mark off, the bill went on to shipping, was deleted, or a week passed → no longer
 * watched. Returns the bills whose mark came off.
 */
export async function flagStep(env: P365Env & { DB: D1Database }, limit = 2): Promise<number[]> {
  const { results } = await env.DB.prepare("SELECT key, value FROM meta_capi WHERE key LIKE 'addr_flag:%'").all<{ key: string; value: string }>();
  const rows: Watched[] = [];
  for (const r of results) { try { rows.push({ key: r.key, ...JSON.parse(r.value) }); } catch { /* skip */ } }
  rows.sort((a, b) => a.checked.localeCompare(b.checked));
  const cleared: number[] = [];
  const drop = (w: Watched) => env.DB.prepare('DELETE FROM meta_capi WHERE key = ?').bind(w.key).run();
  for (const w of rows.slice(0, limit)) {
    const no = Number(w.key.split(':')[1]);
    const o = await call<P365Order>(env, `orders/${w.id}.json`).catch(() => null);
    if (!o || o.no !== no || !OPEN.has(o.stage) || !FLAG_RE.test(o.customer_name ?? '')) { await drop(w); continue; }
    const name = flagName(o.customer_name ?? '', o.structural_address);
    if (name === o.customer_name) {
      if (Date.now() - Date.parse(w.at) > KEEP_MS) await drop(w);
      else await env.DB.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(w.key, JSON.stringify({ id: w.id, at: w.at, checked: new Date().toISOString() })).run();
      continue;
    }
    const items = o.items.map((i) => ({ id: i.id, name: i.name, note: i.note, price: i.price, quantity: i.quantity, product_id: i.variant?.id ?? null }));
    await call(env, `orders/${o.id}.json`, { method: 'PUT', body: { order: { stage: o.stage, customer_name: name }, order_items: items } });
    const back = await call<P365Order>(env, `orders/${o.id}.json`);
    const key = (x: P365Order) => x.items.map((i) => `${i.variant?.code}×${i.quantity}@${i.price}`).sort().join(',');
    const ok = back.customer_name === name && key(back) === key(o) && Number(back.total) === Number(o.total);
    await audit(env.DB, 'อัตโนมัติ', 'bill.flag', String(no), { from: (o.customer_name ?? '').match(FLAG_RE)?.[0].trim(), to: name.match(FLAG_RE)?.[0].trim() ?? null, ok }).catch(() => null);
    if (!addressFlag(back.structural_address) || !ok) await drop(w);
    if (ok && !FLAG_RE.test(name)) cleared.push(no);
  }
  return cleared;
}
