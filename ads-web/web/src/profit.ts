// Profit per channel and per product (/catalog/profit). Facebook = Page365 orders (prices per item, the shop's
// per-order fees, Meta ad spend); TikTok / Shopee / Lazada = the platforms' money files (money.ts) with the items
// from the file or from the order-sheet rounds. Each order's money and fees are split over its items by value, so
// product rows add up to the channel totals. Cost: a Facebook bill costs what Page365 says it cost, the figure the
// overview and the monthly goal use, so every page shows the same profit (Benz 2026-12-25); the catalog's ทุน only says
// how it splits over the bill's products. Marketplace orders use the catalog's ทุน. Nothing here feeds the ads rules.
// Ads per product (/catalog/profit/sku): a campaign's spend goes to the products in the bills credited to it, by their
// sales; page two's spend (known per account only) goes over page two's bills the same way. What no bill can carry
// stays in `loose`, so products' net less loose = the total profit.

import type { ProfitData } from './api.ts';
import { overrideOf, skuKey, spuOf } from './catalog.ts';
import { labelFor, priceOf, type Lookup } from './purchase.ts';
import { channelOfStore, type Channel } from './sales.ts';

export interface ChannelProfit {
  channel: Channel;
  orders: number;
  pieces: number;
  revenue: number;
  /** Platform fees / the shop's per-order fees */
  fees: number;
  cost: number;
  ads: number;
  profit: number;
  /** Pieces whose cost is unknown (counted as 0) */
  unpriced: number;
  /** Marketplace orders seen on order sheets in this range without money from a file */
  noMoney: number;
  /** Some revenue is already after platform fees (a payout file) */
  netFiles: boolean;
  /** Some gross revenue had no fee columns */
  feesMissing: boolean;
}

export interface ProductProfit {
  key: string; label: string; tab: string; spu: string; known: boolean;
  /** `profit` is before ads; `net` = profit − ads */
  pieces: number; revenue: number; fees: number; cost: number; profit: number; ads: number; net: number; unpriced: number;
  channels: Partial<Record<Channel, number>>;
  /** The same numbers per SKU (size) */
  skus: SkuProfit[];
}
export type SkuProfit = Omit<ProductProfit, 'skus'> & { size: string };

/** Ad spend no product's bill can carry: `campaigns` = the ones without a credited bill. */
export interface LooseAds { total: number; campaigns: { id: string; name: string; spend: number }[] }
export interface ProfitResult { channels: ChannelProfit[]; products: ProductProfit[]; total: ChannelProfit; loose: LooseAds }

interface Line { sku: string; name: string; qty: number; value: number | null }

const emptyChannel = (channel: Channel): ChannelProfit => ({ channel, orders: 0, pieces: 0, revenue: 0, fees: 0, cost: 0, ads: 0, profit: 0, unpriced: 0, noMoney: 0, netFiles: false, feesMissing: false });

