import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTOPILOT_OFF, cleanAutopilot, loadAutopilot, nextDup, nextGrok, saveAutopilot, stageNew } from './autopilot.ts';
import { sqliteD1 } from './sqliteD1.ts';

const schema = `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE proposals (id TEXT PRIMARY KEY, created_at TEXT, kind TEXT, status TEXT);
CREATE TABLE grok_ads (set_id INTEGER PRIMARY KEY, status TEXT, announced_at TEXT, error TEXT, claimed_at TEXT);`;

test('autopilot: off unless switched on, only true counts, a patch keeps the other switches', async () => {
  const { d1 } = sqliteD1(schema);
  assert.deepEqual(await loadAutopilot(d1), AUTOPILOT_OFF);
  assert.deepEqual(cleanAutopilot({ grok: 'yes', dup: 1, cap: true }), { grok: false, dup: false, cap: true, botkb: false, stage: false, brain: false, teamstop: false });
  await saveAutopilot(d1, { grok: true, dup: true, cap: true, botkb: true, stage: true, brain: true });
  assert.deepEqual(await saveAutopilot(d1, { cap: false }), { grok: true, dup: true, cap: false, botkb: true, stage: true, brain: true, teamstop: false });
  assert.deepEqual(await loadAutopilot(d1), { grok: true, dup: true, cap: false, botkb: true, stage: true, brain: true, teamstop: false });
});

test('autopilot: the oldest open copy question of the last day, the oldest open (Grok) proposal', async () => {
  const { d1, raw } = sqliteD1(schema);
  const now = new Date('2026-12-01T03:00:00Z');
  raw.exec(`INSERT INTO proposals VALUES
    ('old', '2026-11-29T13:00:00Z', 'dup', 'pending'),
    ('a', '2026-11-30T13:00:00Z', 'dup', 'pending'),
    ('b', '2026-12-01T01:00:00Z', 'dup', 'pending'),
    ('done', '2026-11-30T12:00:00Z', 'dup', 'approved'),
    ('pause', '2026-11-30T12:00:00Z', 'pause', 'pending');
    INSERT INTO grok_ads (set_id, status, announced_at, error, claimed_at) VALUES (7, 'running', '2026-11-29T00:00:00Z', NULL, NULL), (9, 'proposed', '2026-11-30T05:00:00Z', NULL, NULL), (8, 'proposed', '2026-11-30T06:00:00Z', NULL, NULL), (5, 'failed', '2026-11-30T01:00:00Z', 'Meta GET: User request limit reached', '2026-11-30T02:00:00Z'), (4, 'failed', '2026-11-30T01:00:00Z', 'ไม่มีแอดต้นแบบ', '2026-11-30T02:00:00Z');`);
  assert.equal((await nextDup(d1, now))?.id, 'a');
  assert.equal((await nextGrok(d1, now))?.set_id, 9);
  raw.exec(`UPDATE grok_ads SET status = 'running' WHERE set_id IN (8, 9)`);
  assert.equal((await nextGrok(d1, now))?.set_id, 5); // stopped on Meta's limit → retried; other failures wait for a person
});

test('stage new campaigns: the first call only remembers today\'s unstaged ones; later new ones go to experiment', async () => {
  const { d1, raw } = sqliteD1(schema + `CREATE TABLE campaigns (campaign_id TEXT PRIMARY KEY, section_id TEXT, stage_id TEXT, stage_since TEXT, mode TEXT NOT NULL DEFAULT 'stage', rules TEXT, updated_at TEXT NOT NULL);`);
  raw.exec(`INSERT INTO campaigns (campaign_id, stage_id, mode, updated_at) VALUES ('staged', 'winning', 'stage', 'x'), ('off', NULL, 'off', 'x'), ('pinned', NULL, 'stage', 'x');`);
  const c = (id: string, status = 'ACTIVE') => ({ id, name: `แคม ${id}`, level: 'campaign', status });
  const before = [c('staged'), c('off'), c('pinned'), c('old')];
  assert.deepEqual(await stageNew(d1, before), []);
  const after = [...before, c('new'), c('paused', 'PAUSED'), { ...c('adset'), level: 'adset' }];
  assert.deepEqual(await stageNew(d1, after), [{ campaign_id: 'new', name: 'แคม new' }]);
});
