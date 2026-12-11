// The site makes room pictures itself with OpenAI's image API (Benz 2026-11-30: full loop item 2, OpenAI only).
// Off until the secret OPENAI_API_KEY is set (Benz makes the key and sets the spend limit on platform.openai.com).
// Every call sends the product's real photo (+ up to 2 pictures of the chosen style) to /v1/images/edits with the
// room's prompt; the picture comes back to the browser, which uploads it through the same path as a ChatGPT
// picture (thumb, AI check, task key), so nothing else in the room changes.
// A daily cap (settings `studio_image_ai`.max_per_day, default 10) counts the audit rows of today (Bangkok).

import { productPhoto } from './studio.ts';

export interface ImageAiEnv { DB: D1Database; OPENAI_API_KEY?: string; OPENAI_IMAGE_MODEL?: string }
export interface ImageAiSettings { max_per_day: number; quality: 'low' | 'medium' | 'high'; auto: boolean; style_id: number | null }
const DEFAULTS: ImageAiSettings = { max_per_day: 10, quality: 'medium', auto: true, style_id: null };
export const AUDIT_ACTION = 'studio.image.ai';
export const model = (env: ImageAiEnv) => env.OPENAI_IMAGE_MODEL || 'gpt-image-2';

/** OpenAI's list price for gpt-image-2, USD per 1M tokens (developers.openai.com/api/docs/pricing, read 2026-11-30). */
export const PRICE = { text_in: 5, image_in: 8, image_out: 30 };

export function cleanSettings(x: any): ImageAiSettings {
  const q = ['low', 'medium', 'high'].includes(x?.quality) ? x.quality : DEFAULTS.quality;
  const n = Number(x?.max_per_day);
  return { max_per_day: Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : DEFAULTS.max_per_day, quality: q, auto: x?.auto !== false, style_id: Number(x?.style_id) || null };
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
type Photo = (db: D1Database, code: string) => Promise<{ data: Uint8Array; mime: string } | null>;

async function callOpenAi(env: ImageAiEnv, input: { code: string; style_id?: number | null; prompt: string }, user: string, getPhoto: Photo = productPhoto): Promise<globalThis.Response> {
  if (!env.OPENAI_API_KEY) throw new Error('ยังไม่ได้ตั้ง OPENAI_API_KEY (ปิดอยู่)');
  const code = String(input.code ?? '').trim();
  let prompt = String(input.prompt ?? '').trim().slice(0, 30_000);
  if (!code) throw new Error('เลือกสินค้าก่อน');
  if (!prompt) throw new Error('ขอ prompt ก่อน (ปุ่ม "ขอ prompt")');
  const s = await loadImageAi(env.DB);
  const used = await usedToday(env.DB);
  if (used >= s.max_per_day) throw new Error(`วันนี้ให้ AI ทำภาพครบ ${s.max_per_day} ภาพแล้ว (เพดานต่อวัน)`);
  const photo = await getPhoto(env.DB, code);
  if (!photo) throw new Error('สินค้านี้ยังไม่มีรูปจริงในแคตตาล็อก AI จึงทำภาพให้ตรงของจริงไม่ได้');
  // Max 2026-11-30: one colour per picture sells badly in chat ("มีกี่สี?"). The other colours of the same model go in
  // as real photos too, so the picture shows 2–3 colours side by side with their names.
  const colours = await colourSet(env.DB, code, getPhoto);
  if (colours.length > 1) prompt = `${prompt}\n\n${colourLine(colours)}`;

  const form = new FormData();
  form.set('model', model(env));
  form.set('prompt', prompt);
  form.set('n', '1');
  form.set('size', '1024x1024');
  form.set('quality', s.quality);
  form.set('output_format', 'jpeg');
  form.set('output_compression', '80');
  if (colours.length > 1) colours.forEach((c, i) => form.append('image[]', new Blob([c.photo.data], { type: c.photo.mime }), `colour${i + 1}.${ext(c.photo.mime)}`));
  else form.append('image[]', new Blob([photo.data], { type: photo.mime }), `product.${ext(photo.mime)}`);
  if (input.style_id) {
    const { results } = await env.DB.prepare('SELECT full, mime FROM style_refs WHERE card_id = ? ORDER BY id LIMIT 2').bind(Number(input.style_id)).all<{ full: ArrayBuffer | number[]; mime: string }>();
    results.forEach((r, i) => {
      const bytes = r.full instanceof ArrayBuffer ? new Uint8Array(r.full) : Uint8Array.from(r.full);
      form.append('image[]', new Blob([bytes], { type: r.mime }), `style${i + 1}.${ext(r.mime)}`);
    });
  }
  // Counted before the call, so a slow or failed call still uses one of today's tries (a failed one is usually free).
  await env.DB.prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(new Date().toISOString(), user, AUDIT_ACTION, code, JSON.stringify({ model: model(env), quality: s.quality, style_id: input.style_id ?? null, colours: colours.map((c) => c.code) })).run();
  return fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: form });
}

