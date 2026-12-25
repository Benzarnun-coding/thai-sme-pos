import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { ProfitData } from '../web/src/api.ts';
import { profitView, salesView, unknownOf } from '../web/src/pageView.ts';
import { profit } from '../web/src/profit.ts';
import { makeLookup } from '../web/src/purchase.ts';
import { actualDays } from './actualMetrics.ts';
import { notMainPage } from './metaPurchases.ts';
import { profitData } from './mpOrders.ts';
import { loadOrders, recreditDates, saveOrders, type StoredOrder } from './p365.ts';
import { AUTO_BY, toUploaded, type DetailOrder } from './p365Fetch.ts';
import { choosePage, effectivePage, fillPages, isMain, pageBills, recordKnownMain, savePages, secondCampaigns, secondPageSpend, setSplit, nearSigns, signOf, signStep, SPLIT_SINCE } from './pageSplit.ts';
import { salesData } from './sales.ts';
import { sqliteD1 } from './sqliteD1.ts';

const sql = (name: string) => String(readFileSync(new URL(`../migrations/${name}`, import.meta.url).pathname));
const SCHEMA = `${sql('0010_p365_orders.sql').replace(/ALTER TABLE ad_referrals[^;]*;/, '')}
  ${sql('0086_order_pages.sql')}
  CREATE TABLE meta_capi (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE meta_cache (key TEXT PRIMARY KEY, fetched_at TEXT, data TEXT);
  CREATE TABLE conversion_hours (date TEXT, campaign_id TEXT, hour TEXT, purchases REAL, value REAL);
  CREATE TABLE ad_referrals (name_hash TEXT, campaign_id TEXT, at TEXT);
  CREATE TABLE meta_adjustments (date TEXT, campaign_id TEXT, hour TEXT, purchases REAL, value REAL, reason TEXT, created_by TEXT, created_at TEXT);
  CREATE TABLE purchase_items (upload_id TEXT, order_no TEXT, sku TEXT, qty INTEGER, store TEXT);
  CREATE TABLE purchase_uploads (id TEXT, date TEXT);
  CREATE TABLE mp_orders (order_no TEXT, platform TEXT, date TEXT, amount REAL, kind TEXT, fees REAL, status TEXT, items TEXT, file TEXT, updated_by TEXT, updated_at TEXT);`;
const DAY = '2026-12-22';
const bill = (no: string, total: number, name_hash: string | null, date = DAY): StoredOrder => ({
  order_no: no, date, created_at: `${date}T03:15:00.000Z`, total, subtotal: null, discount: null, shipping: 0, cost: 100, payment: 'transfer', paid_at: null, units: 1,
  items: [{ code: 'A', sku: 'A-PK-BK-30', name: 'A', qty: 1, price: total }], name_hash, campaign_id: null, match: 'none',
});
const FEES = { cod_pct: 0, loss_pct: 0, ship: 0, vat_pct: 0, vat_base: 'total', bag: 0 } as any;

async function shop() {
  const { d1, raw } = sqliteD1(SCHEMA);
  await saveOrders(d1, [bill('1', 500, 'h1'), bill('40906', 848, null), bill('9', 300, null)], AUTO_BY);
  // Meta tagged one sale that hour whose value is page two's bill: the old crediting takes the bait.
  raw.exec(`INSERT INTO conversion_hours VALUES ('${DAY}', 'c1', '10:00', 1, 848)`);
  return { d1, raw };
}

test('off: every bill is the main page and is credited as before; on: page two and unknown bills never go to a main-page ad', async () => {
  const { d1 } = await shop();
  await recreditDates(d1, [DAY]);
  let os = await loadOrders(d1, [DAY]);
  assert.ok(os.every(isMain));
  assert.equal(os.find((o) => o.order_no === '40906')!.campaign_id, 'c1');

  assert.deepEqual((await pageBills(d1, DAY, DAY, AUTO_BY)).map((b) => b.order_no).sort(), ['40906', '9'], 'bills known to be main are not listed');
  await recordKnownMain(d1, AUTO_BY);
  await setSplit(d1, true);
  // Already before the day is credited again.
  assert.equal((await loadOrders(d1, [DAY])).find((o) => o.order_no === '40906')!.campaign_id, null);
  await recreditDates(d1, [DAY]);
  os = await loadOrders(d1, [DAY]);
  assert.deepEqual(Object.fromEntries(os.map((o) => [o.order_no, [o.page, o.campaign_id]])), { 1: ['main', 'c1'], 40906: ['second', null], 9: ['unknown', null] });

  await setSplit(d1, false);
  await recreditDates(d1, [DAY]);
  assert.equal((await loadOrders(d1, [DAY])).find((o) => o.order_no === '40906')!.campaign_id, 'c1');
});

