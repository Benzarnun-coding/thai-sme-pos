import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustCampaignMetrics, subtractAdjustments } from './metaAdjust.ts';

test('known-wrong purchases come off the same day, campaign and hour, never below zero', () => {
  const rows = [
    { date: '2026-10-14', campaign_id: 'c1', hour: '20:00', purchases: 5, value: 1500 },
    { date: '2026-10-14', campaign_id: 'c1', hour: '21:00', purchases: 2, value: 500 },
    { date: '2026-10-14', campaign_id: 'c2', hour: '20:00', purchases: 1, value: 239 },
  ];
  const out = subtractAdjustments(rows, [
    { date: '2026-10-14', campaign_id: 'c1', hour: '20:00', purchases: 3, value: 717, reason: 'x' },
    { date: '2026-10-14', campaign_id: 'c2', hour: '20:00', purchases: 2, value: 478, reason: 'x' },
    { date: '2026-10-13', campaign_id: 'c1', hour: '21:00', purchases: 2, value: 500, reason: 'x' },
  ], 'value');
  assert.deepEqual(out.map((r) => [r.purchases, r.value]), [[2, 783], [2, 500], [0, 0]]);
});

test('a page showing Meta\'s figures takes the corrections off the campaign, for the days in view only', () => {
  const shared = { spend: 4000, purchases: 33, purchase_value: 109335, roas: 27.3, cpa: 121 };
  const entities = [
    { id: 'c1', level: 'campaign', metrics: { today: shared } as Record<string, typeof shared | undefined> },
    { id: 'c2', level: 'campaign', metrics: { today: { spend: 100, purchases: 1, purchase_value: 599, roas: 5.99, cpa: 100 } } as Record<string, typeof shared | undefined> },
    { id: 'c1', level: 'adset', metrics: { today: { ...shared } } as Record<string, typeof shared | undefined> },
  ];
  const taken = adjustCampaignMetrics(entities, 'today', ['2026-11-30'], [
    { date: '2026-11-30', campaign_id: 'c1', hour: '10:00', purchases: 0, value: 90348, reason: 'ยอดลงผิด' },
    { date: '2026-11-30', campaign_id: 'c1', hour: '09:00', purchases: 1, value: 400, reason: 'การ์ดบิล' },
    { date: '2026-11-29', campaign_id: 'c1', hour: '10:00', purchases: 5, value: 5000, reason: 'วันอื่น' },
    { date: '2026-11-30', campaign_id: '', hour: '10:00', purchases: 2, value: 800, reason: 'ไม่ทราบแอด' },
  ]);
  assert.deepEqual(taken, { purchases: 1, value: 90748 });
  const m = entities[0].metrics.today!;
  assert.deepEqual([m.purchases, m.purchase_value, m.roas, m.cpa], [32, 18587, 18587 / 4000, 125]);
  assert.equal(shared.purchase_value, 109335); // the cached object is left alone
  assert.equal(entities[1].metrics.today!.purchase_value, 599);
  assert.equal(entities[2].metrics.today!.purchase_value, 109335); // ad sets are not touched
});
