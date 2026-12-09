import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findIssues, gatherFacts, watchMessage, type WatchFacts } from './watchdog.ts';
import { sqliteD1 } from './sqliteD1.ts';

const fine: WatchFacts = {
  now: '2026-12-01T03:00:00.000Z', p365_login: { ok: true, error: null }, last_chat_at: '2026-12-01T02:40:00.000Z', yesterday_orders_in: true,
  last_run: { run_at: '2026-12-01T01:00:00.000Z', errors: 0, first_error: null }, openai_key: true, ai_images_yesterday: 6, failures: {}, kill_switch: false,
};

test('a normal day: nothing to say', () => assert.deepEqual(findIssues(fine), []));

test('each broken part gets its own line', () => {
  const issues = findIssues({
    ...fine, p365_login: { ok: false, error: 'ล็อกอิน Page365 หมดอายุ' }, last_chat_at: '2026-11-30T15:00:00.000Z', yesterday_orders_in: false,
    last_run: { run_at: '2026-11-30T01:00:00.000Z', errors: 0, first_error: null }, ai_images_yesterday: 0, kill_switch: true,
    failures: { 'bill.send_failed': { n: 2, last: '{"stage":"draft"}' }, 'studio.image.ai.error': { n: 3, last: 'OpenAI: You exceeded your current quota' } },
  });
  assert.equal(issues.length, 7);
  assert.ok(issues.some((i) => i.includes('Page365') && i.includes('ล็อกอิน')));
  assert.ok(issues.some((i) => i.includes('webhook')));
  assert.ok(issues.some((i) => i.includes('ไม่ได้รันมา 26 ชม.')));
  assert.ok(issues.some((i) => i.includes('เติมเงิน')));
  assert.ok(!issues.some((i) => i.includes('ไม่ได้ทำภาพเองเลย'))); // the error line already says why
  assert.match(watchMessage(issues, '<@1>'), /7 เรื่อง/);
});

test('facts from the database: failures of the last 24 h only, the last real run, images made by the site', async () => {
  const { d1, raw } = sqliteD1(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT);
    CREATE TABLE chat_messages (at TEXT); CREATE TABLE p365_uploads (date TEXT);
    CREATE TABLE runs (id INTEGER PRIMARY KEY, run_at TEXT, trigger TEXT, dry_run INTEGER, summary TEXT, report TEXT);
    CREATE TABLE creative_candidates (id INTEGER PRIMARY KEY, kind TEXT, created_by TEXT, created_at TEXT);
    CREATE TABLE grok_ads (set_id INTEGER PRIMARY KEY, status TEXT);`);
  raw.exec(`INSERT INTO chat_messages VALUES ('2026-12-01T02:00:00.000Z');
    INSERT INTO p365_uploads VALUES ('2026-11-30');
    INSERT INTO runs (run_at, trigger, dry_run, summary, report) VALUES ('2026-11-30T13:00:00.000Z', 's', 0, '', '{"errors":["Meta 500"]}'), ('2026-12-01T01:30:00.000Z', 'm', 1, '', '{"errors":[]}');
    INSERT INTO creative_candidates (kind, created_by, created_at) VALUES ('image', 'ai', '2026-11-30T05:00:00.000Z'), ('image', 'max', '2026-11-30T06:00:00.000Z');
    INSERT INTO audit (at, actor, action, target, detail) VALUES ('2026-11-30T09:00:00.000Z', 'x', 'bill.send_failed', '1', 'a'), ('2026-11-30T10:00:00.000Z', 'x', 'bill.send_failed', '2', 'b'), ('2026-11-28T10:00:00.000Z', 'x', 'grokad.failed', '3', 'old'),
      ('2026-11-30T11:00:00.000Z', 'x', 'grokad.failed', '4', 'limit, then launched'), ('2026-11-30T12:00:00.000Z', 'x', 'grokad.failed', '5', 'still failed');
    INSERT INTO grok_ads VALUES (4, 'running'), (5, 'failed');`);
  const f = await gatherFacts(d1, { p365Login: async () => ({ ok: true, error: null }), openaiKey: true, yesterday: '2026-11-30', now: new Date('2026-12-01T03:00:00.000Z') });
  assert.equal(f.yesterday_orders_in, true);
  assert.deepEqual(f.last_run, { run_at: '2026-11-30T13:00:00.000Z', errors: 1, first_error: 'Meta 500' });
  assert.equal(f.ai_images_yesterday, 1);
  assert.deepEqual(f.failures, { 'bill.send_failed': { n: 2, last: 'b' }, 'grokad.failed': { n: 1, last: 'still failed' } });
});

test('no pictures: the alert says why when the audit knows (Benz 2026-12-08)', () => {
  const issues = findIssues({ now: '2026-12-08T03:00:00.000Z', p365_login: null, last_chat_at: '2026-12-08T02:50:00.000Z', yesterday_orders_in: true,
    last_run: { run_at: '2026-12-08T01:00:00.000Z', errors: 0, first_error: null }, openai_key: true, ai_images_yesterday: 0, ai_images_why: 'ไม่มีงานภาพ', failures: {}, kill_switch: false });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /ไม่ได้ทำภาพ.*ไม่มีงานภาพ/);
});
