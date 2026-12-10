// Meta's "Data Deletion Request Callback" (Benz 2026-12-10: "ถ้ามีคำขอลบข้อมูลอีก ให้ระบบจัดการเองเลย").
// When someone asks Facebook to delete what the app "Stat" holds about them, Meta POSTs a signed_request here
// (form field, "<sig>.<payload>", both base64url, HMAC-SHA256 with the app secret). We delete every row keyed by
// that id, keep a record without the id, and answer with a status URL + confirmation code as Meta requires.
// Meta sends the app-scoped id; the system stores page-scoped ids from chats, so most requests match nothing —
// that is still answered and recorded (the first one, 9 Dec, matched nothing either; file kept in Drive).

import { audit } from './db.ts';

export const DELETION_KEY = 'data_deletions';
/** Every table that keeps a customer's id. A new table with a psid column goes here the same day. */
export const PERSON_TABLES = ['ad_referrals', 'order_notes', 'chat_messages', 'meta_purchases', 'note_purchases', 'note_misses', 'service_cases'] as const;

export interface DeletionRecord { code: string; at: string; rows: number }

function b64urlBytes(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** The user id from a valid signed_request, else null. */
export async function parseSignedRequest(signed: string, secret: string): Promise<string | null> {
  const [sig, payload] = signed.split('.');
  if (!sig || !payload) return null;
  let data: any;
  try { data = JSON.parse(new TextDecoder().decode(b64urlBytes(payload))); } catch { return null; }
  if (String(data?.algorithm).toUpperCase() !== 'HMAC-SHA256') return null;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  let given: Uint8Array;
  try { given = b64urlBytes(sig); } catch { return null; }
  const ok = await crypto.subtle.verify('HMAC', key, given, new TextEncoder().encode(payload));
  return ok && data.user_id ? String(data.user_id) : null;
}

export async function deletePerson(db: D1Database, id: string): Promise<number> {
  let n = 0;
  for (const t of PERSON_TABLES) n += (await db.prepare(`DELETE FROM ${t} WHERE psid = ?`).bind(id).run()).meta?.changes ?? 0;
  return n;
}

async function load(db: D1Database): Promise<DeletionRecord[]> {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(DELETION_KEY).first<{ value: string }>();
  try { return row ? JSON.parse(row.value) : []; } catch { return []; }
}

export async function handleDeletionCallback(req: Request, db: D1Database, secret: string | undefined, origin: string): Promise<Response> {
  if (!secret) return new Response('META_APP_SECRET not set', { status: 503 });
  const form = await req.formData().catch(() => null);
  const signed = form?.get('signed_request');
  const id = typeof signed === 'string' ? await parseSignedRequest(signed, secret) : null;
  if (!id) return new Response('bad signed_request', { status: 400 });
  const rows = await deletePerson(db, id);
  const code = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  const rec: DeletionRecord = { code, at: new Date().toISOString(), rows };
  const list = [rec, ...(await load(db))].slice(0, 500);
  await db.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(DELETION_KEY, JSON.stringify(list)).run();
  await audit(db, 'meta', 'meta.data_deletion', code, { rows });
  return Response.json({ url: `${origin}/webhook/deletion?code=${code}`, confirmation_code: code });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function deletionStatusPage(db: D1Database, code: string): Promise<Response> {
  const rec = (await load(db)).find((r) => r.code === code);
  const body = rec
    ? `<p>คำขอลบข้อมูลรหัส <b>${esc(rec.code)}</b> ได้รับเมื่อ ${esc(rec.at.slice(0, 10))} — <b>ลบเรียบร้อยแล้ว</b></p><p>Data deletion request ${esc(rec.code)} received ${esc(rec.at.slice(0, 10))}: completed.</p>`
    : `<p>ไม่พบคำขอรหัสนี้ / No deletion request with this code.</p>`;
  return new Response(`<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>สถานะการลบข้อมูล — PkJeans</title></head><body style="font-family:sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem">${body}</body></html>`,
    { status: rec ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
