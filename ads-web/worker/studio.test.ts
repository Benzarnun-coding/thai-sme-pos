import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOOKS, parseCaptions, rankProducts } from './studio.ts';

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
