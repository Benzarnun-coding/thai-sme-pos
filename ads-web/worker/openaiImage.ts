// The site makes room pictures itself with OpenAI's image API (Benz 2026-11-30: full loop item 2, OpenAI only).
// Off until the secret OPENAI_API_KEY is set (Benz makes the key and sets the spend limit on platform.openai.com).
// Every call sends the product's real photo (+ up to 2 pictures of the chosen style) to /v1/images/edits with the
// room's prompt; the picture comes back to the browser, which uploads it through the same path as a ChatGPT
// picture (thumb, AI check, task key), so nothing else in the room changes.
// A daily cap (settings `studio_image_ai`.max_per_day, default 10) counts the audit rows of today (Bangkok).

import { productPhoto } from './studio.ts';

export interface ImageAiEnv { DB: D1Database; OPENAI_API_KEY?: string; OPENAI_IMAGE_MODEL?: string }
export interface ImageAiSettings { max_per_day: number; quality: 'low' | 'medium' | 'high' }
const DEFAULTS: ImageAiSettings = { max_per_day: 10, quality: 'medium' };
export const AUDIT_ACTION = 'studio.image.ai';
export const model = (env: ImageAiEnv) => env.OPENAI_IMAGE_MODEL || 'gpt-image-2';

/** OpenAI's list price for gpt-image-2, USD per 1M tokens (developers.openai.com/api/docs/pricing, read 2026-11-30). */
export const PRICE = { text_in: 5, image_in: 8, image_out: 30 };

export function cleanSettings(x: any): ImageAiSettings {
  const q = ['low', 'medium', 'high'].includes(x?.quality) ? x.quality : DEFAULTS.quality;
  const n = Number(x?.max_per_day);
  return { max_per_day: Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : DEFAULTS.max_per_day, quality: q };
}

export async function loadImageAi(db: D1Database): Promise<ImageAiSettings> {
  const v = await db.prepare(`SELECT value FROM settings WHERE key = 'studio_image_ai'`).first<{ value: string }>();
  let saved: unknown = {};
  try { saved = v ? JSON.parse(v.value) : {}; } catch { /* keep defaults */ }
  return cleanSettings({ ...DEFAULTS, ...(saved as object) });
}

/** Start of today in Bangkok, as the ISO string the audit table stores. */
export function bkkDayStart(now: Date): string {
  const bkk = new Date(now.getTime() + 7 * 3600_000);
  return new Date(Date.UTC(bkk.getUTCFullYear(), bkk.getUTCMonth(), bkk.getUTCDate()) - 7 * 3600_000).toISOString();
}

export async function usedToday(db: D1Database, now = new Date()): Promise<number> {
  const r = await db.prepare('SELECT count(*) AS n FROM audit WHERE action = ? AND at >= ?').bind(AUDIT_ACTION, bkkDayStart(now)).first<{ n: number }>();
  return r?.n ?? 0;
}

export async function imageAiStatus(env: ImageAiEnv): Promise<{ ready: boolean; model: string; used_today: number } & ImageAiSettings> {
  const [s, used] = await Promise.all([loadImageAi(env.DB), usedToday(env.DB)]);
  return { ready: !!env.OPENAI_API_KEY, model: model(env), used_today: used, ...s };
}

/** USD for one call, from the `usage` OpenAI returns. */
export function costOf(usage: any): number | null {
  if (!usage) return null;
  const d = usage.input_tokens_details ?? {};
  const text = Number(d.text_tokens) || 0, img = Number(d.image_tokens) || 0, out = Number(usage.output_tokens) || 0;
  if (!text && !img && !out) return null;
  return Math.round(((text * PRICE.text_in + img * PRICE.image_in + out * PRICE.image_out) / 1e6) * 1000) / 1000;
}

const ext = (mime: string) => (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');

/**
 * One picture. Returns OpenAI's response as it came (JSON with data[0].b64_json and usage), streamed through so the
 * Worker never parses the ~0.5 MB of base64 (free-plan CPU limit). Throws a Thai message when it can't start.
 */
export async function makeImage(env: ImageAiEnv, input: { code: string; style_id?: number | null; prompt: string }, user: string): Promise<Response> {
  if (!env.OPENAI_API_KEY) throw new Error('ยังไม่ได้ตั้ง OPENAI_API_KEY (ปิดอยู่)');
  const code = String(input.code ?? '').trim();
  const prompt = String(input.prompt ?? '').trim().slice(0, 30_000);
  if (!code) throw new Error('เลือกสินค้าก่อน');
  if (!prompt) throw new Error('ขอ prompt ก่อน (ปุ่ม "ขอ prompt")');
  const s = await loadImageAi(env.DB);
  const used = await usedToday(env.DB);
  if (used >= s.max_per_day) throw new Error(`วันนี้ให้ AI ทำภาพครบ ${s.max_per_day} ภาพแล้ว (เพดานต่อวัน)`);
  const photo = await productPhoto(env.DB, code);
  if (!photo) throw new Error('สินค้านี้ยังไม่มีรูปจริงในแคตตาล็อก AI จึงทำภาพให้ตรงของจริงไม่ได้');

  const form = new FormData();
  form.set('model', model(env));
  form.set('prompt', prompt);
  form.set('n', '1');
  form.set('size', '1024x1024');
  form.set('quality', s.quality);
  form.set('output_format', 'jpeg');
  form.append('image[]', new Blob([photo.data], { type: photo.mime }), `product.${ext(photo.mime)}`);
  if (input.style_id) {
    const { results } = await env.DB.prepare('SELECT full, mime FROM style_refs WHERE card_id = ? ORDER BY id LIMIT 2').bind(Number(input.style_id)).all<{ full: ArrayBuffer | number[]; mime: string }>();
    results.forEach((r, i) => {
      const bytes = r.full instanceof ArrayBuffer ? new Uint8Array(r.full) : Uint8Array.from(r.full);
      form.append('image[]', new Blob([bytes], { type: r.mime }), `style${i + 1}.${ext(r.mime)}`);
    });
  }
  // Counted before the call, so a slow or failed call still uses one of today's tries (a failed one is usually free).
  await env.DB.prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(new Date().toISOString(), user, AUDIT_ACTION, code, JSON.stringify({ model: model(env), quality: s.quality, style_id: input.style_id ?? null })).run();
  const res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: form });
  return new Response(res.body, { status: res.ok ? 200 : 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
