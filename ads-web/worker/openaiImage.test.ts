import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIT_ACTION, autoImage, bkkDayStart, cleanSettings, costOf, imageAiStatus, keyStatus, makeImage, removeKey, saveKey, withOpenAiKey } from './openaiImage.ts';
import { sqliteD1 } from './sqliteD1.ts';

const schema = `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT);
CREATE TABLE style_cards (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE style_refs (id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL, thumb BLOB NOT NULL, full BLOB NOT NULL, mime TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE creative_candidates (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, code TEXT NOT NULL, product_name TEXT NOT NULL DEFAULT '', promo TEXT NOT NULL DEFAULT '', hook TEXT NOT NULL DEFAULT '', style_id INTEGER, text TEXT, thumb BLOB, full BLOB, mime TEXT, prompt TEXT NOT NULL DEFAULT '', playbook_id INTEGER, batch TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', ai_check TEXT, tags TEXT);`;

test('settings: default 10 a day, medium; bad values fall back or clamp', () => {
  assert.deepEqual(cleanSettings({}), { max_per_day: 10, quality: 'medium', auto: true, style_id: null });
  assert.deepEqual(cleanSettings({ max_per_day: 500, quality: 'ultra', auto: false }), { max_per_day: 100, quality: 'medium', auto: false, style_id: null });
  assert.deepEqual(cleanSettings({ max_per_day: 0, quality: 'low', style_id: '3' }), { max_per_day: 0, quality: 'low', auto: true, style_id: 3 });
});

test('the day starts at midnight Bangkok', () => {
  assert.equal(bkkDayStart(new Date('2026-11-30T02:00:00Z')), '2026-11-29T17:00:00.000Z');
  assert.equal(bkkDayStart(new Date('2026-11-30T18:00:00Z')), '2026-11-30T17:00:00.000Z');
});

test('cost from usage at gpt-image-2 list prices', () => {
  // 100 text + 1,000 image in, 4,000 out → (500 + 8,000 + 120,000) / 1e6 = 0.1285 → 0.129
  assert.equal(costOf({ input_tokens_details: { text_tokens: 100, image_tokens: 1000 }, output_tokens: 4000 }), 0.129);
  assert.equal(costOf(null), null);
});

test('off without the key; refuses past the daily cap before calling OpenAI', async () => {
  const { d1 } = sqliteD1(schema);
  await assert.rejects(makeImage({ DB: d1 }, { code: '501', prompt: 'x' }, 'u'), /OPENAI_API_KEY/);
  assert.equal((await imageAiStatus({ DB: d1 })).ready, false);
  await d1.prepare(`INSERT INTO settings (key, value) VALUES ('studio_image_ai', '{"max_per_day":1}')`).run();
  await d1.prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)').bind(new Date().toISOString(), 'u', AUDIT_ACTION, '501', '{}').run();
  const calls: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: any) => { calls.push(String(u)); return new Response('{}'); }) as typeof fetch;
  try {
    await assert.rejects(makeImage({ DB: d1, OPENAI_API_KEY: 'k' }, { code: '501', prompt: 'x' }, 'u'), /ครบ 1 ภาพ/);
    await assert.rejects(makeImage({ DB: d1, OPENAI_API_KEY: 'k' }, { code: '501', prompt: '' }, 'u'), /prompt/);
  } finally { globalThis.fetch = orig; }
  assert.deepEqual(calls, []);
  const st = await imageAiStatus({ DB: d1, OPENAI_API_KEY: 'k' });
  assert.equal(st.ready, true); assert.equal(st.used_today, 1); assert.equal(st.model, 'gpt-image-2');
});

