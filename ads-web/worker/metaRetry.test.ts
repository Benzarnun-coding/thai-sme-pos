import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryMetaLimit } from './metaRetry.ts';

test("Meta's 30-second limit: waits and tries the call once more; other errors pass through", async () => {
  let n = 0; const waits: number[] = [];
  const meta = { name: 'm', async post(x: number) { n++; if (n === 1) throw new Error('Meta POST 1: (#613) Calls to this API have exceeded the concurrent request rate limit of 1 calls per 30 seconds.'); return x * 2; }, async bad() { throw new Error('(#100) invalid'); } };
  const r = retryMetaLimit(meta, async (ms) => { waits.push(ms); });
  assert.equal(await r.post(21), 42);
  assert.deepEqual(waits, [31_000]);
  assert.equal(r.name, 'm');
  await assert.rejects(r.bad(), /#100/);
  assert.equal(waits.length, 1);
});
