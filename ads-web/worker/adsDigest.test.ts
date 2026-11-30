import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bkkDay, digestText, gatherDigest } from './adsDigest.ts';
import { sqliteD1 } from './sqliteD1.ts';

test('the Bangkok day starts at 17:00 UTC the day before', () => {
  assert.deepEqual(bkkDay(new Date('2026-11-30T13:05:00Z')), { start: '2026-11-29T17:00:00.000Z', date: '2026-11-30' });
});

test('digest from today\'s audit and runs: launches with their post, copies, pauses, moves, budgets, pictures, bills', async () => {
  const { d1, raw } = sqliteD1(`CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT);
    CREATE TABLE runs (id INTEGER PRIMARY KEY, run_at TEXT, trigger TEXT, dry_run INTEGER, summary TEXT, report TEXT);
    CREATE TABLE creative_sets (id INTEGER PRIMARY KEY, code TEXT, caption_text TEXT);
    CREATE TABLE proposals (id TEXT, created_at TEXT, kind TEXT, entity_id TEXT, entity_name TEXT);
    CREATE TABLE creative_candidates (id INTEGER PRIMARY KEY, kind TEXT, created_by TEXT, created_at TEXT, hook TEXT);`);
  const run = (at: string, decisions: unknown[], before: number, after: number) => raw.prepare('INSERT INTO runs (run_at, trigger, dry_run, summary, report) VALUES (?, ?, 0, ?, ?)').run(at, 's', '', JSON.stringify({ decisions, totals: { daily_budget_before: before, daily_budget_after: after } }));
  raw.exec(`INSERT INTO creative_sets VALUES (33, 'Ni9-1', '\n🔥 3 ตัว 499 ผ้าสีไม่ตก\nบรรทัดสอง');
    INSERT INTO proposals VALUES ('p', '2026-11-30T01:00:00Z', 'dup', 'c9', '501 REV');
    INSERT INTO creative_candidates (kind, created_by, created_at, hook) VALUES ('image','ai','2026-11-30T09:16:00Z','offer3'), ('image','max@x','2026-11-30T08:45:00Z',''), ('image','ai','2026-11-29T09:00:00Z','x');
    INSERT INTO audit (at, actor, action, target, detail) VALUES
      ('2026-11-30T09:18:50Z','autopilot','grokad.launched','33','{"text":"เปิดแล้ว"}'),
      ('2026-11-30T02:00:00Z','discord:ออโต้','campaign.copy','c9','{"budget":1000}'),
      ('2026-11-30T09:18:50Z','อัตโนมัติ','campaign.stage','x','{"name":"Ni9-1 ชุด#33 (Grok)","from":null,"to":"experiment"}'),
      ('2026-11-30T09:17:14Z','ai','studio.image.ai.made','260','{"cost":0.083}'),
      ('2026-11-30T09:15:58Z','อัตโนมัติ','bill.sent','36006','{}'),
      ('2026-11-30T09:15:58Z','อัตโนมัติ','bill.sent','36008','{}'),
      ('2026-11-29T09:15:58Z','อัตโนมัติ','bill.sent','old','{}');`);
  run('2026-11-30T01:00:00Z', [
    { applied: true, entity: { id: 'a', name: 'แคม A' }, action: { type: 'budget_pct' }, before: { daily_budget: 1000 }, after: { daily_budget: 1200 } },
    { applied: true, entity: { id: 'p1', name: 'แคมขาดทุน' }, action: { type: 'pause' }, before: { status: 'ACTIVE' }, after: { status: 'PAUSED' } },
    { applied: false, skipped_reason: 'cooldown', entity: { id: 'z', name: 'ข้าม' }, action: { type: 'pause' } },
  ], 20000, 20200);
  run('2026-11-30T13:00:00Z', [{ applied: true, entity: { id: 'a', name: 'แคม A' }, action: { type: 'budget_pct' }, before: { daily_budget: 1200 }, after: { daily_budget: 1440 } }], 20200, 20440);
  const d = await gatherDigest(d1, new Date('2026-11-30T13:10:00Z'));
  assert.deepEqual(d.launched, [{ set_id: '33', code: 'Ni9-1', caption: '🔥 3 ตัว 499 ผ้าสีไม่ตก', text: 'เปิดแล้ว' }]);
  assert.deepEqual(d.copies, [{ name: '501 REV', budget: 1000 }]);
  assert.deepEqual(d.paused, ['แคมขาดทุน']);
  assert.deepEqual(d.budgets, [{ name: 'แคม A', before: 1000, after: 1440 }]);
  assert.deepEqual(d.totals, { before: 20000, after: 20440 });
  assert.deepEqual(d.images, { ai: 1, people: 1, cost: 0.083 });
  assert.deepEqual(d.bills, { sent: 2, failed: 0 });
  const t = digestText(d, '<@1>');
  assert.match(t, /สรุปแอดวันนี้ 30\/11/);
  assert.match(t, /Ni9-1 ชุด#33 — "🔥 3 ตัว 499/);
  assert.match(t, /ไม่มีกลุ่ม → ทดลอง/);
  assert.match(t, /งบรวม\/วัน 20,000 → 20,440/);
  assert.ok(t.length < 2000);
});
