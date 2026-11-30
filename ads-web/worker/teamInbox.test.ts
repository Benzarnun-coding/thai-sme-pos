import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { forBot, inboxStep, parseNote, teamInstructions, type DiscordMsg } from './teamInbox.ts';
import { sqliteD1 } from './sqliteD1.ts';

const BOT = '999';
const msg = (id: string, over: Partial<DiscordMsg> = {}): DiscordMsg => ({ id, content: 'ข้อความ', author: { id: '1', username: 'maxpollawat' }, timestamp: '2026-11-30T09:42:00.000Z', ...over });

test('only replies to the bot or mentions of it, never the bot itself or empty texts', () => {
  const list = [
    msg('10', { referenced_message: { id: '5', author: { id: BOT }, content: 'โพสต์ใหม่' } }),
    msg('11'),
    msg('12', { mentions: [{ id: BOT }] }),
    msg('13', { author: { id: BOT, username: 'อูนิ', bot: true }, referenced_message: { id: '5', author: { id: BOT }, content: '' } }),
    msg('14', { content: ' ', referenced_message: { id: '5', author: { id: BOT }, content: '' } }),
    msg('15', { referenced_message: { id: '6', author: { id: '2' }, content: 'คนอื่น' } }),
  ];
  assert.deepEqual(forBot(list, BOT).map((m) => m.id), ['10', '12']);
});

test('a broken answer from the AI still acknowledges and asks a person', () => {
  assert.deepEqual(parseNote('ไม่ใช่ JSON'), { kind: 'other', instruction: '', reply: 'รับทราบค่ะ 🙏 ส่งต่อให้คุณเบ้นดูนะคะ', needs_person: true });
  assert.equal(parseNote('{"kind":"image","instruction":"โชว์ 3 สี","reply":"รับทราบค่ะ","needs_person":false}').kind, 'image');
});

test('Max\'s 3-colour reply: answered in the thread, remembered, and given to the next picture prompt', async () => {
  const schema = readFileSync(new URL('../migrations/0078_team_notes.sql', import.meta.url).pathname, 'utf8');
  const { d1 } = sqliteD1(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);\n${schema}`);
  const now = new Date('2026-11-30T09:50:00.000Z');
  const posts: any[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any) => {
    const url = String(u);
    if (url.endsWith('users/@me')) return new Response(JSON.stringify({ id: BOT }));
    if (url.includes('/messages?')) return new Response(JSON.stringify(url.includes('/c1/') ? [
      msg('100', { content: 'อยากให้รูปเปลี่ยนเป็นสีดำ สีกรม สีเทา', referenced_message: { id: '90', author: { id: BOT }, content: '🆕 ระบบเปิดโพสต์ใหม่เอง Ni9-1' } }),
      msg('101', { content: 'คุยกันเอง', timestamp: '2026-11-30T09:43:00.000Z' }),
    ] : []));
    if (init?.method === 'POST') { posts.push(JSON.parse(init.body)); return new Response('{}'); }
    return new Response('[]');
  }) as typeof fetch;
  const ask = async () => ({ text: '{"kind":"image","instruction":"ภาพโชว์ 3 สีของรุ่น ดำ กรม เทา","reply":"รับทราบค่ะ ภาพถัดไปจะโชว์ 3 สีนะคะ","needs_person":false}' });
  const env = { DB: d1, DISCORD_BOT_TOKEN: 't', DISCORD_CHANNEL_ID: 'c1', DISCORD_STUDIO_CHANNEL_ID: 'c2', DISCORD_APPROVER_IDS: '1,2', ANTHROPIC_API_KEY: 'k' };
  try {
    assert.deepEqual(await inboxStep(env, ask, { now }), { read: 1, answered: 1, empty: 0 });
    assert.equal(posts.length, 1);
    assert.equal(posts[0].message_reference.message_id, '100');
    assert.match(posts[0].content, /รับทราบค่ะ ภาพถัดไปจะโชว์ 3 สี/);
    assert.match(posts[0].content, /จดไว้ใช้กับภาพถัดไป/);
    assert.deepEqual(await inboxStep(env, ask, { now }), { read: 0, answered: 0, empty: 0 }); // 5-minute gate
  } finally { globalThis.fetch = orig; }
  assert.match(await teamInstructions(d1, 'image'), /ภาพโชว์ 3 สีของรุ่น ดำ กรม เทา \(maxpollawat 11-30\)/);
  assert.equal(await teamInstructions(d1, 'caption'), '');
});

test('a picture or caption request never tags anyone, even if the AI says a person should look', () => {
  assert.equal(parseNote('{"kind":"image","instruction":"3 สี","reply":"รับทราบค่ะ","needs_person":true}').needs_person, false);
  assert.equal(parseNote('{"kind":"ads","instruction":"","reply":"รับทราบค่ะ","needs_person":true}').needs_person, true);
});
