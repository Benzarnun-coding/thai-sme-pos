import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOOKS, askClaude, parseCaptions, rankProducts, studioModel } from './studio.ts';

test('captions: JSON inside chatter is read, unknown hooks fall back, empty texts dropped', () => {
  const out = parseCaptions('นี่คือแคปชัน:\n[{"hook":"price","text":"ยีนส์ 189"},{"hook":"xx","text":"ใส่ไปไหนก็ได้"},{"hook":"sizes","text":""}]\nจบ');
  assert.deepEqual(out, [{ hook: 'price', text: 'ยีนส์ 189' }, { hook: 'lifestyle', text: 'ใส่ไปไหนก็ได้' }]);
  assert.ok(Object.keys(HOOKS).includes('lifestyle'));
});

test('captions: no array → a clear error', () => {
  assert.throws(() => parseCaptions('ขอโทษค่ะ เขียนไม่ได้'), /JSON/);
});

test('captions: the agent may not tag its own caption as a real post', () => {
  assert.deepEqual(parseCaptions('[{"hook":"real","text":"x"}]'), [{ hook: 'lifestyle', text: 'x' }]);
});

test('image check: numbers clamped, unknown verdict → check, missing style → null', async () => {
  const { parseImageCheck } = await import('./studio.ts');
  const c = parseImageCheck('ok {"product_match": 14, "looks_fake": -2, "verdict": "great", "summary": "x", "text_readable": false}');
  assert.equal(c.product_match, 10); assert.equal(c.looks_fake, 0); assert.equal(c.verdict, 'check'); assert.equal(c.style_match, null); assert.equal(c.text_readable, false);
});

test('image tags: only known dimensions and values are kept', async () => {
  const { cleanTags } = await import('./studio.ts');
  assert.deepEqual(cleanTags({ subject: 'worn', text: 'huge', background: 'plain_dark', mood: 'happy' }), { subject: 'worn', background: 'plain_dark' });
  assert.deepEqual(cleanTags(null), {});
});

test('product search: exact code, then codes starting with the text (shorter first), then name matches', () => {
  const rows = [
    { code: '1801', name: 'กางเกงขาสั้น' }, { code: '801/12', name: 'ยีนส์ขาเดฟ' }, { code: '801/1', name: 'ยีนส์ขาเดฟ' },
    { code: '801', name: 'ยีนส์' }, { code: '107', name: 'ขายาว 801 ทรงกระบอก' }, { code: '200', name: 'อื่น' },
  ];
  assert.deepEqual(rankProducts(rows, '801').map((r) => r.code), ['801', '801/1', '801/12', '1801', '107']);
  assert.deepEqual(rankProducts(rows, 'ขาเดฟ').map((r) => r.code), ['801/1', '801/12']);
  assert.equal(rankProducts(rows, '').length, rows.length);
});

test('garment kind: tops get shirt rules, jeans keep the jeans rules (TS-03 came out with "ยีนส์" and waist sizes)', async () => {
  const { garmentKind, adRules, AD_RULES } = await import('./studio.ts');
  assert.equal(garmentKind({ code: 'TS-03', name: 'STM เสื้อยืด 23 สี - Cotton Premium' }), 'top');
  assert.equal(garmentKind({ code: '501/3', name: 'ยีนส์กระบอกเล็ก ผ้ายืด' }), 'bottom');
  assert.equal(garmentKind({ code: '801', name: '' }), 'bottom');
  assert.equal(garmentKind({ code: 'X1', name: 'เสื้อเชิ้ตยีนส์' }), 'bottom'); // a jeans word wins: unclear names stay on the rules that sell
  assert.match(adRules('top'), /ใส่เสื้อจริง/);
  assert.match(adRules('top'), /ห้ามมีคำว่ายีนส์/);
  assert.doesNotMatch(adRules('top'), /ใส่กางเกงจริง/);
  assert.equal(AD_RULES, adRules('bottom'));
});

