// Closing a bill case (Max work order 2026-12-01, PR #54: "เมื่อเสร็จให้เขียนว่าปัญหานี้ถูกจัดการแล้ว").
// The Discord post in the order-problems channel came from a webhook and can't be edited, so a close is a new short
// reply in that channel ("✅ บิล #N จัดการแล้ว — โดย … : …", nobody tagged) plus a row in `case_done` saying who did what.
// อูนิ calls POST /webhook/uni/case-done with the same Authorization value we send it cases with (UNI_CASE_WEBHOOK_KEY),
// body {bill_no, action, by?}. People can close one from the Log tab (POST /api/order-notes/case-done).
// Only the bill number, who and what are kept — no customer name or address.

export interface CaseDone { id: number; at: string; bill_no: number; by: string; action: string }

const clip = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The checked input, or why not. */
export function readClose(b: unknown, defaultBy: string): { bill_no: number; by: string; action: string } | { error: string } {
  const o = (b ?? {}) as Record<string, unknown>;
  const bill_no = Number(String(o.bill_no ?? '').replace(/^#/, ''));
  if (!Number.isInteger(bill_no) || bill_no <= 0) return { error: 'bill_no ต้องเป็นเลขบิล' };
  const action = clip(o.action, 300);
  if (!action) return { error: 'action ต้องบอกว่าทำอะไรไป' };
  return { bill_no, by: clip(o.by, 40) || defaultBy, action };
}

export function closeLine(c: Pick<CaseDone, 'bill_no' | 'by' | 'action'>): string {
  return `✅ บิล #${c.bill_no} จัดการแล้ว — โดย ${c.by}: ${c.action}`;
}

export async function closeCase(db: D1Database, c: { bill_no: number; by: string; action: string }, post: (text: string) => Promise<void>, now = new Date()): Promise<CaseDone> {
  const at = now.toISOString();
  const r = await db.prepare('INSERT INTO case_done (at, bill_no, by, action) VALUES (?, ?, ?, ?)').bind(at, c.bill_no, c.by, c.action).run();
  await post(closeLine(c)).catch((err) => console.error('case done post', err));
  return { id: Number(r.meta?.last_row_id ?? 0), at, ...c };
}

export async function recentClosed(db: D1Database, limit = 30): Promise<CaseDone[]> {
  return (await db.prepare('SELECT id, at, bill_no, by, action FROM case_done ORDER BY at DESC LIMIT ?').bind(limit).all<CaseDone>()).results;
}

/** Same value as the one sent to อูนิ; compared without early exit. */
export function keyMatches(given: string | null, key: string | undefined): boolean {
  if (!key || !given) return false;
  let diff = given.length ^ key.length;
  for (let i = 0; i < Math.max(given.length, key.length); i++) diff |= (given.charCodeAt(i) || 0) ^ (key.charCodeAt(i) || 0);
  return diff === 0;
}