test('a choice made by hand survives a re-fetch and a new file; taking it back returns to what the bill showed', async () => {
  const { d1 } = await shop();
  await setSplit(d1, true);
  assert.equal((await choosePage(d1, '9', 'second', 'benz'))!.date, DAY);
  await saveOrders(d1, [bill('9', 320, null)], AUTO_BY);
  await savePages(d1, [{ order_no: '9', date: DAY, page: 'unknown', opener: 'Staff' }]);
  await saveOrders(d1, [bill('9', 320, 'typed name')], 'ken@example.com');
  const get = async () => (await loadOrders(d1, [DAY])).find((o) => o.order_no === '9')!;
  assert.deepEqual([(await get()).page, (await get()).total], ['second', 320]);
  await choosePage(d1, '9', null, 'benz');
  assert.equal((await get()).page, 'unknown');
  assert.equal(await choosePage(d1, '777', 'main', 'benz'), null);
  // The same number on another day (Page365 reuses a deleted draft's) is another bill.
  await saveOrders(d1, [bill('40906', 100, null, '2026-12-23')], AUTO_BY);
  assert.equal((await loadOrders(d1, ['2026-12-23']))[0].page, 'unknown');
});

test('a bill is main only when it carries a Messenger customer; an empty hash alone decides nothing', () => {
  const d: DetailOrder = { id: 1, no: 5, stage: 'paid', created_at: `${DAY}T10:00:00+07:00`, total: 1, items: [] };
  assert.deepEqual([toUploaded({ ...d, customer_fbid: 'P1' }).page, toUploaded({ ...d, customer_fbid: null, user: { name: 'Staff' } }).page], ['main', 'unknown']);
  const on = { on: true, since: SPLIT_SINCE };
  assert.equal(effectivePage(on, DAY, null), 'unknown');
  assert.equal(effectivePage(on, DAY, { auto_page: 'main', manual_page: 'second' }), 'second');
  assert.equal(effectivePage(on, '2026-12-14', null), 'main');
  assert.equal(effectivePage({ ...on, on: false }, DAY, { manual_page: 'second' }), 'main');
});

test('stored days: hashes prove the main page only on days the system fetched itself; the rest is read from Page365', async () => {
  const { d1 } = await shop();
  await saveOrders(d1, [bill('20', 500, 'name from a file', '2026-12-21')], 'ken@example.com');
  const calls: string[] = [];
  const get = async <T>(path: string) => {
    calls.push(path);
    if (path.startsWith('orders.json')) return { orders: path.endsWith('page=1') ? [{ id: 109, no: 9, created_at: `${DAY}T10:15:00+07:00` }, { id: 146, no: 40906, created_at: `${DAY}T10:15:00+07:00` }] : [] } as T;
    return { customer_fbid: path.includes('109') ? 'P9' : null, user: { name: 'Staff B' } } as T;
  };
  let r = await fillPages(d1, get, AUTO_BY, 2);
  assert.deepEqual([r.left, r.read], [2, 1]);
  r = await fillPages(d1, get, AUTO_BY, 10);
  assert.equal(r.left, 0);
  await setSplit(d1, true);
  const pages = Object.fromEntries((await loadOrders(d1, ['2026-12-21', DAY])).map((o) => [o.order_no, o.page]));
  assert.deepEqual(pages, { 1: 'main', 9: 'main', 40906: 'second', 20: 'unknown' }); // 20 isn't in Page365's list any more
  const n = calls.length;
  await fillPages(d1, get, AUTO_BY);
  assert.equal(calls.length, n, 'nothing left to read');
  assert.ok(calls.every((c) => /^orders(\.json\?page=\d+|\/\d+\.json)$/.test(c)));
  assert.deepEqual((await pageBills(d1, DAY, DAY, AUTO_BY)).map((b) => [b.order_no, b.opener, b.manual_page]), [['40906', 'Staff B', 'second']]);
});

test('rules: page two does not count against a day, unsorted bills do', () => {
  const o = (page: any, campaign: string | null) => ({ ...bill(String(Math.random()), 100, null), page, campaign_id: campaign, match: campaign ? 'exact' : 'none' }) as StoredOrder;
  const main = Array.from({ length: 8 }, () => o('main', 'c1'));
  const second = Array.from({ length: 20 }, () => o('second', null));
  assert.equal(actualDays([...main, ...second], new Set([DAY])).days.get(DAY)!.get('c1')!.orders, 8);
  assert.deepEqual(actualDays([...main, o('unknown', null), o('unknown', null), o('unknown', null)], new Set([DAY])).weak, [DAY]);
});