test('hourly picture: one for the first task, stored with its task key, sent with the real photo + style pictures', async () => {
  const { d1, raw } = sqliteD1(schema);
  raw.exec(`INSERT INTO style_cards (name, created_by, created_at) VALUES ('ไม่มีรูป', 'u', 'x'), ('หันหลัง', 'u', 'x');
    INSERT INTO style_refs (card_id, thumb, full, mime, created_by, created_at) VALUES (2, x'01', x'ffd8ff01', 'image/jpeg', 'u', 'x');`);
  const sent: FormData[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (_u: any, init: any) => { sent.push(init.body); return new Response(JSON.stringify({ data: [{ b64_json: btoa('JPEGBYTES') }], usage: { input_tokens_details: { text_tokens: 100, image_tokens: 1000 }, output_tokens: 4000 } })); }) as typeof fetch;
  const checked: number[] = [];
  const deps = { prompt: async (code: string, st: number) => `prompt ${code} style ${st}`, productName: async () => '501/3 ยีนส์', check: async (id: number) => { checked.push(id); }, photo: async () => ({ data: new Uint8Array([0xff, 0xd8, 0xff, 0]), mime: 'image/jpeg' }) };
  const tasks = [{ code: '501/3', key: 'back', text: 'นายแบบหันหลัง' }, { code: '801', key: 'new', text: 'สินค้าใหม่' }];
  const noon = new Date('2026-11-30T05:00:00Z'), night = new Date('2026-11-30T15:00:00Z');
  try {
    assert.equal(await autoImage({ DB: d1 }, tasks, deps, noon), null); // no key
    const made = await autoImage({ DB: d1, OPENAI_API_KEY: 'k' }, tasks, deps, night); // 22:00 Bangkok: nights too since 2026-12-11
    assert.equal(made?.code, '501/3'); assert.equal(made?.key, 'back'); assert.equal(made?.cost, 0.129);
  } finally { globalThis.fetch = orig; }
  const row = raw.prepare('SELECT code, hook, style_id, mime, created_by, prompt, product_name, length(full) n, length(thumb) t FROM creative_candidates').get() as any;
  assert.deepEqual({ ...row }, { code: '501/3', hook: 'back', style_id: 2, mime: 'image/jpeg', created_by: 'ai', prompt: 'prompt 501/3 style 2\n\nงานของภาพนี้: นายแบบหันหลัง', product_name: '501/3 ยีนส์', n: 9, t: 9 });
  assert.deepEqual(checked, [made_id(raw)]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].getAll('image[]').length, 2); // product photo + the style's one picture
  assert.equal(sent[0].get('model'), 'gpt-image-2');
});

test('hourly picture: stops at the daily cap and when switched off', async () => {
  const { d1 } = sqliteD1(schema);
  const deps = { prompt: async () => 'p', productName: async () => '', check: async () => null, photo: async () => ({ data: new Uint8Array([1]), mime: 'image/jpeg' }) };
  const noon = new Date('2026-11-30T05:00:00Z');
  await d1.prepare(`INSERT INTO settings (key, value) VALUES ('studio_image_ai', '{"auto":false}')`).run();
  assert.equal(await autoImage({ DB: d1, OPENAI_API_KEY: 'k' }, [{ code: '501', key: 'new', text: '' }], deps, noon), null);
  await d1.prepare(`UPDATE settings SET value = '{"max_per_day":1}' WHERE key = 'studio_image_ai'`).run();
  await d1.prepare('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)').bind('2026-11-30T04:00:00.000Z', 'u', AUDIT_ACTION, '501', '{}').run();
  assert.equal(await autoImage({ DB: d1, OPENAI_API_KEY: 'k' }, [{ code: '501', key: 'new', text: '' }], deps, noon), null);
});

function made_id(raw: any): number { return (raw.prepare('SELECT max(id) AS id FROM creative_candidates').get() as any).id; }

