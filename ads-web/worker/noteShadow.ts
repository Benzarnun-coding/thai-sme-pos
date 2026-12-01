// The AI writes the order summary itself, in the shadow (Benz 2026-12-01: "อีก 15 วันเราจะลองระบบพิมพ์สรุปออเดอร์เอง …
// เริ่มเก็บโจทย์ตั้งแต่วันนี้ … ทำย้อนหลังไปด้วย … ให้ Agent มันได้เรียนรู้"). Nothing is sent or filled from it.
// For every admin order note (order_notes) the AI reads the same chat up to that moment (chat_messages: redacted text,
// customer + page), the campaign of the ad the customer came from, and the catalog lines of the models in play, and
// writes the note the admin would type. Both are read by the same parser (parseOrderNote) and compared: items (code,
// size, qty), total, payment. Rows in `note_shadow`; the Log tab shows the match rate and the misses.
// It learns from its own misses: every prompt carries the latest misses (what it wrote, what the admin wrote, the
// chat's last lines) and a few hits for the format, so a mistake seen once is shown again on the next notes.
// Model: claude-haiku-5-5 at low effort (~0.1/0.5 USD per M tokens; one note ≈ 3–6k tokens in). Steps run on webhook
// deliveries (at most every 5 min, SHADOW_PER_STEP notes): new notes first, then the last 30 days back (backfill).

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { addressUsage } from './addressReader.ts';
import { parseOrderNote, type ParsedNote } from './orderNotes.ts';

export const SHADOW_MODEL = 'claude-haiku-5-5';
export const SHADOW_PER_STEP = 3;
const STEP_EVERY_MIN = 5;
const BACKFILL_DAYS = 30;

export interface ShadowEnv { DB: D1Database; ANTHROPIC_API_KEY?: string; ANTHROPIC_WORKSPACE_ID?: string; SHADOW_MODEL?: string; DISCORD_BOT_TOKEN?: string; DISCORD_CHANNEL_ID?: string; DISCORD_APPROVER_IDS?: string }

// Fields, not free text: the note is built from them (the first run wrote "ORI-01 34 ORI-02 34 cod399" on one line, or the
// payment line in the middle, which the parser can't read even when the content was right).
const Out = z.object({
  items: z.array(z.object({ code: z.string().describe('model code exactly as in the product list, e.g. 501/1, ORI-02, D02'), size: z.string().describe('waist size number, or S/M/L/XL/F'), qty: z.number().int() })),
  payment: z.enum(['cod', 'transfer']),
  total: z.number().describe('what the customer pays in baht'),
  confident: z.boolean().describe('true only if models, sizes, quantities, payment and total are all clear from the chat'),
  why: z.string().describe('one short Thai line: what was unclear, or "ชัดเจน"'),
});

/** The note the way admins type it: one model per line, then "cod599" / "โอน549". */
export function noteFrom(o: { items: { code: string; size: string; qty: number }[]; payment: 'cod' | 'transfer'; total: number }): string {
  const lines = o.items.filter((i) => i.code.trim()).map((i) => `${i.code.trim()} ${String(i.size).trim()}${i.qty > 1 ? ` ${i.qty}ตัว` : ''}`);
  return lines.length ? [...lines, `${o.payment === 'cod' ? 'cod' : 'โอน'}${Math.round(o.total)}`].join('\n') : '';
}

