// Looking at one Facebook page or both on the overview, /catalog/profit and /catalog/sales (worker/pageSplit.ts). A view is the same
// data with the other page's bills and ad spend taken out, so every total on the page is computed the usual way.
// Marketplaces (TikTok, Shopee…) belong to no Facebook page: they only show under "รวม".

import type { ProfitData, SalesData, ShopPage } from './api.ts';

export type PageView = 'main' | 'second' | 'all';
export const PAGE_VIEWS: [PageView, string][] = [['main', 'เพจหลัก'], ['second', 'เพจสอง'], ['all', 'รวม']];
export const PAGE_LABEL: Record<ShopPage, string> = { main: 'เพจหลัก', second: 'เพจสอง', unknown: 'ไม่ทราบเพจ' };
const pageOf = (o: { page?: ShopPage }): ShopPage => o.page ?? 'main';

/** `missing` = ad accounts whose spend couldn't be read: the profit shown is then before that spend, never "0 spent". */
export interface ProfitView { data: ProfitData; missing: { page: 'main' | 'second'; error: string }[] }

export function profitView(d: ProfitData, view: PageView | 'unknown'): ProfitView {
  const missing: ProfitView['missing'] = [];
  if (!d.split?.on) return { data: d, missing };
  const parts: { date: string; spend: number }[] = [];
  if (view === 'main' || view === 'all') { if (d.spend) parts.push(...d.spend); else missing.push({ page: 'main', error: d.spendError ?? '' }); }
  if (view === 'second' || view === 'all') { if (d.spend2) parts.push(...d.spend2); else missing.push({ page: 'second', error: d.spend2Error ?? '' }); }
  const got = view === 'unknown' || missing.length < (view === 'all' ? 2 : 1);
  return {
    data: {
      ...d,
      page365: view === 'all' ? d.page365 : d.page365.filter((o) => pageOf(o) === view),
      ...(view === 'all' ? {} : { marketplace: [], sheetItems: [] }),
      spend: got ? parts : null,
      ...(view === 'second' || view === 'unknown' ? { campaigns: [] } : {}),
      ...(view === 'main' || view === 'unknown' ? { spend2: null } : {}),
    },
    missing,
  };
}

export function salesView(d: SalesData, view: PageView): SalesData {
  if (!d.split?.on || view === 'all') return d;
  return {
    ...d, bigseller: [], bigsellerOrders: [], bigsellerDays: [],
    page365: d.page365.filter((r) => pageOf(r) === view), page365Orders: d.page365Orders.filter((r) => pageOf(r) === view),
  };
}

export const unknownOf = (d: { page365Orders: SalesData['page365Orders'] }) =>
  d.page365Orders.filter((o) => o.page === 'unknown').reduce((t, o) => ({ bills: t.bills + o.orders, total: t.total + (Number(o.total) || 0) }), { bills: 0, total: 0 });

/** The overview opens on the board looked at last, on this browser. */
export function savedPageView(): PageView {
  try { const v = localStorage.getItem('pageView'); return v === 'main' || v === 'second' ? v : 'all'; } catch { return 'all'; }
}
export function savePageView(v: PageView): void { try { localStorage.setItem('pageView', v); } catch { /* private mode */ } }