export function profit(d: ProfitData, lookup: Lookup, sell: Map<string, number>): ProfitResult {
  const channels = new Map<Channel, ChannelProfit>();
  const ch = (c: Channel) => { const x = channels.get(c) ?? emptyChannel(c); channels.set(c, x); return x; };
  const products = new Map<string, ProductProfit>();
  const skus = new Map<string, SkuProfit>();
  /** Each bill's parts, to put ad spend on later */
  interface Part { p: ProductProfit; s: SkuProfit; revenue: number }
  const byCampaign = new Map<string, Part[]>(), second: Part[] = [];

  /** Cost per line; with the bill's own cost the lines add up to it (unknown products take what the known ones leave). */
  function lineCosts(lines: Line[], billCost: number | null): (number | null)[] {
    const own = lines.map((l) => { const u = priceOf(l.sku, lookup).price; return u === null ? null : u * l.qty; });
    if (billCost === null) return own;
    const known = own.reduce((t: number, x) => t + (x ?? 0), 0), rest = billCost - known;
    const open = lines.reduce((t, l, i) => t + (own[i] === null ? l.qty : 0), 0);
    if (open > 0 && rest >= 0) return own.map((x, i) => x ?? (rest * lines[i].qty) / open);
    if (known > 0) return own.map((x) => ((x ?? 0) * billCost) / known);
    const qty = lines.reduce((t, l) => t + l.qty, 0);
    return lines.map((l) => (qty ? (billCost * l.qty) / qty : billCost / lines.length));
  }

  /** Split an order's revenue and fees over its lines (by value, else by sell price × qty, else by qty). */
  function book(channel: Channel, items: Line[], revenue: number, fees: number, billCost: number | null = null): Part[] {
    // A bill whose items couldn't be read still has its money: one row for it, no pieces.
    const lines = items.length ? items : [{ sku: '', name: '(อ่านรายการสินค้าไม่ได้)', qty: 0, value: null }];
    const costs = lineCosts(lines, billCost);
    const c = ch(channel);
    c.orders++;
    c.revenue += revenue;
    c.fees += fees;
    const weights = lines.map((l) => {
      if (l.value !== null && l.value > 0) return l.value;
      const r = lookup.rows.get(skuKey(l.sku));
      const p = r ? overrideOf(r, sell) ?? r.price : null;
      return p && p > 0 ? p * l.qty : 0;
    });
    const useQty = weights.every((w) => w === 0) || weights.some((w, i) => w === 0 && lines[i].qty > 0);
    const w = lines.every((l) => l.qty === 0) ? lines.map(() => 1) : useQty ? lines.map((l) => l.qty) : weights;
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    return lines.map((l, i) => {
      const share = w[i] / sum;
      const r = lookup.rows.get(skuKey(l.sku));
      const key = r ? `${r.tab}|${spuOf(r.sku)}` : `?${l.sku ? spuOf(l.sku) : l.name}`; // not in the catalog: still one row for all its sizes
      const p = products.get(key) ?? {
        key, label: r ? labelFor(r, 'warehouse', lookup) : (l.name || l.sku || '(ไม่มี SKU)'), tab: r?.tab ?? '', spu: r ? spuOf(r.sku) : '', known: !!r,
        pieces: 0, revenue: 0, fees: 0, cost: 0, profit: 0, ads: 0, net: 0, unpriced: 0, channels: {}, skus: [],
      };
      const skuId = `${key}|${skuKey(r?.sku ?? l.sku)}`;
      const { skus: _, ...blank } = p;
      const s: SkuProfit = skus.get(skuId) ?? { ...blank, key: skuId, spu: r?.sku ?? l.sku, size: r?.size || (l.sku !== spuOf(l.sku) ? l.sku.split('-').at(-1)! : ''), pieces: 0, revenue: 0, fees: 0, cost: 0, ads: 0, unpriced: 0, channels: {} };
      if (!skus.has(skuId)) { skus.set(skuId, s); p.skus.push(s); }
      const cost = costs[i];
      for (const x of [p, s]) {
        x.pieces += l.qty;
        x.revenue += revenue * share;
        x.fees += fees * share;
        x.channels[channel] = (x.channels[channel] ?? 0) + l.qty;
        if (cost === null) x.unpriced += l.qty; else x.cost += cost;
      }
      c.pieces += l.qty;
      if (cost === null) c.unpriced += l.qty; else c.cost += cost;
      products.set(key, p);
      return { p, s, revenue: revenue * share };
    });
  }

  for (const o of d.page365) {
    // Page365's item price is already the line total ("x3 THB 1107"), not a price per piece.
    const parts = book('Facebook', o.items.map((i) => ({ sku: i.sku, name: i.name, qty: Number(i.qty) || 0, value: Number(i.price) || 0 })), o.total, o.fee, o.cost ?? null);
    if (o.campaign) byCampaign.set(o.campaign, [...(byCampaign.get(o.campaign) ?? []), ...parts]);
    if (o.page === 'second') second.push(...parts);
  }

  // Items per marketplace order from the order-sheet rounds; `inRange` = it first appeared in this range.
  const sheetByOrder = new Map<string, { store: string; inRange: boolean; lines: Line[] }>();
  for (const s of d.sheetItems) {
    const x = sheetByOrder.get(s.order_no) ?? { store: s.store, inRange: s.date >= d.from && s.date <= d.to, lines: [] };
    x.lines.push({ sku: s.sku, name: '', qty: Number(s.qty) || 0, value: null });
    sheetByOrder.set(s.order_no, x);
  }
  const withMoney = new Set<string>();
  for (const o of d.marketplace) {
    withMoney.add(o.order_no);
    const sheet = sheetByOrder.get(o.order_no);
    const channel: Channel = sheet ? channelOfStore(sheet.store) === 'อื่นๆ' ? o.platform : channelOfStore(sheet.store) : o.platform;
    const lines: Line[] = o.items?.length ? o.items.map((i) => ({ sku: i.sku, name: '', qty: i.qty, value: i.amount })) : sheet?.lines ?? [];
    const fees = o.kind === 'gross' ? o.fees ?? 0 : 0;
    const c = ch(channel);
    if (o.kind === 'net') c.netFiles = true;
    if (o.kind === 'gross' && o.fees === null) c.feesMissing = true;
    book(channel, lines, o.amount, fees);
  }
  for (const [no, s] of sheetByOrder) {
    if (withMoney.has(no) || !s.inRange) continue;
    ch(channelOfStore(s.store)).noMoney++;
  }

  // Ad spend only for days whose Page365 orders are in (else a day's spend would count with none of its sales).
  const uploaded = new Set(d.page365Days);
  const ads = (d.spend ?? []).filter((x) => uploaded.has(x.date)).reduce((t, x) => t + x.spend, 0);
  if (ads) ch('Facebook').ads = ads;
  /** Puts spend on the parts by their sales (by count when they sold for 0); false when there is nothing to carry it. */
  const charge = (parts: Part[], spend: number): boolean => {
    if (!parts.length) return false;
    const sum = parts.reduce((t, x) => t + x.revenue, 0);
    for (const x of parts) { const a = spend * (sum > 0 ? x.revenue / sum : 1 / parts.length); x.p.ads += a; x.s.ads += a; }
    return true;
  };
  const loose: LooseAds = { total: ads, campaigns: [] };
  if (d.spend) for (const c of d.campaigns ?? []) {
    if (charge(byCampaign.get(c.id) ?? [], c.spend)) loose.total -= c.spend; else loose.campaigns.push(c);
  }
  const ads2 = d.spend && d.split?.on ? (d.spend2 ?? []).filter((x) => uploaded.has(x.date)).reduce((t, x) => t + x.spend, 0) : 0;
  if (ads2) { if (charge(second, ads2)) loose.total -= ads2; else loose.campaigns.push({ id: 'page-second', name: 'แอดเพจสอง (ยังไม่มีบิล)', spend: ads2 }); }
  if (Math.abs(loose.total) < 1) loose.total = 0; // daily totals are rounded to the satang
  loose.campaigns.sort((a, b) => b.spend - a.spend);

  const order: Channel[] = ['Facebook', 'TikTok', 'Shopee', 'Lazada', 'อื่นๆ'];
  const list = order.map((c) => channels.get(c)).filter((c): c is ChannelProfit => !!c);
  for (const c of list) c.profit = c.revenue - c.fees - c.cost - c.ads;
  const total = list.reduce((t, c) => ({
    ...t, orders: t.orders + c.orders, pieces: t.pieces + c.pieces, revenue: t.revenue + c.revenue, fees: t.fees + c.fees, cost: t.cost + c.cost,
    ads: t.ads + c.ads, profit: t.profit + c.profit, unpriced: t.unpriced + c.unpriced, noMoney: t.noMoney + c.noMoney,
    netFiles: t.netFiles || c.netFiles, feesMissing: t.feesMissing || c.feesMissing,
  }), emptyChannel('อื่นๆ'));
  const prods = [...products.values()];
  for (const x of [...prods, ...skus.values()]) { x.profit = x.revenue - x.fees - x.cost; x.net = x.profit - x.ads; }
  return { channels: list, products: prods.sort((a, b) => b.profit - a.profit), total, loose };
}