export const SYSTEM = `คุณคือแอดมินร้านกางเกงยีนส์ PkJeans อ่านแชทลูกค้ากับร้านแล้วเขียน "บรรทัดสรุปออเดอร์" แบบที่แอดมินพิมพ์ในแชท
รูปแบบ (ตามตัวอย่างจริงของร้าน):
- บรรทัดละ 1 รุ่น: <รหัสรุ่น> <ไซส์> [จำนวนถ้ามากกว่า 1 เช่น 2ตัว]  เช่น "501/1 32" "D02 29 2ตัว"
- บรรทัดจ่ายเงิน: "cod<ยอด>" สำหรับเก็บปลายทาง หรือ "โอน<ยอด>" สำหรับโอน  เช่น "cod349" "โอน549"
- ยอดคือยอดที่ลูกค้าจ่ายจริงตามโปรที่ร้านเสนอในแชท ปลายทางมักแพงกว่าโอน 50
- รหัสรุ่นต้องมาจากรายการสินค้าที่ให้ (สีเป็นตัวกำหนดรหัส เช่น 501/1 มิดไนท์ 501/2 กรม 501/3 ดำ) ถ้ารูปที่ลูกค้าเห็นมาจากแคมเปญ ให้ดูชื่อแคมเปญ
- ถ้าร้านพิมพ์ราคาโอนกับปลายทางแยกกัน (เช่น "โอน299 ปลายทาง349") ให้ใช้ราคาปลายทางเมื่อเป็น cod
- ลูกค้าในแชทนี้สั่งซื้อแล้ว (แอดมินกำลังจะพิมพ์สรุป) ให้เขียนสรุปเสมอ เลือกสิ่งที่น่าจะใช่ที่สุดจากแชท ถ้าไม่แน่ใจให้ confident = false
- ถ้าลูกค้าไม่ได้บอกว่าโอน ให้ถือเป็นเก็บปลายทาง (cod) ร้านส่วนใหญ่เป็น cod ยอดใช้ราคาโปรที่ร้านพิมพ์ในแชท (เช่น "3 ตัว 599")
- ร้านอาจส่งรุ่นแทนรุ่นในชื่อแคมเปญ (ดูหัวข้อ "รุ่นแทน") และให้ใช้รหัสจาก "รหัสที่แอดมินใช้บ่อย" เมื่อชื่อในแชทเป็นชื่อเล่น
- ข้อความ [ที่อยู่] [ตัวเลข] [ชื่อ] คือข้อมูลที่ถูกปิดไว้ ไม่ต้องใส่ในสรุป
ตอบเป็น JSON ตาม schema เท่านั้น`;

export interface ChatLine { at: string; from_page: number; text: string | null; attachments: string | null }

export function chatText(lines: ChatLine[]): string {
  return lines.map((l) => `${l.from_page ? 'ร้าน' : 'ลูกค้า'} ${l.at.slice(11, 16)}: ${(l.text ?? '').replace(/\s+/g, ' ').slice(0, 300)}${l.attachments ? ` [ส่ง${l.attachments.includes('image') ? 'รูป' : 'ไฟล์'}]` : ''}`).join('\n');
}

/** Same items, total, payment? Items compared as a multiset of code|size|qty (codes upper-cased, "-" = "/"). */
export function compareNotes(admin: ParsedNote | null, ai: ParsedNote | null): { items_ok: boolean; total_ok: boolean; pay_ok: boolean; all_ok: boolean } {
  if (!admin || !ai) return { items_ok: false, total_ok: false, pay_ok: false, all_ok: false };
  const key = (p: ParsedNote) => {
    const m = new Map<string, number>();
    for (const i of p.items) { const k = `${i.code.toUpperCase().replace(/-/g, '/')}|${String(i.size).toUpperCase()}`; m.set(k, (m.get(k) ?? 0) + i.qty); }
    return [...m].map(([k, q]) => `${k}|${q}`).sort().join(',');
  };
  const items_ok = admin.items.length > 0 && key(admin) === key(ai);
  const total_ok = admin.total != null && admin.total === ai.total;
  const pay_ok = admin.payment != null && admin.payment === ai.payment;
  return { items_ok, total_ok, pay_ok, all_ok: items_ok && total_ok && pay_ok };
}

/** Model roots in play: from the campaign name and codes written in the chat ("501/1" → 501, "D02" → D02). */
export function rootsOf(texts: string[]): string[] {
  const strong = new Set<string>(), weak = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(/\b([A-Z]{2,5})-\d{1,3}\b/gi)) strong.add(m[1].toUpperCase()); // "ORI-01" → ORI
  for (const t of texts) for (const m of t.matchAll(/\b([A-Z]{0,4}\d{1,4})([/-][A-Z0-9]+)?\b/gi)) {
    const r = m[1].toUpperCase();
    if (/^\d{1,2}$/.test(r)) continue; // a size or a count, not a model
    (m[2] || /[A-Z]/.test(r) ? strong : weak).add(r); // "501/1", "D02" before a bare "549" (often a price)
  }
  return [...strong, ...weak].slice(0, 8);
}

interface NoteRow { mid: string; psid: string; at: string; text: string }

