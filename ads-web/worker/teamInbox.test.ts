import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { family, forBot, inboxStep, parseNote, postRef, redoTasks, teamInstructions, type DiscordMsg } from './teamInbox.ts';
import { sqliteD1 } from './sqliteD1.ts';

const BOT = '999';
const mig = (f: string) => readFileSync(new URL(`../migrations/${f}`, import.meta.url).pathname, 'utf8');
const SCHEMA = `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE grok_ads (set_id INTEGER PRIMARY KEY, code TEXT NOT NULL, status TEXT NOT NULL, campaign_id TEXT);
${mig('0078_team_notes.sql')}\n${mig('0083_team_notes_scope.sql')}`;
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
  assert.deepEqual(parseNote('ไม่ใช่ JSON'), { kind: 'other', instruction: '', reply: 'รับทราบค่ะ 🙏 ส่งต่อให้คุณเบ้นดูนะคะ', needs_person: true, scope: 'product', verdict: '' });
  assert.equal(parseNote('{"kind":"image","instruction":"โชว์ 3 สี","reply":"รับทราบค่ะ","needs_person":false}').kind, 'image');
});

test('Max\'s 3-colour reply: answered in the thread, remembered, and given to the next picture prompt', async () => {
  const { d1 } = sqliteD1(SCHEMA);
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

test('a bot post names its product and set; families group colours of one model', () => {
  assert.deepEqual(postRef('🆕 **ระบบเปิดโพสต์ใหม่เอง** — 501/1 ชุด#89 (Grok) <@1>\nเปิดแล้ว: แคม "โพสต์ผี : 50…'), { code: '501/1', set_id: 89 });
  assert.deepEqual(postRef('สรุปรายวัน'), { code: '', set_id: null });
  assert.equal(family('501/3'), family('501/1'));
  assert.equal(family('Ni9-5'), 'ni9');
  assert.notEqual(family('501/1'), family('5011'));
});

// Max 2026-12-10, five "(Grok)" posts turned down: each note stays with its product, general lessons go everywhere,
// and a "ไม่ผ่าน" on a running ad only says what it would do until the switch is on.
async function maxRejects(stop?: { on: boolean; pause: (id: string) => Promise<void> }) {
  const { d1 } = sqliteD1(SCHEMA);
  await d1.prepare(`INSERT INTO grok_ads (set_id, code, status, campaign_id) VALUES (89, '501/1', 'running', 'c89'), (90, '444/1', 'done', 'c90')`).run();
  const posts: any[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any) => {
    const url = String(u);
    if (url.endsWith('users/@me')) return new Response(JSON.stringify({ id: BOT }));
    if (url.includes('/messages?')) return new Response(JSON.stringify(url.includes('/c1/') ? [
      msg('200', { content: 'ภาพนี้พื้นหลังเข้มไป กางเกงไม่เด่น ไม่ผ่าน', referenced_message: { id: '89', author: { id: BOT }, content: '🆕 **ระบบเปิดโพสต์ใหม่เอง** — 501/1 ชุด#89 (Grok)' } }),
      msg('201', { content: 'ไม่เห็นลายกระเป๋าหลัง ไม่ผ่าน', timestamp: '2026-11-30T09:43:00.000Z', referenced_message: { id: '90', author: { id: BOT }, content: '🆕 **ระบบเปิดโพสต์ใหม่เอง** — 444/1 ชุด#90 (Grok)' } }),
    ] : []));
    if (init?.method === 'POST') { posts.push(JSON.parse(init.body)); return new Response('{}'); }
    return new Response('[]');
  }) as typeof fetch;
  const ask = async (_s: string, content: any) => ({ text: String(content[0].text).includes('พื้นหลัง')
    ? '{"kind":"image","instruction":"พื้นหลังสว่าง กางเกงเด่น","reply":"รับทราบค่ะ","needs_person":false,"scope":"all","verdict":"reject"}'
    : '{"kind":"image","instruction":"ต้องเห็นลายกระเป๋าหลังใบโพธิ์","reply":"รับทราบค่ะ","needs_person":false,"scope":"product","verdict":"reject"}' });
  const env = { DB: d1, DISCORD_BOT_TOKEN: 't', DISCORD_CHANNEL_ID: 'c1', ANTHROPIC_API_KEY: 'k' };
  try { await inboxStep(env, ask, { now: new Date('2026-11-30T09:50:00.000Z'), stop }); } finally { globalThis.fetch = orig; }
  return { d1, posts };
}

test('team notes: per product, general lessons for all', async () => {
  const { d1, posts } = await maxRejects();
  assert.match(posts[1].content, /ภาพถัดไป ของ 444\/1: ต้องเห็นลายกระเป๋าหลัง/);
  assert.match(posts[0].content, /ภาพถัดไปทุกรุ่น: พื้นหลังสว่าง/);
  const for444 = await teamInstructions(d1, 'image', '444/3');
  assert.match(for444, /ลายกระเป๋าหลังใบโพธิ์ .*จากโพสต์ 444\/1/);
  assert.match(for444, /พื้นหลังสว่าง/);
  const for501 = await teamInstructions(d1, 'image', '501/1');
  assert.doesNotMatch(for501, /ใบโพธิ์/);
  assert.match(for501, /พื้นหลังสว่าง/);
  assert.doesNotMatch(await teamInstructions(d1, 'image'), /ใบโพธิ์/);
});

test('a rejected running post: switch off says what it would do, switch on pauses it', async () => {
  const off = await maxRejects({ on: false, pause: async () => { throw new Error('must not pause'); } });
  assert.match(off.posts[0].content, /🧪 แคม ชุด#89 ยังวิ่งอยู่/);
  assert.doesNotMatch(off.posts[1].content, /ชุด#90/); // already finished: nothing to stop
  assert.equal((await off.d1.prepare(`SELECT status FROM grok_ads WHERE set_id = 89`).first<{ status: string }>())!.status, 'running');
  assert.equal((await off.d1.prepare(`SELECT stopped FROM team_notes WHERE id = '200'`).first<{ stopped: string }>())!.stopped, 'dry');
  const paused: string[] = [];
  const on = await maxRejects({ on: true, pause: async (id) => { paused.push(id); } });
  assert.deepEqual(paused, ['c89']);
  assert.match(on.posts[0].content, /⏸ หยุดแคม ชุด#89 \(501\/1\) แล้วค่ะ/);
  assert.equal((await on.d1.prepare(`SELECT status FROM grok_ads WHERE set_id = 89`).first<{ status: string }>())!.status, 'done');
});

test('a turned-down post gets a new picture first, once per product, until the AI has drawn it again', async () => {
  const { d1 } = sqliteD1(`${SCHEMA}\nCREATE TABLE creative_candidates (id INTEGER PRIMARY KEY, code TEXT, created_by TEXT, created_at TEXT);`);
  const at = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const add = (id: string, code: string, h: number, verdict = 'reject') => d1.prepare(`INSERT INTO team_notes (id, channel, author, text, kind, at, code, set_id, verdict) VALUES (?1, 'c1', 'max', ?2, 'image', ?3, ?4, 89, ?5)`)
    .bind(id, `ไม่ผ่าน ${code}`, at(h), code, verdict).run();
  await add('1', '501/1', 5); await add('2', '501/1', 4); await add('3', '444/1', 3); await add('4', 'E200', 2, ''); await add('5', '801/3', 300);
  assert.deepEqual((await redoTasks(d1)).map((t) => t.code), ['501/1', '444/1']);
  assert.match((await redoTasks(d1))[0].text, /ชุด#89 ที่ทีมตีกลับ .*ไม่ผ่าน 501\/1/);
  await d1.prepare(`INSERT INTO creative_candidates (code, created_by, created_at) VALUES ('501/1', 'ai', ?1)`).bind(at(1)).run();
  assert.deepEqual((await redoTasks(d1)).map((t) => t.code), ['444/1']);
  // 10 Dec: "ราคาไม่ผ่าน ตั้งตัวเลขไม่น่าซื้อ" was about the caption; as a picture task it made the AI invent a price.
  await d1.prepare(`INSERT INTO team_notes (id, channel, author, text, kind, instruction, at, code, set_id, verdict) VALUES ('7', 'c1', 'max', 'ราคาไม่ผ่าน ตั้งตัวเลขไม่น่าซื้อ', 'caption', 'ห้ามลงราคาเลขแปลก', ?1, '301/3', 112, 'reject')`).bind(at(2)).run();
  await d1.prepare(`UPDATE team_notes SET instruction = 'ต้องเห็นลายกระเป๋าหลังชัด' WHERE id = '3'`).run();
  const tasks = await redoTasks(d1);
  assert.deepEqual(tasks.map((t) => t.code), ['444/1', '301/3']);
  assert.match(tasks[0].text, /"ไม่ผ่าน 444\/1" สิ่งที่ต้องทำ: ต้องเห็นลายกระเป๋าหลังชัด/);
  assert.match(tasks[1].text, /ชุด#112 .*ทีมติเรื่องแคปชัน.*ห้ามแต่งราคา/);
  assert.doesNotMatch(tasks[1].text, /ไม่น่าซื้อ|ต้องแก้ทุกข้อ/);
});

test('rejectModal: ❌ on a proposal asks what to fix, in one required box Discord accepts', async () => {
  const { rejectModal } = await import('./teamInbox.ts');
  const m = rejectModal(95);
  assert.equal(m.custom_id, 'grokno:95');
  assert.ok(m.title.length <= 45);
  const box = m.components[0].components[0];
  assert.equal(box.custom_id, 'fix');
  assert.equal(box.required, true);
  assert.ok(box.label.length <= 45 && box.placeholder.length <= 100);
});

test('saveReject: a "no" with its reason closes the proposal once and becomes the next picture task of that product', async () => {
  const { saveReject } = await import('./teamInbox.ts');
  const { d1 } = sqliteD1(`${SCHEMA}\nALTER TABLE grok_ads ADD COLUMN decided_by TEXT;\nCREATE TABLE creative_candidates (id INTEGER PRIMARY KEY, code TEXT, created_by TEXT, created_at TEXT);`);
  await d1.prepare(`INSERT INTO grok_ads (set_id, code, status) VALUES (96, 'D02', 'proposed')`).run();
  const x = { id: 'i1', channel: 'c1', set_id: 96, who: 'max', text: 'สีกรมอ่อนไป ของจริงเข้มกว่า', at: new Date().toISOString() };
  assert.deepEqual(await saveReject(d1, x), { ok: true, code: 'D02' });
  assert.equal((await d1.prepare('SELECT status FROM grok_ads WHERE set_id = 96').first<{ status: string }>())?.status, 'declined');
  const tasks = await redoTasks(d1);
  assert.deepEqual(tasks.map((t) => t.code), ['D02']);
  assert.match(tasks[0].text, /ชุด#96 .*สีกรมอ่อนไป/);
  assert.match(await teamInstructions(d1, 'image', 'D02'), /สีกรมอ่อนไป/);
  assert.equal((await saveReject(d1, { ...x, id: 'i2' })).ok, false); // a second press decides nothing
});

test('saveStopNote: a "ไม่ผ่าน" on a running post keeps the reason and names the campaign to pause; nothing for one not running', async () => {
  const { saveStopNote } = await import('./teamInbox.ts');
  const { d1 } = sqliteD1(`${SCHEMA}\nCREATE TABLE creative_candidates (id INTEGER PRIMARY KEY, code TEXT, created_by TEXT, created_at TEXT);`);
  await d1.prepare(`INSERT INTO grok_ads (set_id, code, status, campaign_id) VALUES (98, '500/1', 'running', 'c98'), (16, '801/3', 'failed', NULL)`).run();
  const x = { id: 'r1', channel: 'c1', set_id: 98, who: 'max', text: 'ราคาบนภาพผิด', at: new Date().toISOString() };
  assert.deepEqual({ ...(await saveStopNote(d1, x)) }, { code: '500/1', campaign_id: 'c98' });
  assert.deepEqual((await redoTasks(d1)).map((t) => t.code), ['500/1']);
  assert.equal(await saveStopNote(d1, { ...x, id: 'r2', set_id: 16 }), null);
});
