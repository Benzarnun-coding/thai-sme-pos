import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyFocus, brainText, familyOfCode, parsePlan } from './brain.ts';

test('the plan is held to its bounds: unknown families dropped, numbers clamped, focus never also avoided', () => {
  const p = parsePlan(JSON.stringify({
    summary: 'ok', forecast: { month_net: 88000.4, on_track: false, why: 'ช้ากว่าเป้า' },
    focus: ['ni9', '501', 'XYZ', '121'], avoid: ['121', '801'],
    settings: { scale_mer: 2.5, test_budget: 999, images_per_day: 'x' },
  }), new Set(['NI9', '501', '121', '801']));
  assert.deepEqual(p.focus, ['NI9', '501', '121']);
  assert.deepEqual(p.avoid, ['801']);
  assert.deepEqual(p.settings, { scale_mer: 3.4, test_budget: 150 });
  assert.deepEqual(p.forecast, { month_net: 88000, on_track: false, why: 'ช้ากว่าเป้า' });
  assert.deepEqual(parsePlan('ไม่ใช่ JSON', new Set()).focus, []);
});

test('focus first, rested families out of the task list', () => {
  assert.equal(familyOfCode('Ni9-1'), 'NI9'); assert.equal(familyOfCode('501/2'), '501');
  const products = [{ code: '801/1' }, { code: '501/1' }, { code: 'Ni9-2' }, { code: '121' }];
  assert.deepEqual(applyFocus(products, ['NI9'], ['121']).map((p) => p.code), ['Ni9-2', '801/1', '501/1']);
});

test('Discord text says what changed and what people must do', () => {
  const t = brainText({ summary: 'สรุป', forecast: { month_net: 90000, on_track: false, why: 'เหตุผล' }, working: ['501'], not_working: [], focus: [], avoid: [], settings: {}, for_people: ['ตั้งโปร 801'], why_changes: '' }, ['งบเริ่มแอดทดสอบ: 50 → 80'], '<@1>');
  assert.match(t, /สมองกลาง/); assert.match(t, /น่าจะไม่ถึง \(คาด ~90,000\)/); assert.match(t, /ปรับเองแล้ว\*\*\n- งบเริ่มแอดทดสอบ/); assert.match(t, /ต้องให้คนทำ\*\*\n- ตั้งโปร 801/);
});

test('on the 1st the finished month is shown as closed and the goal is the new month from zero', async () => {
  const { monthView } = await import('./brain.ts');
  const g = { month: '2026-11', goal: { monthly_net: 500000 }, net: 227959, projected: 227959, needed_per_day: 0, days: new Array(30), days_in_month: 30 };
  const v = monthView(g, '2026-12-01');
  assert.equal(v.month, '2026-12');
  assert.deepEqual(v.closed_month, { month: '2026-11', net: 227959 });
  assert.equal(v.net_so_far, 0);
  assert.equal(v.days_in_month, 31);
  assert.equal(v.needed_per_day, 16129);
  assert.equal(monthView({ ...g, month: '2026-12' }, '2026-12-15').closed_month, null);
});