/** For the page's button: OpenAI's answer streamed through untouched (see above). */
export async function makeImage(env: ImageAiEnv, input: { code: string; style_id?: number | null; prompt: string }, user: string): Promise<Response> {
  const res = await callOpenAi(env, input, user);
  return new Response(res.body, { status: res.ok ? 200 : 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

/** For the hourly run (no browser): the picture's bytes and what it cost. */
export async function makeImageBytes(env: ImageAiEnv, input: { code: string; style_id?: number | null; prompt: string }, user: string, getPhoto?: Photo): Promise<{ bytes: Uint8Array; cost: number | null }> {
  const res = await callOpenAi(env, input, user, getPhoto);
  const d: any = await res.json().catch(() => ({}));
  const b64 = d?.data?.[0]?.b64_json;
  if (!res.ok || !b64) throw new Error(d?.error?.message ? `OpenAI: ${d.error.message}` : `OpenAI HTTP ${res.status}`);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, cost: costOf(d.usage) };
}

export interface AutoTask { code: string; key: string; text: string }

/** The style the hourly run uses: settings `studio_image_ai`.style_id if it still exists, else the first card with pictures. */
export async function autoStyle(db: D1Database, wanted: number | null): Promise<number | null> {
  const { results } = await db.prepare('SELECT c.id, (SELECT count(*) FROM style_refs r WHERE r.card_id = c.id) AS refs FROM style_cards c ORDER BY c.id').all<{ id: number; refs: number }>();
  return results.find((r) => r.id === wanted)?.id ?? results.find((r) => r.refs > 0)?.id ?? results[0]?.id ?? null;
}

/**
 * One picture per hourly run, for the first task of "งานวันนี้ของ Grok" (worker/grokTasks.ts). Stored like an
 * uploaded one (task key in `hook`, the room's prompt + the task line in `prompt`), so the AI check, the image judge,
 * autoSets and the Discord proposal take it from here. `thumb` = the full picture (the Worker can't resize).
 * Returns null when it had nothing to do.
 */
export async function autoImage(
  env: ImageAiEnv,
  tasks: AutoTask[],
  deps: { prompt: (code: string, styleId: number, task: string) => Promise<string>; productName: (code: string) => Promise<string>; check: (id: number) => Promise<unknown>; photo?: Photo },
  now = new Date(),
): Promise<{ id: number; code: string; key: string; cost: number | null } | null> {
  // Round the clock (Benz 2026-12-11: "ให้มันรันต่อไปเรื่อยๆทั้งคืน"; it was 08:00–20:00 Bangkok). Nothing launches
  // at night: every proposal waits for a press, so the pictures just queue up for the morning. The daily cap still holds.
  if (!env.OPENAI_API_KEY) return null;
  const s = await loadImageAi(env.DB);
  if (!s.auto || (await usedToday(env.DB, now)) >= s.max_per_day) return null;
  // The first task whose product has a real photo (2026-11-30 15:15: the first task's product had none, and every
  // hour would have tried it again). Products without one are skipped, at most 6 looked at per run.
  const getPhoto = deps.photo ?? productPhoto;
  let task: AutoTask | undefined;
  const skipped: string[] = [];
  for (const t of tasks.filter((x) => x.code).slice(0, 6)) {
    if (await getPhoto(env.DB, t.code).catch(() => null)) { task = t; break; }
    skipped.push(t.code);
  }
  if (!task) {
    if (skipped.length) throw new Error(`สินค้าในงานวันนี้ยังไม่มีรูปจริงในแคตตาล็อก: ${skipped.join(', ')} — ใส่รูปที่หน้าแคตตาล็อก`);
    return null;
  }
  const styleId = await autoStyle(env.DB, s.style_id);
  if (!styleId) throw new Error('ยังไม่มีการ์ดสไตล์ (เพิ่มที่หน้าวัตถุดิบ)');
  const prompt = `${await deps.prompt(task.code, styleId, task.text)}\n\nงานของภาพนี้: ${task.text}`;
  const { bytes, cost } = await makeImageBytes(env, { code: task.code, style_id: styleId, prompt }, 'ai', deps.photo);
  const r = await env.DB.prepare(
    `INSERT INTO creative_candidates (kind, code, product_name, promo, style_id, thumb, full, mime, prompt, batch, created_by, created_at, hook)
     VALUES ('image', ?1, ?2, '', ?3, ?4, ?4, 'image/jpeg', ?5, ?6, 'ai', ?7, ?8)`,
  ).bind(task.code, await deps.productName(task.code).catch(() => ''), styleId, bytes, prompt.slice(0, 4000), crypto.randomUUID(), now.toISOString(), task.key === 'real' ? '' : task.key).run();
  const id = Number(r.meta.last_row_id);
  await deps.check(id).catch(() => null); // a failed check never loses the picture; the page has "ตรวจใหม่"
  return { id, code: task.code, key: task.key, cost };
}

// ---- the key pasted on the Settings page (table app_secrets, migration 0076) ----

export const KEY_NAME = 'OPENAI_API_KEY';

/** The env with the OpenAI key filled in: the Worker secret if set, else the one pasted on the Settings page. */
export async function withOpenAiKey<E extends ImageAiEnv>(env: E): Promise<E> {
  if (env.OPENAI_API_KEY) return env;
  const r = await env.DB.prepare('SELECT value FROM app_secrets WHERE name = ?').bind(KEY_NAME).first<{ value: string }>().catch(() => null);
  return r?.value ? { ...env, OPENAI_API_KEY: r.value } : env;
}

/** What the Settings page may see: where the key comes from and its last 4 characters, never the key. */
export async function keyStatus(env: ImageAiEnv): Promise<{ source: 'secret' | 'page' | null; last4: string | null; set_by: string | null; set_at: string | null }> {
  if (env.OPENAI_API_KEY) return { source: 'secret', last4: env.OPENAI_API_KEY.slice(-4), set_by: null, set_at: null };
  const r = await env.DB.prepare('SELECT value, set_by, set_at FROM app_secrets WHERE name = ?').bind(KEY_NAME).first<{ value: string; set_by: string; set_at: string }>().catch(() => null);
  return r ? { source: 'page', last4: r.value.slice(-4), set_by: r.set_by, set_at: r.set_at } : { source: null, last4: null, set_by: null, set_at: null };
}

/** The shape of an OpenAI secret key; whitespace and quotes from copying are dropped. */
export function cleanKey(x: unknown): string | null {
  const k = String(x ?? '').trim().replace(/^["']|["']$/g, '');
  return /^sk-[A-Za-z0-9_-]{20,300}$/.test(k) ? k : null;
}

/**
 * Saves a pasted key after OpenAI accepts it (GET /v1/models: free, needs a valid key). `check` is the fetch to use
 * (tests). Throws a Thai message when it's not a key or OpenAI refuses it.
 */
export async function saveKey(db: D1Database, raw: unknown, user: string, check: typeof fetch = fetch): Promise<void> {
  const key = cleanKey(raw);
  if (!key) throw new Error('ไม่ใช่กุญแจ OpenAI (ต้องขึ้นต้นด้วย sk-)');
  const res = await check('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
  if (!res) throw new Error('ติดต่อ OpenAI ไม่ได้ ลองใหม่อีกครั้ง');
  if (res.status === 401) throw new Error('OpenAI ไม่รับกุญแจนี้ (ผิดหรือถูกยกเลิกแล้ว)');
  if (!res.ok) throw new Error(`OpenAI ตอบ HTTP ${res.status}`);
  await db.prepare('INSERT INTO app_secrets (name, value, set_by, set_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(name) DO UPDATE SET value = excluded.value, set_by = excluded.set_by, set_at = excluded.set_at')
    .bind(KEY_NAME, key, user, new Date().toISOString()).run();
}

export async function removeKey(db: D1Database): Promise<void> {
  await db.prepare('DELETE FROM app_secrets WHERE name = ?').bind(KEY_NAME).run();
}

// ---- several colours of one model in one picture (Max 2026-11-30) ----

/** "Ni9-1" and "501/2" → "Ni9" / "501": the model; the trailing number is the colour. Letters (501/D1) are another cut. */
export const familyOf = (code: string) => code.replace(/[-/]\d+$/, '');
/** The colour word in a catalog name: "… ผ้าไม่ยืด สีกรม แบบซิป" → "กรม". */
export const colourOf = (name: string) => /สี\s*([^\s,()]+)/.exec(name)?.[1] ?? '';
/** Which colours to show next to the product's own: the ones Max named first (ดำ กรม เทา น้ำตาล), then the rest. */
const PREFERRED = ['ดำ', 'กรม', 'เทา', 'น้ำตาล'];
export function pickColours(main: { code: string; name: string }, siblings: { code: string; name: string }[], max = 3): { code: string; colour: string }[] {
  const rank = (c: string) => { const i = PREFERRED.findIndex((p) => c.startsWith(p)); return i < 0 ? PREFERRED.length : i; };
  const mine = colourOf(main.name);
  const others = siblings.filter((x) => x.code !== main.code).map((x) => ({ code: x.code, colour: colourOf(x.name) }))
    .filter((x) => x.colour && x.colour !== mine).sort((a, b) => rank(a.colour) - rank(b.colour));
  const seen = new Set([mine]);
  const out = [{ code: main.code, colour: mine }];
  for (const o of others) { if (out.length >= max) break; if (!seen.has(o.colour)) { seen.add(o.colour); out.push(o); } }
  return out;
}

export function colourLine(cs: { colour: string }[]): string {
  const list = cs.map((c, i) => `สี${c.colour || '?'} (รูปที่ ${i + 1})`).join(', ');
  // Benz 2026-11-30: the colours were right but every model stood the same way; the picture that sold showed the
  // front, a turning step and the back (back pockets + leather label). Same three poses, one colour each.
  const poses = ['หันหน้าตรง มือล้วงกระเป๋าหน้า', 'หมุนตัวเฉียง ก้าวขาไปข้างหน้า เห็นด้านข้าง', 'หันหลัง โชว์กระเป๋าหลังและป้ายหนังที่เอวชัด ๆ'];
  const how = cs.map((c, i) => `ตัวที่ ${i + 1} สี${c.colour || '?'}: ${poses[i] ?? poses[0]}`).join(' · ');
  return `ภาพนี้ต้องโชว์ ${cs.length} สีของรุ่นนี้เรียงกัน: ${list} — แต่ละตัวต้องเหมือนรูปจริงของสีนั้น (สีผ้า ทรง ตะเข็บ ป้าย) พร้อมชื่อสีกำกับใต้แต่ละตัว ลูกค้าต้องเห็นจากภาพเลยว่ามีกี่สี ราคาเดียวกันทุกสี (ข้อนี้ทับข้อความเรื่องสีเดียวในส่วนอื่นของ prompt)\nท่าทาง (สำคัญ ห้ามยืนท่าเดียวกันทุกตัว): ${how} · ครอปจากเอวลงถึงรองเท้า รองเท้าผ้าใบขาว`;
}

/** "D01" / "D02", "NC14" / "NC15": codes without a separator whose last digit is the colour. */
const lastDigitFamily = (code: string) => (/[-/]/.test(code) ? null : /^(.*\d)\d$/.exec(code)?.[1] ?? null);

/**
 * The product and up to two other colours of its model, each with what `get` finds for it (its real photo, or just
 * "has one"); a colour `get` finds nothing for is skipped. Falls back to nothing when the model has one colour.
 */
export async function colourPick<T>(db: D1Database, code: string, get: (db: D1Database, code: string) => Promise<T | null | false | undefined>): Promise<{ code: string; colour: string; got: T }[]> {
  // The bare code is a colour too when it is the same jeans (Benz 2026-12-10: 2003 = มิดไนท์ next to 2003-1 / 2003-2,
  // E200 next to E200/2…; before, those models always got one colour). "444" (long jeans) next to "444/1" (shorts)
  // is another product: same words before the colour, or left out.
  const fam = familyOf(code);
  const { results } = await db.prepare(`SELECT code, min(name) AS name FROM catalog WHERE code LIKE ?1 GROUP BY code`).bind(`${fam}%`).all<{ code: string; name: string }>().catch(() => ({ results: [] as { code: string; name: string }[] }));
  const same = results.filter((r) => familyOf(r.code).toLowerCase() === fam.toLowerCase());
  const main = same.find((r) => r.code.toLowerCase() === code.toLowerCase());
  if (!main) return [];
  const cut = (r: { code: string; name: string }) => r.name.slice(r.name.indexOf(r.code) === 0 ? r.code.length : 0).split(/สี/)[0].replace(/\s+/g, ' ').trim();
  // Only codes the catalog names the same up to the colour word are one model (11 Dec: KZ-070, a jogger, got KZ-016 and
  // KZ-017, another pair of trousers, as "its colours" and all three were drawn as joggers — "KZ-" is a brand, the
  // number is the model). This also covers the bare code above.
  let sibs = same.filter((r) => r === main || cut(r) === cut(main));
  // Max 2026-12-10 on D02: "ขายสองสีต้องโชว์สองสี" — its other colour is D01, a code of its own. Codes that differ only
  // in the last digit are colours of one model when the catalog names them the same up to the colour word.
  const stem = lastDigitFamily(code);
  if (sibs.length < 2 && stem && cut(main).length >= 8 && colourOf(main.name)) {
    const near = await db.prepare(`SELECT code, min(name) AS name FROM catalog WHERE code LIKE ?1 GROUP BY code`).bind(`${stem}_`).all<{ code: string; name: string }>().then((r) => r.results).catch(() => [] as { code: string; name: string }[]);
    const mates = near.filter((r) => r.code.toLowerCase() !== code.toLowerCase() && lastDigitFamily(r.code)?.toLowerCase() === stem.toLowerCase() && cut(r) === cut(main) && colourOf(r.name));
    if (mates.length) sibs = [main, ...mates];
  }
  if (sibs.length < 2) return [];
  const out: { code: string; colour: string; got: T }[] = [];
  for (const c of pickColours(main, sibs, 5)) {
    if (out.length >= 3) break;
    const got = await get(db, c.code).catch(() => null);
    if (got) out.push({ ...c, got });
  }
  return out;
}

/** The product and up to two other colours of its model, each with its real photo. Falls back to the product alone. */
export async function colourSet(db: D1Database, code: string, getPhoto: Photo): Promise<{ code: string; colour: string; photo: { data: Uint8Array; mime: string } }[]> {
  return (await colourPick(db, code, getPhoto)).map(({ got, ...c }) => ({ ...c, photo: got }));
}
