import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoSendStep, dryList, holdReason, queueSend, type Queued } from './autoSend.ts';
import { sqliteD1 } from './sqliteD1.ts';

const schema = `CREATE TABLE meta_capi (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT);`;
const bill = (over: any = {}) => ({ id: 11, no: 30001, stage: 'draft', total: 549, items: [{ quantity: 3 }], customer_phone: '081-234-5678', structural_address: { postal_code: '10110' }, ...over });
const q: Queued = { id: 11, no: 30001, total: 549, items: 3, at: '2026-12-01T03:00:00.000Z' };

test('hold: only an untouched draft with phone and postcode is sent', () => {
  assert.equal(holdReason(q, bill() as any), null);
  assert.match(holdReason(q, bill({ stage: 'unpaid' }) as any)!, /unpaid/);
  assert.match(holdReason(q, bill({ items: [{ quantity: 2 }] }) as any)!, /รายการ/);
  assert.match(holdReason(q, bill({ total: 499 }) as any)!, /ยอด/);
  assert.match(holdReason(q, bill({ customer_phone: '12345' }) as any)!, /เบอร์/);
  assert.match(holdReason(q, bill({ structural_address: { postal_code: '' } }) as any)!, /ไปรษณีย์/);
});

test('send step: waits 30 min; dry run records and never calls advance; on sends and reads back', async () => {
  const { d1 } = sqliteD1(schema);
  await queueSend(d1, bill() as any, new Date('2026-12-01T03:00:00Z'));
  const calls: string[] = [];
  let stage = 'draft';
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any) => { calls.push(`${init?.method ?? 'GET'} ${String(u).split('/').slice(-2).join('/')}`); if (String(u).includes('advance')) { stage = 'unpaid'; return new Response(''); } return new Response(JSON.stringify(bill({ stage }))); }) as typeof fetch;
  const env = { DB: d1, P365_COOKIE: 'c' };
  try {
    assert.deepEqual(await autoSendStep(env, new Date('2026-12-01T03:20:00Z')), []); // 20 min: not yet
    const dry = await autoSendStep(env, new Date('2026-12-01T03:31:00Z'));
    assert.deepEqual(dry, [{ no: 30001, sent: false, dry: true, why: null }]);
    assert.ok(!calls.some((c) => c.includes('advance')));
    assert.equal((await dryList(d1))[0].no, 30001);
    await d1.prepare("INSERT INTO meta_capi (key, value) VALUES ('auto_send', 'on')").run();
    await queueSend(d1, bill() as any, new Date('2026-12-01T04:00:00Z'));
    const on = await autoSendStep(env, new Date('2026-12-01T04:31:00Z'));
    assert.deepEqual(on, [{ no: 30001, sent: true, dry: false, why: null }]);
    assert.ok(calls.some((c) => c.startsWith('PUT') && c.includes('advance')));
  } finally { globalThis.fetch = orig; }
});
