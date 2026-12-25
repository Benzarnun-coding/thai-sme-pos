// Monthly net-profit goal (Benz, 14 Oct 2026: 120,000/month, raised to 200,000 on 3 Nov 2026; after product cost, per-order fees and ads) and the
// weekly cap check that goes with it: the shop-wide daily budget cap may grow 20% a week, only when the real
// 7-day MER (Page365 revenue ÷ Meta spend) is at least the MER the goal needs, and only after a button press.

import { orderFees, type StoredOrder } from './p365.ts';
import type { OrderFees } from './db.ts';

export interface Goal {
  /** Net profit per month (revenue − product cost − per-order fees − ads) */
  monthly_net: number;
  /** Real 7-day MER needed before the daily budget cap may grow */
  scale_mer: number;
  /** How much the cap grows per approved step (%) */
  scale_pct: number;
}
export const DEFAULT_GOAL: Goal = { monthly_net: 200_000, scale_mer: 3.86, scale_pct: 20 };

export interface DayNet { date: string; revenue: number; cost: number; fees: number; ads: number; net: number; orders: number; units: number; multi: number }

/** One uploaded day's real numbers. */
export function dayNet(date: string, orders: StoredOrder[], fees: OrderFees, ads: number): DayNet {
  const revenue = orders.reduce((t, o) => t + o.total, 0);
  const cost = orders.reduce((t, o) => t + (o.cost ?? 0), 0);
  const f = orders.reduce((t, o) => t + orderFees(o, fees), 0);
  return { date, revenue, cost, fees: f, ads, net: revenue - cost - f - ads, orders: orders.length, units: orders.reduce((t, o) => t + o.units, 0), multi: orders.filter((o) => o.units >= 2).length };
}

export interface GoalStatus {
  month: string;              // YYYY-MM
  goal: Goal;
  days_in_month: number;
  /** Days of the month so far (up to yesterday) */
  elapsed: string[];
  /** Of those, the days with a Page365 file */
  days: DayNet[];
  missing: string[];
  net: number;                // real net of the uploaded days
  revenue: number;
  ads: number;
  avg_net: number | null;     // per uploaded day
  /** Net if the rest of the month (and the missing days) runs at the average so far */
  projected: number | null;
  /** Per day for every day not yet counted (missing + remaining) to reach the goal */
  needed_per_day: number;
  /** Gross margin before ads of the uploaded days (revenue − cost − fees) ÷ revenue */
  gross_margin: number | null;
  mer: number | null;
  /** Revenue per day the goal needs at the current gross margin and scale MER */
  target_revenue_per_day: number | null;
  /** Real MER of the last 7 days (needs ≥ 6 uploaded days) */
  mer_7d: number | null;
  mer_7d_days: number;
  /** Share of orders with 2+ pieces (the admins' upsell), month so far and last 7 days; pieces per order */
  multi_share: number | null;
  multi_share_7d: number | null;
  units_per_order: number | null;
  /** Shown goal only: why page two's ad spend is missing from it (null = it is in) */
  second_error?: string | null;
  /** The month in 7-day blocks (1–7, 8–14, …): what each block should earn and what the uploaded days did */
  weeks: GoalWeek[];
}

export interface GoalWeek {
  from: string; to: string;
  /** Days of the block / days with a Page365 file */
  days: number; counted: number;
  /** Straight-line share of the monthly goal */
  target_net: number;
  /** Real net of the counted days; null when none */
  net: number | null;
  /** Per counted day */
  revenue_per_day: number | null; ads_per_day: number | null; mer: number | null;
  /** Per day this block needs at the month's gross margin and scale MER (same for every block) */
  target_revenue_per_day: number | null; target_ads_per_day: number | null;
  /** done = every day has passed; current = today is inside; future = not started */
  state: 'done' | 'current' | 'future';
}