test('Meta purchases: a bill marked as page two or unknown is not sent, only while the split is on', async () => {
  const { d1 } = await shop();
  await choosePage(d1, '1', 'second', 'benz');
  const at = `${DAY}T10:15:00+07:00`;
  assert.equal(await notMainPage(d1, 1, at), false);
  await setSplit(d1, true);
  assert.deepEqual([await notMainPage(d1, 1, at), await notMainPage(d1, 2, at)], [true, false]);
});

test('page two spend: read only, every day filled in, and an error instead of 0 when it cannot be read or does not add up', async (t) => {
  const { d1 } = await shop();
  const env = { DB: d1, META_ACCESS_TOKEN: 't', META_AD_ACCOUNT_ID_2: 'act_2' };
  const seen: (string | undefined)[] = [];
  let answer: (daily: boolean) => unknown = () => ({ error: { message: '(#200) no permission' } });
  t.mock.method(globalThis, 'fetch', async (u: URL, init?: RequestInit) => { seen.push(init?.method); return new Response(JSON.stringify(answer(u.searchParams.has('time_increment')))); });
  assert.deepEqual(await secondPageSpend(env, DAY, DAY), { rows: null, error: '(#200) no permission' });
  answer = (daily) => ({ data: daily ? [{ date_start: DAY, spend: '5' }] : [{ date_start: DAY, spend: '900' }] });
  assert.match((await secondPageSpend(env, DAY, DAY)).error!, /ไม่ครบ/);
  answer = () => ({ data: [{ date_start: DAY, spend: '900.5' }] });
  assert.deepEqual(await secondPageSpend(env, '2026-12-21', DAY), { rows: [{ date: '2026-12-21', spend: 0 }, { date: DAY, spend: 900.5 }], error: null });
  assert.ok(seen.every((m) => m === undefined || m === 'GET'));
  assert.equal((await secondPageSpend({ ...env, META_AD_ACCOUNT_ID_2: undefined }, DAY, DAY)).rows, null);
});

test("page two's account is named only where its spend is read, and that file cannot write to Meta", () => {
  const dir = new URL('./', import.meta.url).pathname;
  const read = (f: string) => String(readFileSync(dir + f));
  const users = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && /META_AD_ACCOUNT_ID_2/.test(read(f)));
  assert.deepEqual(users.sort(), ['index.ts', 'pageSplit.ts']);
  const src = read('pageSplit.ts');
  assert.equal(src.split('fetch(').length - 1, 1);
  assert.doesNotMatch(src, /method:|new MetaClient/);
  assert.equal(read('index.ts').split('META_AD_ACCOUNT_ID_2').length - 1, 1, 'index.ts only declares it');
});

test('profit and sales views: main, second, both; unreadable spend is flagged, not zero', async () => {
  const { d1 } = await shop();
  await recordKnownMain(d1, AUTO_BY);
  const main = async () => [{ date: DAY, spend: 50 }];
  const off = await profitData(d1, DAY, DAY, FEES, main, async () => { throw new Error('not asked while off'); });
  assert.equal(off.split.on, false);
  assert.equal(profitView(off as ProfitData, 'second').data, off);
  await setSplit(d1, true);
  const facebook = (d: ProfitData, v: any) => { const x = profitView(d, v); const c = profit(x.data, makeLookup([], new Map()), new Map()).channels[0]; return [c.orders, c.revenue, c.ads, x.missing.map((m) => m.page).join()]; };
  const ok = await profitData(d1, DAY, DAY, FEES, main, async () => ({ rows: [{ date: DAY, spend: 200 }], error: null })) as ProfitData;
  assert.deepEqual(facebook(ok, 'main'), [1, 500, 50, '']);
  assert.deepEqual(facebook(ok, 'second'), [1, 848, 200, '']);
  assert.deepEqual(facebook(ok, 'unknown'), [1, 300, 0, '']);
  assert.deepEqual(facebook(ok, 'all'), [3, 1648, 250, '']);
  const bad = await profitData(d1, DAY, DAY, FEES, main, async () => ({ rows: null, error: 'no' })) as ProfitData;
  assert.equal(profitView(bad, 'second').data.spend, null);
  assert.deepEqual(facebook(bad, 'all'), [3, 1648, 50, 'second']);

  const s = await salesData(d1, DAY, DAY) as any;
  assert.deepEqual(unknownOf(s), { bills: 1, total: 300 });
  assert.equal(salesView(s, 'second').page365Orders[0].total, 848);
  assert.equal(salesView(s, 'main').page365.reduce((t: number, r: any) => t + r.qty, 0), 1);
  await setSplit(d1, false);
  assert.deepEqual((await salesData(d1, DAY, DAY)).page365Orders.map((o) => [o.orders, o.total]), [[3, 1648]]);
});

