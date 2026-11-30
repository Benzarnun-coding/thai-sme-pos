import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIT_ACTION, bkkDayStart, cleanSettings, costOf, imageAiStatus, makeImage } from './openaiImage.ts';
import { sqliteD1 } from './sqliteD1.ts';

const schema = `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT);`;

test('settings: default 10 a day, medium; bad values fall back or clamp', () => {
  assert.deepEqual(cleanSettings({}), { max_per_day: 10, quality: 'medium' });
  assert.deepEqual(cleanSettings({ max_per_day: 500, quality: 'ultra' }), { max_per_day: 100, quality: 'medium' });
  assert.deepEqual(cleanSettings({ max_per_day: 0, quality: 'low' }), { max_per_day: 0, quality: 'low' });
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