async function contextFor(db: D1Database, n: NoteRow): Promise<{ chat: ChatLine[]; campaign: string | null; catalog: string[]; roots: string[] }> {
  const from = new Date(Date.parse(n.at) - 3 * 86_400_000).toISOString();
  const chat = (await db.prepare('SELECT at, from_page, text, attachments FROM chat_messages WHERE psid = ? AND at >= ? AND at < ? ORDER BY at DESC LIMIT 40').bind(n.psid, from, n.at).all<ChatLine>()).results.reverse();
  const ref = await db.prepare(`SELECT r.campaign_id, COALESCE(m.campaign_id, r.campaign_id) cid FROM ad_referrals r LEFT JOIN ad_map m ON m.ad_id = r.ad_id WHERE r.psid = ? AND r.at <= ? ORDER BY r.at DESC LIMIT 1`).bind(n.psid, n.at).first<{ cid: string | null }>().catch(() => null);
  const campaign = ref?.cid ? (await db.prepare('SELECT name FROM budget_changes WHERE entity_id = ? ORDER BY at DESC LIMIT 1').bind(ref.cid).first<{ name: string }>().catch(() => null))?.name ?? null : null;
  const roots = rootsOf([campaign ?? '', ...chat.map((c) => c.text ?? '')]);
  const catalog: string[] = [];
  for (const r of roots) {
    const rows = (await db.prepare(`SELECT code, name, min(price) price FROM catalog WHERE upper(code) = ? OR upper(code) LIKE ? OR upper(code) LIKE ? GROUP BY code LIMIT 12`).bind(r, `${r}/%`, `${r}-%`).all<{ code: string; name: string; price: number | null }>()).results;
    for (const x of rows) catalog.push(`${x.code}: ${x.name}${x.price ? ` (ราคาตั้ง ${x.price})` : ''}`);
  }
  return { chat, campaign, catalog, roots };
}

const rootOfCode = (c: string) => c.toUpperCase().split(/[/-]/)[0].replace(/^E(?=\d)/, '');

/**
 * What admins actually charged this week, per model root, pieces and payment ("501 · 3 ตัว · cod → 599 (84 ครั้ง)"):
 * the first runs' total misses were mostly the COD +50 and promo prices the chat didn't spell out.
 */
export function priceHints(notes: string[]): Map<string, string[]> {
  const m = new Map<string, Map<string, Map<number, number>>>();
  for (const t of notes) {
    const p = parseOrderNote(t);
    if (!p?.items.length || p.total == null || !p.payment) continue;
    const roots = [...new Set(p.items.map((i) => rootOfCode(i.code)))];
    if (roots.length !== 1) continue; // mixed models: no clean price per model
    const pcs = p.items.reduce((a, i) => a + i.qty, 0);
    const k = `${pcs} ตัว · ${p.payment === 'cod' ? 'ปลายทาง' : 'โอน'}`;
    const byRoot = m.get(roots[0]) ?? new Map(); m.set(roots[0], byRoot);
    const totals = byRoot.get(k) ?? new Map<number, number>(); byRoot.set(k, totals);
    totals.set(p.total, (totals.get(p.total) ?? 0) + 1);
  }
  const out = new Map<string, string[]>();
  for (const [root, byKey] of m) out.set(root, [...byKey].sort((a, b) => a[0].localeCompare(b[0])).map(([k, totals]) => `${root} · ${k} → ${[...totals].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, c]) => `${t} (${c} ครั้ง)`).join(' หรือ ')}`));
  return out;
}

/** Shared by every note of a step: the codes admins wrote most in the last 7 days (with catalog names) and the substitutes. */
export async function shopContext(db: D1Database, at: string): Promise<{ frequent: string[]; subs: string[]; prices: Map<string, string[]> }> {
  const from = new Date(Date.parse(at) - 7 * 86_400_000).toISOString();
  const notes = (await db.prepare('SELECT text FROM order_notes WHERE at >= ? AND at < ? ORDER BY at DESC LIMIT 600').bind(from, at).all<{ text: string }>()).results;
  const count = new Map<string, number>();
  for (const n of notes) for (const i of parseOrderNote(n.text)?.items ?? []) count.set(i.code.toUpperCase(), (count.get(i.code.toUpperCase()) ?? 0) + i.qty);
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([c]) => c);
  const frequent: string[] = [];
  for (const c of top) {
    const x = await db.prepare('SELECT name FROM catalog WHERE upper(code) = ? LIMIT 1').bind(c).first<{ name: string }>().catch(() => null);
    frequent.push(x?.name ? x.name : c);
  }
  const subs = (await db.prepare('SELECT code, sub FROM substitutes').all<{ code: string; sub: string }>().catch(() => ({ results: [] as { code: string; sub: string }[] }))).results.map((r) => `${r.code} → ส่ง ${r.sub}`);
  return { frequent, subs, prices: priceHints(notes.map((n) => n.text)) };
}

