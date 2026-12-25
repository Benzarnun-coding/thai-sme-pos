import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setBillTotal } from './billDiscount.ts';

function shop(over: Record<string, unknown> = {}, ignore = false) {
  const o: any = { id: 9, no: 41, stage: 'paid', cod: true, total: 1157, shipping_cost: 50, discount: null, customer_name: 'A', customer_phone: '0', customer_address: 'x', structural_address: null,
    items: [1, 2, 3].map((id) => ({ id, name: `n${id}`, note: null, price: 369, quantity: 1, variant: { id: id + 10, code: `C${id}`, product_id: id } })), ...over };
  const puts: any[] = [];
  const call = async <T>(path: string, init?: any): Promise<T> => {
    if (path.includes('search=')) return { orders: [{ id: 8, no: 411 }, { id: 9, no: 41 }] } as T;
    if (init?.method === 'PUT') { puts.push(init.body); if (!ignore) { o.discount = init.body.order.discount; o.total = 1107 + 50 - o.discount; } return null as T; }
    return structuredClone(o) as T;
  };
  return { call, puts };
}

test('a forgotten promo discount: shown first, written once, nothing else sent', async () => {
  const s = shop();
  const dry = await setBillTotal(s.call, '41', 599);
  assert.deepEqual([dry!.before, dry!.after, dry!.saved, s.puts.length], [{ total: 1157, discount: 0 }, { total: 599, discount: 558 }, false, 0]);
  assert.equal((await setBillTotal(s.call, '41', 599, { apply: true, from: 699 }))!.saved, false);
  assert.equal(s.puts.length, 0, 'a bill that changed since it was shown is not written');
  assert.equal((await setBillTotal(s.call, '41', 599, { apply: true, from: 1157 }))!.saved, true);
  assert.deepEqual(s.puts[0].order, { stage: 'paid', discount: 558 });
  assert.deepEqual(s.puts[0].order_items.map((i: any) => [i.id, i.product_id, i.price, i.quantity]), [[1, 11, 369, 1], [2, 12, 369, 1], [3, 13, 369, 1]]);
  assert.match((await setBillTotal(s.call, '41', 599, { apply: true, from: 599 }))!.why!, /อยู่แล้ว/);
});

test('refused: shipped bills, totals above the list price, sums that do not add up; a write Page365 ignored is reported', async () => {
  for (const [over, to] of [[{ stage: 'shipped' }, 599], [{}, 1200], [{}, 0], [{ total: 900 }, 599]] as const) {
    const s = shop(over);
    const r = await setBillTotal(s.call, '41', to, { apply: true, from: Number((over as any).total ?? 1157) });
    assert.ok(r!.why && !r!.saved); assert.equal(s.puts.length, 0);
  }
  await assert.rejects(setBillTotal(shop({}, true).call, '41', 599, { apply: true, from: 1157 }), /อ่านกลับไม่ตรง/);
  assert.equal(await setBillTotal(shop().call, '77', 599), null);
});

test('the read-back names the field that moved; key order in the address is not a change', async () => {
  const addr = { street: '1', subdistrict: 'a', district: 'b', province: 'c', postal_code: '10000' };
  for (const [after, want] of [[{ structural_address: { postal_code: '10000', province: 'c', district: 'b', subdistrict: 'a', street: '1' } }, null], [{ customer_phone: '9' }, /customer_phone/]] as const) {
    const s = shop({ structural_address: addr });
    let wrote = false;
    const call = async <T>(p: string, init?: any): Promise<T> => { const r = await s.call<any>(p, init); if (init) wrote = true; return (wrote && r?.items ? { ...r, ...after } : r) as T; };
    const run = setBillTotal(call, '41', 599, { apply: true, from: 1157 });
    if (want) await assert.rejects(run, want); else assert.equal((await run)!.saved, true);
  }
});
