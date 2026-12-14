import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiCostFacts, aiCostText, bkkRange, tokenUsd } from './aiCost.ts';

test('a Bangkok day is 17:00 UTC the day before to 17:00 UTC; 7 days reach back 6 more', () => {
  assert.deepEqual(bkkRange('2026-12-14'), ['2026-12-13T17:00:00.000Z', '2026-12-14T17:00:00.000Z']);
  assert.deepEqual(bkkRange('2026-12-14', 7), ['2026-12-07T17:00:00.000Z', '2026-12-14T17:00:00.000Z']);
});

test('token-only rows are priced as Haiku unless they name a model', () => {
  assert.equal(tokenUsd(null, 1_000_000, 0), 0.1);
  assert.equal(tokenUsd('claude-opus-5-5', 1_000_000, 100_000), 6);
});

test('yesterday by job, biggest first, pictures apart, and the 7-day line', async () => {
  const answers: unknown[][] = [
    [
      { day: '2026-12-14', action: 'studio.ai', job: 'judge', calls: 140, usd: 2.24 },
      { day: '2026-12-14', action: 'studio.ai', job: 'check', calls: 8, usd: 0.41 },
      { day: '2026-12-14', action: 'address.read', job: '', calls: 250, usd: 1.004 },
      { day: '2026-12-14', action: 'studio.image.ai.made', job: '', calls: 8, usd: 0.82 },
      { day: '2026-12-13', action: 'address.read', job: '', calls: 300, usd: 1.2 },
    ],
    [{ day: '2026-12-14', action: 'chat.insights', model: 'claude-haiku-5-5', calls: 1, tin: 150_000, tout: 2500 }],
    [{ day: '2026-12-14', calls: 160, usd: 0.17 }],
  ];
  let i = 0;
  const db = { prepare: () => { const mine = answers[i++]; return { bind: () => ({ all: async () => ({ results: mine }) }) }; } } as any;
  const f = await aiCostFacts(db, '2026-12-14');
  assert.deepEqual(f.day.lines.map((l) => [l.key, l.calls, l.usd]), [['studio.judge', 140, 2.24], ['address', 250, 1], ['studio.check', 8, 0.41], ['shadow', 160, 0.17], ['chat.insights', 1, 0.02]]);
  assert.equal(f.day.claude_usd, 3.84);
  assert.deepEqual([f.day.pictures, f.day.openai_usd], [8, 0.82]);
  assert.deepEqual(f.week.slice(-2), [{ date: '2026-12-13', claude_usd: 1.2 }, { date: '2026-12-14', claude_usd: 3.84 }]);
  const text = aiCostText(f);
  assert.match(text, /ค่า AI เมื่อวาน \(14\/12\)\*\* · Claude \*\*\$3\.84\*\* · ทำภาพ 8 ใบ \(OpenAI\) \$0\.82/);
  assert.match(text, /• ห้องฝึก · กรรมการเทียบภาพ: 140 ครั้ง \$2\.24/);
  assert.match(text, /13\/12 \$1\.20 · 14\/12 \$3\.84 = \*\*\$5\.04\*\*/);
});

test('a day with no calls still says so', async () => {
  const db = { prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }) } as any;
  assert.match(aiCostText(await aiCostFacts(db, '2026-12-14')), /ไม่มีการเรียก AI/);
});
