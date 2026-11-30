import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderTotal, validateProduction } from './production.ts';
import { BadRequest } from './validate.ts';

test('validateProduction: code required, numbers checked, sample defaults on', () => {
  const ok = validateProduction({ code: ' 501/1 ', qty: 300, unit_price: 189.5, moq: '' });
  assert.equal(ok.code, '501/1');
  assert.equal(ok.moq, null);
  assert.equal(ok.needs_sample, true);
  assert.equal(ok.stage, 'spec');
  assert.throws(() => validateProduction({ code: '' }), BadRequest);
  assert.throws(() => validateProduction({ code: 'x', qty: -1 }), BadRequest);
  assert.throws(() => validateProduction({ code: 'x', qty: 1.5 }), BadRequest);
  assert.throws(() => validateProduction({ code: 'x', stage: 'nope' }), BadRequest);
});

test('orderTotal: qty × price + extra, null when unknown', () => {
  assert.equal(orderTotal({ qty: 300, unit_price: 100, extra_cost: 2000 }), 32000);
  assert.equal(orderTotal({ qty: 300, unit_price: 100, extra_cost: null }), 30000);
  assert.equal(orderTotal({ qty: null, unit_price: 100, extra_cost: 0 }), null);
});