/** The latest misses (and a few hits) as worked examples: what the chat ended with, what the AI wrote, what was right. */
// Any other note's miss is a lesson (not only older ones: the backfill walks back in time, so "older" had none yet).
export async function lessons(db: D1Database, notMid: string, limit = 6): Promise<string> {
  const miss = (await db.prepare(`SELECT s.mid, s.admin_text, s.ai_text, n.psid, n.at FROM note_shadow s JOIN order_notes n ON n.mid = s.mid WHERE s.all_ok = 0 AND s.mid != ? ORDER BY s.done_at DESC LIMIT ?`).bind(notMid, limit).all<{ mid: string; admin_text: string; ai_text: string; psid: string; at: string }>()).results;
  const hit = (await db.prepare(`SELECT s.admin_text, n.psid, n.at FROM note_shadow s JOIN order_notes n ON n.mid = s.mid WHERE s.all_ok = 1 AND s.mid != ? ORDER BY s.done_at DESC LIMIT 2`).bind(notMid).all<{ admin_text: string; psid: string; at: string }>()).results;
  const tail = async (psid: string, at: string) => chatText((await db.prepare('SELECT at, from_page, text, attachments FROM chat_messages WHERE psid = ? AND at < ? ORDER BY at DESC LIMIT 6').bind(psid, at).all<ChatLine>()).results.reverse());
  const out: string[] = [];
  for (const m of miss) out.push(`### ครั้งก่อนสรุปผิด\nแชทช่วงท้าย:\n${await tail(m.psid, m.at)}\nAI เขียน: ${m.ai_text.replace(/\n/g, ' / ') || '(ว่าง)'}\nที่ถูก (แอดมิน): ${m.admin_text.replace(/\n/g, ' / ')}`);
  for (const h of hit) out.push(`### ตัวอย่างที่ถูก\nแชทช่วงท้าย:\n${await tail(h.psid, h.at)}\nสรุป: ${h.admin_text.replace(/\n/g, ' / ')}`);
  return out.join('\n\n');
}