/** 7-day blocks of a month with the plan (goal share, revenue and ads per day) next to the real numbers. */
export function goalWeeks(month: string, daysInMonth: number, elapsed: string[], days: DayNet[], goal: Goal, targetRevenue: number | null): GoalWeek[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const weeks: GoalWeek[] = [];
  for (let start = 1; start <= daysInMonth; start += 7) {
    const end = Math.min(start + 6, daysInMonth);
    const dates = Array.from({ length: end - start + 1 }, (_, i) => `${month}-${String(start + i).padStart(2, '0')}`);
    const got = dates.map((d) => byDate.get(d)).filter((d): d is DayNet => !!d);
    const sum = (k: 'net' | 'revenue' | 'ads') => got.reduce((t, d) => t + d[k], 0);
    const passed = dates.filter((d) => elapsed.includes(d)).length;
    weeks.push({
      from: dates[0], to: dates[dates.length - 1], days: dates.length, counted: got.length,
      target_net: (goal.monthly_net * dates.length) / daysInMonth,
      net: got.length ? sum('net') : null,
      revenue_per_day: got.length ? sum('revenue') / got.length : null,
      ads_per_day: got.length ? sum('ads') / got.length : null,
      mer: got.length && sum('ads') ? sum('revenue') / sum('ads') : null,
      target_revenue_per_day: targetRevenue,
      target_ads_per_day: targetRevenue ? targetRevenue / goal.scale_mer : null,
      state: passed === 0 ? 'future' : passed === dates.length ? 'done' : 'current',
    });
  }
  return weeks;
}

export function goalStatus(month: string, daysInMonth: number, elapsed: string[], days: DayNet[], last7: DayNet[], goal: Goal): GoalStatus {
  const sum = (k: keyof Omit<DayNet, 'date'>, list: DayNet[] = days) => list.reduce((t, d) => t + d[k], 0);
  const net = sum('net'), revenue = sum('revenue'), ads = sum('ads');
  const counted = new Set(days.map((d) => d.date));
  const missing = elapsed.filter((d) => !counted.has(d));
  const avg = days.length ? net / days.length : null;
  const uncounted = daysInMonth - days.length;
  const gross = revenue ? (revenue - sum('cost') - sum('fees')) / revenue : null;
  // Net = revenue × (gross − 1/MER) → revenue = net ÷ (gross − 1/MER)
  const perDay = goal.monthly_net / daysInMonth;
  const spread = gross !== null ? gross - 1 / goal.scale_mer : null;
  const r7 = sum('revenue', last7), a7 = sum('ads', last7);
  const targetRevenue = spread && spread > 0 ? perDay / spread : null;
  return {
    month, goal, days_in_month: daysInMonth, elapsed, days, missing, net, revenue, ads,
    avg_net: avg,
    projected: avg === null ? null : net + avg * uncounted,
    needed_per_day: uncounted > 0 ? Math.max(0, goal.monthly_net - net) / uncounted : 0,
    gross_margin: gross,
    mer: ads ? revenue / ads : null,
    target_revenue_per_day: targetRevenue,
    mer_7d: last7.length >= 6 && a7 ? r7 / a7 : null,
    mer_7d_days: last7.length,
    multi_share: sum('orders') ? sum('multi') / sum('orders') : null,
    multi_share_7d: sum('orders', last7) ? sum('multi', last7) / sum('orders', last7) : null,
    units_per_order: sum('orders') ? sum('units') / sum('orders') : null,
    weeks: goalWeeks(month, daysInMonth, elapsed, days, goal, targetRevenue),
  };
}

/** Next cap after one approved step, rounded to 100. */
export const nextCap = (cap: number, pct: number) => Math.round((cap * (1 + pct / 100)) / 100) * 100;

/** The last day a month's scoreboard counts: its last day when over, else yesterday (also for no, bad or future months). */
export function goalLastDay(month: string | null, yesterday: string): string {
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month >= yesterday.slice(0, 7)) return yesterday;
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** Month (YYYY-MM) a Bangkok date belongs to, its day count and its dates up to and including `last`. */
export function monthDates(last: string): { month: string; daysInMonth: number; dates: string[] } {
  const [y, m] = last.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dates: string[] = [];
  for (let d = 1; d <= Number(last.slice(8, 10)); d++) dates.push(`${last.slice(0, 8)}${String(d).padStart(2, '0')}`);
  return { month: last.slice(0, 7), daysInMonth, dates };
}
