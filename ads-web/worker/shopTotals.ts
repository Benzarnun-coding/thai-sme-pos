// The shop's money for a set of days, one definition for every place that shows it (Benz 2026-12-25: overview, daily
// sales, profit page and Discord each said something else for the same day). Shown totals = every Page365 bill of the
// shop, both Facebook pages and the ones without a page, less both ad accounts. The main page's part is kept beside it:
// the ads rules, break-evens and the budget cap still use only that (pageSplit.ts).

import type { OrderFees } from './db.ts';
import { orderFees, type StoredOrder } from './p365.ts';
import { isMain, PAGE_LABEL, PAGES, type SecondSpend, type ShopPage, type SplitState } from './pageSplit.ts';

export interface PagePart { page: ShopPage; orders: number; revenue: number }
export interface ShopTotals {
  revenue: number; orders: number; units: number; cost: number; fees: number; gross: number;
  ads: number; ads_main: number;
  /** null = page two's spend couldn't be read (then not taken off, and said so) */
  ads_second: number | null; ads_second_error: string | null;
  net: number;
  /** Main-page bills no ad could be credited for */
  organic_revenue: number; organic_orders: number;
  /** null while the pages aren't told apart */
  pages: PagePart[] | null;
}

const sumSpend = (rows: { date: string; spend: number }[], days: Set<string>) => rows.reduce((t, r) => t + (days.has(r.date) ? r.spend : 0), 0);

/** `days` = the days with a Page365 file: page two's spend only counts on those, like the main account's. */
export function shopTotals(orders: StoredOrder[], fees: OrderFees, adsMain: number, second: SecondSpend | null, days: string[], split: SplitState): ShopTotals {
  const sum = (f: (o: StoredOrder) => number) => orders.reduce((n, o) => n + f(o), 0);
  const revenue = sum((o) => o.total), cost = sum((o) => o.cost ?? 0), fee = sum((o) => orderFees(o, fees));
  const gross = revenue - cost - fee;
  const ads_second = !split.on || !second ? 0 : second.rows ? sumSpend(second.rows, new Set(days)) : null;
  const ads = adsMain + (ads_second ?? 0);
  const organic = orders.filter((o) => isMain(o) && o.match === 'none');
  return {
    revenue, orders: orders.length, units: sum((o) => o.units), cost, fees: fee, gross,
    ads, ads_main: adsMain, ads_second, ads_second_error: ads_second === null ? second?.error ?? 'อ่านไม่ได้' : null,
    net: gross - ads,
    organic_revenue: organic.reduce((n, o) => n + o.total, 0), organic_orders: organic.length,
    pages: split.on ? PAGES.map((page) => {
      const os = orders.filter((o) => (o.page ?? 'main') === page);
      return { page, orders: os.length, revenue: os.reduce((n, o) => n + o.total, 0) };
    }) : null,
  };
}

/** Each page's own board: its bills less its own ad account. The three add up to shopTotals; unknown bills have no ads. */
export function pageTotals(orders: StoredOrder[], fees: OrderFees, adsMain: number, second: SecondSpend | null, days: string[], split: SplitState): Record<ShopPage, ShopTotals> | null {
  if (!split.on) return null;
  const of = (page: ShopPage, ads: number, two: SecondSpend | null) => shopTotals(orders.filter((o) => (o.page ?? 'main') === page), fees, ads, two, days, split);
  return { main: of('main', adsMain, null), second: of('second', 0, second), unknown: of('unknown', 0, null) };
}

/** "เพจหลัก 193 บิล 98,701 · ไม่ทราบเพจ 16 บิล 9,299" (only pages that have bills). */
export const pagesLine = (pages: PagePart[] | null): string =>
  (pages ?? []).filter((p) => p.orders).map((p) => `${PAGE_LABEL[p.page]} ${p.orders} บิล ${Math.round(p.revenue).toLocaleString('th-TH')}`).join(' · ');
