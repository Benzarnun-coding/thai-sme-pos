import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoSendStep, dryList, holdReason, queueSend, setReadbackMs, type Queued } from './autoSend.ts';
setReadbackMs(0);
import { sqliteD1 } from './sqliteD1.ts';

const schema = `CREATE TABLE meta_capi (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT);`;
const bill = (over: any = {}) => ({ id: 11, no: 30001, stage: 'draft', total: 549, items: [{ quantity: 3 }], customer_phone: '081-234-5678', structural_address: { subdistrict: 'ลุมพินี', district: 'ปทุมวัน', postal_code: '10110' }, ...over });
const q: Queued = { id: 11, no: 30001, total: 549, items: 3, at: '2026-12-01T03:00:00.000Z' };

test('hold: only an untouched draft with phone and postcode is sent', () => {
  assert.equal(holdReason(q, bill() as any), null);
  assert.match(holdReason(q, bill({ stage: 'unpaid' }) as any)!, /unpaid/);
  assert.match(holdReason(q, bill({ items: [{ quantity: 2 }] }) as any)!, /รายการ/);
  assert.match(holdReason(q, bill({ total: 499 }) as any)!, /ยอด/);
  assert.match(holdReason(q, bill({ customer_phone: '12345' }) as any)!, /เบอร์/);
  assert.match(holdReason(q, bill({ structural_address: { postal_code: '' } }) as any)!, /ไปรษณีย์/);
  assert.equal(holdReason(q, bill({ structural_address: { subdistrict: '', district: 'ปทุมวัน', postal_code: '10110' } }) as any), 'ขาดตำบล', 'no ตำบล → never sent by itself');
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
    assert.deepEqual(on, [{ no: 30001, sent: true, dry: false, why: null, ready: 'dry' }]);
    assert.ok(calls.some((c) => c.startsWith('PUT') && c.includes('advance')));
    assert.ok(!calls.some((c) => c.includes('change_stage')), 'ready step is a dry run until switched on');
    assert.equal((await dryList(d1, 50, 'auto_ready_dry:'))[0].no, 30001);
  } finally { globalThis.fetch = orig; }
});

test('ready step: once on, a sent bill is moved to paid (เตรียมส่ง) and read back; a refused move is recorded', async () => {
  const { d1 } = sqliteD1(schema);
  await d1.prepare("INSERT INTO meta_capi (key, value) VALUES ('auto_send', 'on'), ('auto_ready', 'on')").run();
  let stage = 'draft'; let refuse = false; const bodies: any[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any) => {
    if (String(u).includes('advance')) { stage = 'unpaid'; return new Response(''); }
    if (String(u).includes('change_stage')) { bodies.push(JSON.parse(init.body)); if (refuse) return new Response('no', { status: 422 }); stage = 'paid'; return new Response('{}'); }
    return new Response(JSON.stringify(bill({ stage })));
  }) as typeof fetch;
  const env = { DB: d1, P365_COOKIE: 'c' };
  try {
    await queueSend(d1, bill() as any, new Date('2026-12-01T03:00:00Z'));
    assert.deepEqual(await autoSendStep(env, new Date('2026-12-01T03:31:00Z')), [{ no: 30001, sent: true, dry: false, why: null, ready: 'moved' }]);
    assert.deepEqual(bodies[0], { orders: [11], stage: 'paid' });
    stage = 'draft'; refuse = true;
    await queueSend(d1, bill() as any, new Date('2026-12-01T04:00:00Z'));
    assert.equal((await autoSendStep(env, new Date('2026-12-01T04:31:00Z')))[0].ready, 'failed');
    const a = await d1.prepare("SELECT action FROM audit ORDER BY id").all<{ action: string }>();
    assert.deepEqual(a.results.map((r) => r.action), ['bill.sent', 'bill.ready', 'bill.sent', 'bill.ready_failed']);
  } finally { globalThis.fetch = orig; }
});

test('sweep: only unpaid bills an order note filled move, in one change_stage', async () => {
  const { sweepPick, readySweep } = await import('./autoSend.ts');
  assert.deepEqual(sweepPick([{ id: 1, no: 10, stage: 'unpaid' }, { id: 2, no: 11, stage: 'unpaid' }, { id: 3, no: 12, stage: 'draft' }, { id: 4, no: 13, stage: 'paid' }], new Set([10, 12, 13])), [{ id: 1, no: 10 }]);
  const { d1 } = sqliteD1(schema + `CREATE TABLE order_notes (mid TEXT, at TEXT, fill_order_no INTEGER);`);
  await d1.prepare("INSERT INTO meta_capi (key, value) VALUES ('auto_ready', 'on')").run();
  await d1.prepare("INSERT INTO order_notes VALUES ('a', '2026-12-01T05:00:00Z', 10), ('b', '2026-12-01T05:00:00Z', 11)").run();
  const bodies: any[] = []; let moved = false;
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any) => {
    const s = String(u);
    if (s.includes('orders.json?page=1')) return new Response(JSON.stringify({ orders: [{ id: 1, no: 10, stage: moved ? 'paid' : 'unpaid', created_at: '2026-12-01T05:01:00Z' }, { id: 2, no: 11, stage: 'draft', created_at: '2026-12-01T05:01:00Z' }, { id: 3, no: 9, stage: 'unpaid', created_at: '2026-11-28T05:01:00Z' }] }));
    if (s.includes('orders.json?page=')) return new Response(JSON.stringify({ orders: [] }));
    if (s.includes('change_stage')) { bodies.push(JSON.parse(init.body)); moved = true; return new Response('{}'); }
    return new Response(JSON.stringify({ id: 1, no: 10, stage: moved ? 'paid' : 'unpaid' }));
  }) as typeof fetch;
  try {
    const r = await readySweep({ DB: d1, P365_COOKIE: 'c' }, new Date('2026-12-01T09:00:00Z'));
    assert.deepEqual(r?.moved, [10]);
    assert.deepEqual(bodies, [{ orders: [1], stage: 'paid' }]);
    assert.equal(await readySweep({ DB: d1, P365_COOKIE: 'c' }, new Date('2026-12-01T09:10:00Z')), null, 'gated 30 min');
  } finally { globalThis.fetch = orig; }
});