test('key from the page: checked with OpenAI first, never returned, a Worker secret wins', async () => {
  const { d1 } = sqliteD1(schema + `CREATE TABLE app_secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL, set_by TEXT NOT NULL, set_at TEXT NOT NULL);`);
  const key = 'sk-proj-' + 'a'.repeat(40) + 'WXYZ';
  const ok = (async () => new Response('{}')) as unknown as typeof fetch;
  const refused = (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(saveKey(d1, 'hello', 'benz', ok), /sk-/);
  await assert.rejects(saveKey(d1, key, 'benz', refused), /ไม่รับกุญแจ/);
  assert.equal((await keyStatus({ DB: d1 })).source, null);
  await saveKey(d1, ` "${key}" `, 'benz', ok);
  const st = await keyStatus({ DB: d1 });
  assert.deepEqual({ source: st.source, last4: st.last4, set_by: st.set_by }, { source: 'page', last4: 'WXYZ', set_by: 'benz' });
  assert.ok(!JSON.stringify(st).includes(key));
  assert.equal((await withOpenAiKey<{ DB: D1Database; OPENAI_API_KEY?: string }>({ DB: d1 })).OPENAI_API_KEY, key);
  assert.equal((await withOpenAiKey({ DB: d1, OPENAI_API_KEY: 'sk-secret' })).OPENAI_API_KEY, 'sk-secret');
  await removeKey(d1);
  assert.equal((await withOpenAiKey<{ DB: D1Database; OPENAI_API_KEY?: string }>({ DB: d1 })).OPENAI_API_KEY, undefined);
});

test('hourly picture: a product with no real photo is skipped for the next task; none at all says which', async () => {
  const { d1 } = sqliteD1(schema);
  await d1.prepare(`INSERT INTO style_cards (name, created_by, created_at) VALUES ('s', 'u', 'x')`).run();
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ data: [{ b64_json: btoa('J') }] }))) as typeof fetch;
  const noon = new Date('2026-11-30T05:00:00Z');
  const deps = (has: string[]) => ({ prompt: async () => 'p', productName: async () => '', check: async () => null, photo: async (_db: D1Database, code: string) => (has.includes(code) ? { data: new Uint8Array([1]), mime: 'image/jpeg' } : null) });
  const tasks = [{ code: 'NOPIC', key: 'new', text: '' }, { code: '501/3', key: 'back', text: '' }];
  try {
    assert.equal((await autoImage({ DB: d1, OPENAI_API_KEY: 'k' }, tasks, deps(['501/3']), noon))?.code, '501/3');
    await assert.rejects(autoImage({ DB: d1, OPENAI_API_KEY: 'k' }, [tasks[0]], deps([]), noon), /NOPIC/);
  } finally { globalThis.fetch = orig; }
});

test('colours: the model\'s other colours go in too, the ones Max named first (ดำ กรม เทา น้ำตาล)', async () => {
  const { colourOf, familyOf, pickColours, colourSet, colourLine } = await import('./openaiImage.ts');
  assert.equal(familyOf('Ni9-1'), 'Ni9'); assert.equal(familyOf('501/2'), '501'); assert.equal(familyOf('501/D1'), '501/D1');
  assert.equal(colourOf('Ni9-2 กางเกงขาสั้น ผ้าไม่ยืด สีกรม แบบซิป'), 'กรม');
  const ni9 = [['Ni9-1', 'ดำ'], ['Ni9-2', 'กรม'], ['Ni9-3', 'น้ำตาล'], ['Ni9-4', 'เขียวขี้ม้า'], ['Ni9-5', 'เทา']].map(([code, c]) => ({ code, name: `${code} กางเกงขาสั้น สี${c} แบบซิป` }));
  assert.deepEqual(pickColours(ni9[2], ni9).map((x) => x.colour), ['น้ำตาล', 'ดำ', 'กรม']);
  assert.deepEqual(pickColours(ni9[0], ni9).map((x) => x.colour), ['ดำ', 'กรม', 'เทา']);
  const { d1, raw } = sqliteD1(`CREATE TABLE catalog (code TEXT, name TEXT);`);
  for (const p of ni9) raw.prepare('INSERT INTO catalog VALUES (?, ?)').run(p.code, p.name);
  raw.prepare('INSERT INTO catalog VALUES (?, ?)').run('Ni9-10X', 'อื่น สีแดง');
  const photo = async (_db: D1Database, code: string) => (code === 'Ni9-2' ? null : { data: new Uint8Array([1]), mime: 'image/jpeg' });
  const set = await colourSet(d1, 'Ni9-1', photo);
  assert.deepEqual(set.map((x) => x.code), ['Ni9-1', 'Ni9-5', 'Ni9-3']); // กรม has no photo → next colour
  assert.match(colourLine(set), /3 สี.*สีดำ \(รูปที่ 1\), สีเทา \(รูปที่ 2\), สีน้ำตาล \(รูปที่ 3\)/);
  assert.match(colourLine(set), /ตัวที่ 3 สีน้ำตาล: หันหลัง โชว์กระเป๋าหลัง/);
  assert.deepEqual(await colourSet(d1, 'TS-03X', photo), []);
});