test('picture prompt: the colours are said once and exactly, and a rewrite cannot fight them or the team', async () => {
  const { colourRule, adRules, dropClashes, priceLine } = await import('./studio.ts');
  const three = [{ code: '801/3', colour: 'ดำ' }, { code: '801/2', colour: 'กรม' }, { code: '801/1', colour: 'มิดไนท์' }];
  assert.match(colourRule(three), /แนบรูปจริง 3 สี.*801\/2 สีกรม.*ครบทั้ง 3 สี.*ห้ามเอาตัวเดียวมาเปลี่ยนสี/);
  assert.match(colourRule([{ code: 'E100', colour: 'ดำ' }]), /สีเดียว \(สีดำ\).*ห้ามสร้างสีอื่น/);
  assert.match(adRules('bottom', three), /แนบรูปจริง 3 สี/);
  assert.doesNotMatch(adRules('bottom', three), /ถ้าสินค้ามีหลายสี/);
  assert.match(adRules('bottom'), /ถ้าสินค้ามีหลายสี/); // the ad gate doesn't know the photos
  // 10 Dec, 801/3: the rewrite said this while three colours were attached and the team wanted the back pocket.
  const rewrite = 'ห้ามเปลี่ยนตัวสินค้า: สีผ้า ทรง ตะเข็บ\nภาพหลักยืนหันด้านหน้า ไม่เห็นหน้า ห้ามมุมหันหลังทั้งตัว เห็นทรงขา\nโชว์สีเรียงกัน (รุ่นนี้มีสีดำสีเดียว ให้ใช้สีดำสีเดียว ห้ามสร้างสีที่ไม่มีจริง)\nแถบล่าง: SIZE';
  const out = dropClashes(rewrite, 3, '');
  assert.doesNotMatch(out, /ห้ามมุมหันหลัง|สีเดียว/);
  assert.match(out, /ห้ามเปลี่ยนตัวสินค้า[\s\S]*ภาพหลักยืนหันด้านหน้า[\s\S]*แถบล่าง: SIZE/);
  assert.equal(dropClashes(rewrite, 1, ''), rewrite); // one colour, nobody asked for the back: untouched
  assert.doesNotMatch(dropClashes(rewrite, 1, '- ต้องเห็นลายกระเป๋าหลังชัด'), /ห้ามมุมหันหลัง/);
  assert.match(dropClashes(rewrite, 1, '- ใช้พื้นหลังโทนสว่าง'), /ห้ามมุมหันหลัง/); // "พื้นหลัง" is not the back view
  assert.match(priceLine({ promo: '1 ตัว 189 · 3 ตัว 549' }), /"1 ตัว 189 · 3 ตัว 549"/);
  // 11 Dec, 301/4: no web promo, the task carried the catalog price, the picture came out with none.
  assert.match(priceLine({ promo: '' }, 'นายแบบคนเดียว พื้นหลังเรียบ ราคาใหญ่ · ราคาบนภาพ: 1 ตัว 314'), /"1 ตัว 314"/);
  assert.match(priceLine({ promo: '3 ตัว 549' }, '· ราคาบนภาพ: 1 ตัว 314'), /"3 ตัว 549"/);
  assert.match(priceLine({ promo: '' }, 'ทำใหม่แทนภาพ ชุด#112 · ราคา: ยังไม่มีโปรในเว็บ'), /ห้ามใส่ราคาหรือโปรบนภาพ ห้ามแต่งตัวเลขเอง/);
  assert.match(priceLine({ promo: '' }), /ห้ามใส่ราคาหรือโปรบนภาพ/);
});

test('AI model per job: pair judge and screening on the cheap model, the rest on the strong one; both can be changed', () => {
  assert.equal(studioModel({}, 'judge'), 'claude-haiku-5-5');
  assert.equal(studioModel({}, 'screen'), 'claude-haiku-5-5');
  for (const job of ['check', 'pair', 'caption', 'prompt', 'tag', 'playbook', 'refine', 'inbox', 'other'] as const) assert.equal(studioModel({}, job), 'claude-opus-5-5', job);
  assert.equal(studioModel({ STUDIO_CHEAP_MODEL: 'claude-sonnet-5-5' }, 'judge'), 'claude-sonnet-5-5');
  assert.equal(studioModel({ STUDIO_AI_MODEL: 'claude-sonnet-5-5' }, 'check'), 'claude-sonnet-5-5');
});

test('every AI call leaves its model, tokens, pictures and USD in the audit log, under its job', async () => {
  const rows: unknown[][] = [];
  const DB = { prepare: () => ({ bind: (...a: unknown[]) => ({ run: async () => { rows.push(a); } }) }) } as any;
  const orig = globalThis.fetch;
  let sent: any;
  globalThis.fetch = (async (_u: any, init: any) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ content: [{ type: 'text', text: 'A' }], usage: { input_tokens: 9000, cache_read_input_tokens: 1000, output_tokens: 200 } })); }) as typeof fetch;
  try {
    const img = { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'x' } };
    const out = await askClaude({ DB, ANTHROPIC_API_KEY: 'k' }, 'sys', [img, img, { type: 'text', text: 'A หรือ B' }], 2000, 'low', 'judge');
    assert.equal(sent.model, 'claude-haiku-5-5');
    assert.deepEqual(out, { text: 'A', input: 10000, output: 200 });
    assert.deepEqual(rows[0].slice(1, 4), ['ai', 'studio.ai', 'judge']);
    assert.deepEqual(JSON.parse(String(rows[0][4])), { model: 'claude-haiku-5-5', input_tokens: 10000, output_tokens: 200, images: 2, usd: 0.0011 });
  } finally { globalThis.fetch = orig; }
});
