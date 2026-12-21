import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flagStep, rememberFlag } from './addressFlag.ts';
import { sqliteD1 } from './sqliteD1.ts';

const schema = `CREATE TABLE meta_capi (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT, who TEXT, action TEXT, target TEXT, detail TEXT);`;

test('flagStep: the ⛔ comes off once a person filled the ตำบล; items untouched; bills still missing it stay marked', async () => {
  const { d1 } = sqliteD1(schema);
  const items = [{ id: 1, name: 'NI9/3', note: null, price: 259, quantity: 1, variant: { id: 91, code: 'NI93-PK-BR-32' } }];
  const bills: Record<number, any> = {
    11: { id: 11, no: 40674, stage: 'unpaid', total: 299, items, customer_name: '⛔ขาดตำบล PK-0674 สมชาย', structural_address: { subdistrict: 'ในเมือง', district: 'เมือง', postal_code: '43000' } },
    12: { id: 12, no: 40675, stage: 'draft', total: 299, items, customer_name: '⛔ขาดตำบล PK-0675 สมศรี', structural_address: { subdistrict: '', district: 'เมือง', postal_code: '43000' } },
  };
  for (const b of Object.values(bills)) await rememberFlag(d1, b);
  const puts: any[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any = {}) => {
    const id = Number(String(u).match(/orders\/(\d+)\.json/)?.[1]);
    if (init.method === 'PUT') { const body = JSON.parse(init.body); puts.push(body); bills[id] = { ...bills[id], customer_name: body.order.customer_name }; }
    return new Response(JSON.stringify(bills[id]));
  }) as typeof fetch;
  try {
    const cleared = await flagStep({ DB: d1, P365_COOKIE: 'c' } as any, 5);
    assert.deepEqual(cleared, [40674]);
    assert.equal(bills[11].customer_name, 'PK-0674 สมชาย');
    assert.equal(puts.length, 1, 'the bill still without ตำบล is not written');
    assert.equal(puts[0].order_items[0].product_id, 91, 'items sent back as they were');
    assert.equal(puts[0].order.stage, 'unpaid');
    const left = await d1.prepare("SELECT key FROM meta_capi WHERE key LIKE 'addr_flag:%'").all<{ key: string }>();
    assert.deepEqual(left.results.map((r) => r.key), ['addr_flag:40675']);
  } finally { globalThis.fetch = orig; }
});
