import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { sqliteD1 } from './sqliteD1.ts';
import { PERSON_TABLES, deletionStatusPage, handleDeletionCallback, parseSignedRequest } from './dataDeletion.ts';

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function sign(data: object, secret: string): string {
  const payload = b64url(Buffer.from(JSON.stringify(data)));
  return `${b64url(createHmac('sha256', secret).update(payload).digest())}.${payload}`;
}

test('signed_request: right secret gives the id, wrong secret or junk gives null', async () => {
  const s = sign({ algorithm: 'HMAC-SHA256', user_id: '123', issued_at: 1 }, 'sec');
  assert.equal(await parseSignedRequest(s, 'sec'), '123');
  assert.equal(await parseSignedRequest(s, 'other'), null);
  assert.equal(await parseSignedRequest('nope', 'sec'), null);
});

test('callback deletes the person everywhere, answers Meta, and the status page shows it', async () => {
  const { d1, raw } = sqliteD1(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT);
    ${PERSON_TABLES.map((t) => `CREATE TABLE ${t} (psid TEXT);`).join('\n')}`);
  raw.exec(`INSERT INTO chat_messages VALUES ('123'), ('123'), ('999'); INSERT INTO ad_referrals VALUES ('123');`);
  const form = new FormData();
  form.set('signed_request', sign({ algorithm: 'HMAC-SHA256', user_id: '123' }, 'sec'));
  const res = await handleDeletionCallback(new Request('https://x/webhook/meta/deletion', { method: 'POST', body: form }), d1, 'sec', 'https://x');
  const out: any = await res.json();
  assert.match(out.url, /^https:\/\/x\/webhook\/deletion\?code=/);
  assert.ok(out.confirmation_code);
  const one = (sql: string) => (raw.prepare(sql).get() as any).v;
  assert.equal(one("SELECT count(*) v FROM chat_messages"), 1);
  assert.equal(one("SELECT count(*) v FROM ad_referrals"), 0);
  assert.doesNotMatch(String(one("SELECT value v FROM settings")), /123/);
  const page = await deletionStatusPage(d1, out.confirmation_code);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /ลบเรียบร้อยแล้ว/);
  assert.equal((await deletionStatusPage(d1, 'zzz')).status, 404);
});