export async function shadowOne(env: ShadowEnv, n: NoteRow, kind: 'live' | 'backfill', now = new Date(), shop?: { frequent: string[]; subs: string[]; prices: Map<string, string[]> }): Promise<{ all_ok: boolean; ai: string }> {
  const ctx = await contextFor(env.DB, n);
  const sc = shop ?? await shopContext(env.DB, n.at);
  const learned = await lessons(env.DB, n.mid);
  const user = [
    learned ? `## เรียนจากครั้งก่อน\n${learned}` : '',
    `## แคมเปญที่ลูกค้ากดมา\n${ctx.campaign ?? '(ไม่ทราบ)'}`,
    `## สินค้าที่เกี่ยวข้อง\n${ctx.catalog.join('\n') || '(ไม่พบจากชื่อแคมเปญ ดูรหัสที่แอดมินใช้บ่อย)'}`,
    `## รหัสที่แอดมินใช้บ่อย 7 วันล่าสุด\n${sc.frequent.join('\n')}`,
    `## ราคาที่แอดมินคิดจริง 7 วันล่าสุด (ใช้ตัดสินยอด)\n${ctx.roots.flatMap((r) => sc.prices.get(r) ?? []).join('\n') || '(ไม่มีข้อมูล)'}`,
    sc.subs.length ? `## รุ่นแทน (ชื่อในแคมเปญ → รุ่นที่ร้านส่งจริง)\n${sc.subs.join('\n')}` : '',
    `## แชท (เก่า → ใหม่)\n${chatText(ctx.chat) || '(ไม่มีแชทที่เก็บไว้)'}`,
    'เขียนบรรทัดสรุปออเดอร์ของแชทนี้',
  ].filter(Boolean).join('\n\n');
  const model = env.SHADOW_MODEL || SHADOW_MODEL;
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY!, defaultHeaders: env.ANTHROPIC_WORKSPACE_ID ? { 'anthropic-workspace-id': env.ANTHROPIC_WORKSPACE_ID } : undefined });
  const res = await client.messages.parse({ model, max_tokens: 2000, output_config: { effort: 'low', format: zodOutputFormat(Out) }, system: SYSTEM, messages: [{ role: 'user', content: user }] });
  const o = res.parsed_output ? { ...res.parsed_output, summary: noteFrom(res.parsed_output) } : { summary: '', confident: false, why: 'อ่านคำตอบไม่ได้' };
  const cmp = compareNotes(parseOrderNote(n.text), parseOrderNote(o.summary));
  const usd = addressUsage(model, res.usage, 0).usd;
  await env.DB.prepare(`INSERT OR REPLACE INTO note_shadow (mid, note_at, done_at, admin_text, ai_text, confident, why, items_ok, total_ok, pay_ok, all_ok, usd, kind) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(n.mid, n.at, now.toISOString(), n.text, o.summary.trim(), o.confident ? 1 : 0, o.why.slice(0, 200), +cmp.items_ok, +cmp.total_ok, +cmp.pay_ok, +cmp.all_ok, usd, kind).run();
  return { all_ok: cmp.all_ok, ai: o.summary };
}

/** New notes first (last 2 h), then the oldest-unseen within BACKFILL_DAYS. */
export async function shadowStep(env: ShadowEnv, opts: { force?: boolean; n?: number } = {}, now = new Date()): Promise<{ done: number; ok: number } | null> {
  if (!env.ANTHROPIC_API_KEY) return null;
  const on = await env.DB.prepare("SELECT value FROM meta_capi WHERE key = 'note_shadow'").first<{ value: string }>().catch(() => null);
  if (on?.value === 'off') return null;
  const gate = await env.DB.prepare("SELECT value FROM meta_capi WHERE key = 'note_shadow_at'").first<{ value: string }>().catch(() => null);
  if (!opts.force && gate && now.getTime() - Date.parse(gate.value) < STEP_EVERY_MIN * 60_000) return null;
  await env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('note_shadow_at', ?)").bind(now.toISOString()).run();
  const n = opts.n ?? SHADOW_PER_STEP;
  const recent = new Date(now.getTime() - 2 * 3_600_000).toISOString();
  const since = new Date(now.getTime() - BACKFILL_DAYS * 86_400_000).toISOString();
  const live = (await env.DB.prepare(`SELECT mid, psid, at, text FROM order_notes o WHERE at >= ? AND NOT EXISTS (SELECT 1 FROM note_shadow s WHERE s.mid = o.mid) ORDER BY at DESC LIMIT ?`).bind(recent, n).all<NoteRow>()).results;
  const back = live.length >= n ? [] : (await env.DB.prepare(`SELECT mid, psid, at, text FROM order_notes o WHERE at >= ? AND at < ? AND NOT EXISTS (SELECT 1 FROM note_shadow s WHERE s.mid = o.mid) ORDER BY at DESC LIMIT ?`).bind(since, recent, n - live.length).all<NoteRow>()).results;
  let done = 0, ok = 0;
  const shop = live.length || back.length ? await shopContext(env.DB, (live[0] ?? back[0]).at) : undefined;
  for (const [row, kind] of [...live.map((r) => [r, 'live'] as const), ...back.map((r) => [r, 'backfill'] as const)]) {
    const r = await shadowOne(env, row, kind, now, shop).catch((err) => { console.error('shadow', row.mid, err?.message ?? err); return null; });
    if (r) { done++; if (r.all_ok) ok++; }
  }
  if (done) await announceIfReady(env).catch((err) => console.error('shadow ready', err));
  return { done, ok };
}

export interface ShadowStats {
  days: { day: string; n: number; all: number; items: number; total: number; pay: number; usd: number }[];
  misses: { note_at: string; admin_text: string; ai_text: string; why: string; items_ok: number; total_ok: number; pay_ok: number }[];
  left: number;
  readiness: Readiness;
}

export async function shadowStats(db: D1Database): Promise<ShadowStats> {
  const days = (await db.prepare(`SELECT substr(datetime(note_at, '+7 hours'), 1, 10) day, count(*) n, sum(all_ok) "all", sum(items_ok) items, sum(total_ok) total, sum(pay_ok) pay, round(sum(coalesce(usd,0)), 4) usd FROM note_shadow GROUP BY day ORDER BY day DESC LIMIT 31`).all<ShadowStats['days'][number]>()).results;
  const misses = (await db.prepare(`SELECT note_at, admin_text, ai_text, why, items_ok, total_ok, pay_ok FROM note_shadow WHERE all_ok = 0 ORDER BY note_at DESC LIMIT 40`).all<ShadowStats['misses'][number]>()).results;
  const left = (await db.prepare(`SELECT count(*) n FROM order_notes o WHERE at >= datetime('now', '-${BACKFILL_DAYS} days') AND NOT EXISTS (SELECT 1 FROM note_shadow s WHERE s.mid = o.mid)`).first<{ n: number }>())?.n ?? 0;
  return { days, misses, left, readiness: await readiness(db) };
}

// ---- when may it go live? (Benz 1 Dec: "ผมต้องการให้ 100 ผิดหนึ่ง") ----
// The AI will act alone only on notes it is confident about; the rest stay with the admin. Ready = over the last
// READY_WINDOW notes, the confident ones are right ≥ 99% (at most 1 wrong in 100) and they are at least READY_COVERAGE
// of all notes (else it would hand nearly everything back). Announced once in Discord, tagging Benz and Max.
export const READY_WINDOW = 300;
export const READY_ACCURACY = 0.99;
export const READY_COVERAGE = 0.6;

export interface Readiness { window: number; confident: number; confident_ok: number; all_ok: number; accuracy: number | null; coverage: number | null; ready: boolean }

export function readinessOf(rows: { confident: number; all_ok: number }[]): Readiness {
  const conf = rows.filter((r) => r.confident);
  const confOk = conf.filter((r) => r.all_ok).length;
  const accuracy = conf.length ? confOk / conf.length : null;
  const coverage = rows.length ? conf.length / rows.length : null;
  return { window: rows.length, confident: conf.length, confident_ok: confOk, all_ok: rows.filter((r) => r.all_ok).length, accuracy, coverage,
    ready: rows.length >= READY_WINDOW && accuracy !== null && accuracy >= READY_ACCURACY && (coverage ?? 0) >= READY_COVERAGE };
}

export async function readiness(db: D1Database): Promise<Readiness> {
  const rows = (await db.prepare('SELECT confident, all_ok FROM note_shadow ORDER BY note_at DESC LIMIT ?').bind(READY_WINDOW).all<{ confident: number; all_ok: number }>()).results;
  return readinessOf(rows);
}

/** Posts once when the bar is first met. */
export async function announceIfReady(env: ShadowEnv): Promise<boolean> {
  const r = await readiness(env.DB);
  if (!r.ready || !env.DISCORD_BOT_TOKEN || !env.DISCORD_CHANNEL_ID) return false;
  const done = await env.DB.prepare("SELECT value FROM meta_capi WHERE key = 'note_shadow_ready_at'").first<{ value: string }>().catch(() => null);
  if (done) return false;
  const ids = (env.DISCORD_APPROVER_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(1)}%`);
  const content = `✅ **AI สรุปออเดอร์เองพร้อมแล้ว** ${ids.map((id) => `<@${id}>`).join(' ')}\n${r.window} ใบล่าสุด: ใบที่ AI มั่นใจ ${r.confident} ใบ (${pct(r.coverage)}) ถูก ${r.confident_ok} ใบ = ${pct(r.accuracy)} (เกณฑ์ผิดไม่เกิน 1 ใน 100) · ใบที่ไม่มั่นใจยังให้แอดมินสรุปเอง\nดูรายละเอียดที่แท็บ Log ออเดอร์แชท · เปิดใช้จริงต้องให้เบ้นสั่ง`;
  const res = await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_CHANNEL_ID}/messages`, { method: 'POST', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ content, allowed_mentions: { users: ids } }) });
  if (res.ok) await env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('note_shadow_ready_at', ?)").bind(new Date().toISOString()).run();
  return res.ok;
}