test('colours: a bare code is the model\'s first colour (2003, E200), but not another product under the same number (444)', async () => {
  const { colourSet } = await import('./openaiImage.ts');
  const { d1, raw } = sqliteD1(`CREATE TABLE catalog (code TEXT, name TEXT);`);
  for (const [c, n] of [
    ['2003', '2003 กางเกงยีนส์ ทรงกระบอกเล็ก ผ้ายืด (ซิป) สีมิดไนท์'], ['2003-1', '2003-1 กางเกงยีนส์ ทรงกระบอกเล็ก ผ้ายืด (ซิป) สีกรมยีนส์'],
    ['2003-2', '2003-2 กางเกงยีนส์ ทรงกระบอกเล็ก ผ้ายืด (ซิป) สีดำ'], ['20031', 'กางเกงยีนส์ชายทรงกระบอกเล็ก สีดำ'],
    ['444', '444 กางเกงยีนส์ ขากระบอกเล็ก ผ้ายืด สียีนส์'], ['444/1', '444/1 กางเกงยีนส์ ขาสั้น ผ้ายืด(ดุม) กป.ใบโพธิ์ ลาย MAX สีมิดไนท์'],
    ['444/2', '444/2 กางเกงยีนส์ ขาสั้น ผ้ายืด(ดุม) กป.ใบโพธิ์ ลาย MAX สีกรมเข้ม'], ['801', '801'],
  ]) raw.prepare('INSERT INTO catalog VALUES (?, ?)').run(c, n);
  const photo = async () => ({ data: new Uint8Array([1]), mime: 'image/jpeg' });
  assert.deepEqual((await colourSet(d1, '2003', photo)).map((x) => x.code), ['2003', '2003-2', '2003-1']);
  assert.deepEqual((await colourSet(d1, '2003-1', photo)).map((x) => x.code), ['2003-1', '2003-2', '2003']);
  assert.deepEqual((await colourSet(d1, '444/1', photo)).map((x) => x.code), ['444/1', '444/2']);
  assert.deepEqual(await colourSet(d1, '444', photo), []);
  assert.deepEqual(await colourSet(d1, '801', photo), []);
  // Max 2026-12-10: D02 sells in two colours, the other one is D01. Same name up to the colour, last digit apart.
  for (const [c, n] of [
    ['D01', 'D01 กางเกงยีนส์ ทรงกระบอกเล็ก ผ้าไม่ยืด แบบซิป สีกรม'], ['D02', 'D02 กางเกงยีนส์ ทรงกระบอกเล็ก ผ้าไม่ยืด แบบซิป สีมิดไนท์'],
    ['D03', 'D03 กางเกงยีนส์ ขาเดฟ ผ้ายืด สีดำ'], ['802', '802'], ['803', '803 กางเกงยีนส์ ขาสั้น สีดำ'],
  ]) raw.prepare('INSERT INTO catalog VALUES (?, ?)').run(c, n);
  assert.deepEqual((await colourSet(d1, 'D02', photo)).map((x) => `${x.code} ${x.colour}`), ['D02 มิดไนท์', 'D01 กรม']);
  assert.deepEqual(await colourSet(d1, 'D03', photo), []); // another cut
  assert.deepEqual(await colourSet(d1, '803', photo), []);
  // 11 Dec: "KZ-" is a brand and the number the model — KZ-070 (jogger) is not a colour of KZ-016 / KZ-017.
  for (const [c, n] of [
    ['KZ-016', 'KZ-016 กางเกงวอร์ม เอวยืด สีเทาอ่อน'], ['KZ-017', 'KZ-017 กางเกงวอร์ม เอวยืด สีเทาเข้ม'],
    ['KZ-070', 'KZ-070 กางเกงวอร์มผู้ชาย KZ ขายาว เอวยืด คล่องตัว ขาจั้ม ดีไซน์เรียบเท่ สีดำ'],
  ]) raw.prepare('INSERT INTO catalog VALUES (?, ?)').run(c, n);
  assert.deepEqual(await colourSet(d1, 'KZ-070', photo), []);
  assert.deepEqual((await colourSet(d1, 'KZ-016', photo)).map((x) => x.code), ['KZ-016', 'KZ-017']);
});