test("page two's sign: P2 or STM as its own word anywhere staff write, never from products, addresses or longer words", () => {
  for (const name of ['P2 สมชาย', 'P2-0674 สมชาย', 'สมชาย (stm)', 'STM/สมชาย', 'P2สมชาย']) assert.equal(signOf({ customer_name: name })?.field, 'customer_name', name);
  assert.deepEqual(signOf({ note: null, tags: [{ name: 'STM' }] }), { sign: 'STM', field: 'tags.name' });
  for (const d of [{ customer_name: 'PP-0674 สมชาย' }, { customer_name: 'P22' }, { customer_name: 'XP2' }, { customer_name: 'STMX' }, { customer_address: 'ตึก P2' }, { structural_address: { street: 'P2' } },
    { items: [{ name: 'P2', variant: { code: 'STM-PK-30' } }] }, { user: { name: 'STM' } }, { slip_url: 'https://x/P2/1.jpg' }, null]) assert.equal(signOf(d), null, JSON.stringify(d));
  const d: DetailOrder = { id: 1, no: 5, stage: 'paid', created_at: `${DAY}T10:00:00+07:00`, total: 1, items: [], customer_fbid: 'P1' };
  assert.equal(toUploaded({ ...d, customer_name: 'P2 สมชาย' } as DetailOrder).page, 'second', 'the sign wins over a customer id');
});

test('signs on stored bills: a dry run saves nothing; saved, the bill counts as page two and never goes to Meta; a choice by hand stays', async () => {
  const { d1 } = await shop();
  await recordKnownMain(d1, AUTO_BY);
  await setSplit(d1, true);
  await choosePage(d1, '9', 'main', 'benz');
  const calls: string[] = [];
  const get = async <T>(path: string) => {
    calls.push(path);
    if (path === 'orders.json?page=1') return { orders: [1, 9, 40906].map((no) => ({ id: no, no, created_at: `${DAY}T10:15:00+07:00`, ...(no === 1 ? { customer_name: 'STM ก' } : {}) })) } as T;
    if (path.startsWith('orders.json')) return { orders: [] } as T;
    return { customer_name: 'P2 ข' } as T;
  };
  const dry = await signStep(d1, get, 1);
  assert.deepEqual([dry.hits.map((h) => [h.order_no, h.was]), dry.saved, dry.next], [[['1', 'main'], ['9', 'main'], ['40906', 'second']], 0, 2]);
  const page = async (no: string) => (await loadOrders(d1, [DAY])).find((o) => o.order_no === no)!.page;
  assert.equal(await page('1'), 'main');
  await signStep(d1, get, 1, { apply: true });
  assert.deepEqual([await page('1'), await page('9')], ['second', 'main']);
  assert.equal(await notMainPage(d1, 1, `${DAY}T10:15:00+07:00`), true);
  assert.equal(await notMainPage(d1, 777, `${DAY}T10:15:00+07:00`, { customer_name: 'STM ค' }), true, 'not in the books yet');
  assert.equal((await signStep(d1, get, 2)).next, null);
  assert.ok(calls.every((c) => /^orders(\.json\?page=\d+|\/\d+\.json)$/.test(c)));
});

test("page two's campaigns: Meta's purchases once, GET only, an error instead of an empty list", async (t) => {
  const { d1 } = await shop();
  const env = { DB: d1, META_ACCESS_TOKEN: 't', META_AD_ACCOUNT_ID_2: 'act_2' };
  let body: unknown = { error: { message: 'no' } };
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(body)));
  assert.deepEqual(await secondCampaigns(env, DAY, DAY), { rows: null, error: 'no' });
  const two = (v: string) => [{ action_type: 'omni_purchase', value: v }, { action_type: 'purchase', value: v }];
  body = { data: [{ date_start: DAY, campaign_id: '7', campaign_name: 'A', spend: '100', actions: two('2'), action_values: two('900') }, { date_start: DAY, campaign_id: '8', campaign_name: 'B', spend: '0' }] };
  assert.deepEqual((await secondCampaigns(env, DAY, DAY)).rows, [{ id: '7', name: 'A', spend: 100, purchases: 2, purchase_value: 900 }]);
});

test('near signs: where something like the sign is written, without the customer\'s name or address', () => {
  assert.deepEqual(nearSigns({ customer_name: 'สมชาย P.2', structural_address: { street: '15 ตึก P2 ชั้น 4' }, note: 'ok' }), ['customer_name: กกกกก P.2', 'structural_address.street: 9 กกก P2 กกกก 9']);
});
