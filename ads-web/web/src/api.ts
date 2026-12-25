// Typed client for the Worker API. Types mirror worker/model.ts and ads-engine/src/types.ts (the UI never imports worker code).
import type { MoneyMap, MpOrder, Platform } from './money.ts';
import type { WebSku } from './catalog.ts';
import type { ShopLoc } from './stockLocs.ts';

export type Level = 'campaign' | 'adset';
export type Window = 'today' | 'yesterday' | 'last_3d' | 'last_7d' | 'last_14d' | 'last_30d';
export type Metric = 'spend' | 'impressions' | 'clicks' | 'ctr' | 'cpc' | 'frequency' | 'purchases' | 'cpa' | 'roas' | 'messages' | 'cost_per_message';
export type Op = '>' | '>=' | '<' | '<=';
export type ActionType = 'pause' | 'enable' | 'budget_pct' | 'notify' | 'move';
export type Mode = 'stage' | 'custom' | 'off';

export interface Rule {
  id: string;
  description?: string;
  level: Level;
  window: Window;
  metric: Metric;
  op: Op;
  value: number;
  value_mode?: 'abs' | 'x_breakeven';
  min_spend?: number;
  min_purchases?: number;
  /** only campaigns whose daily budget is at most this */
  max_budget?: number;
  /** move rules only */
  min_days_in_stage?: number;
  action: { type: ActionType; pct?: number; to?: string; up_to?: number };
  cooldown_hours?: number;
  enabled?: boolean;
}

export interface Product { tab: string; code: string }
export interface Tier { units: number; price: number }
export interface CostTier { units: number; price: number; cost: number }

export interface Section {
  id: string;
  name: string;
  keywords: string[];
  products: Product[];
  tiers: Tier[];
  units_per_order: number;
  extra_cost_per_order: number;
  price_per_order: number | null;
  sort: number;
}

export interface Stage {
  id: string;
  name: string;
  description: string;
  rules: Rule[];
  automation: boolean;
  sort: number;
}

export interface Metrics {
  spend: number; impressions: number; clicks: number; ctr: number; cpc: number; frequency: number;
  purchases: number; purchase_value: number; cpa: number | null; roas: number; messages: number; cost_per_message: number | null;
}

export interface Totals { spend: number; purchases: number; purchase_value: number; impressions: number; clicks: number }

export interface SectionView extends Section {
  totals: Totals;
  economics: {
    cost_per_unit: number | null; price_per_unit_min: number | null; price_per_unit_max: number | null;
    /** catalog = raw ทุน from the catalog; typed = the cost typed on the Products page (catalog has no such code) */
    cost_from: 'catalog' | 'typed' | 'mixed' | null; catalog_codes: string[];
    price_source: 'tiers' | 'manual' | 'sheet' | null;
    breakeven_roas: number | null; breakeven_best: number | null; never_profitable: boolean;
    units_low: number | null; units_high: number | null;
    /** Conservative (cheapest price per piece) — profit_high is the best case */
    profit: number | null; profit_high: number | null;
    missing_products: Product[];
  };
  campaign_count: number;
}

export interface EntityView { id: string; name: string; status: string; daily_budget: number | null; metrics?: Metrics }

export interface CampaignView extends EntityView {
  section_id: string;
  pinned: boolean;
  stage_id: string | null;
  stage_since: string | null;
  mode: Mode;
  rules: Rule[] | null;
  /** Of its product line (7-day), null when no cost is linked */
  breakeven_roas: number | null;
  /** sheet = per-campaign promo costs from the team's sheet; product = the product line's cost */
  cost_source: 'sheet' | 'product' | null;
  cost_tiers: CostTier[] | null;
  /** Sheet block used, by exact name or the same name with another budget/version */
  cost_sheet_name: string | null;
  cost_match: 'exact' | 'similar' | null;
  /** Promo mix solved exactly (two promos) — profit is one number, not a range */
  cost_exact: boolean;
  /** orders = costed order by order from hourly purchases; estimate = from daily totals */
  cost_method?: 'orders' | 'estimate';
  tx?: { match_rate: number; orders: number; matched: number; days: number; window_days: number } | null;
  /** Promo prices read from the campaign name, e.g. 1 for 189, 3 for 549 */
  name_tiers: Tier[];
  /** Selling price per piece this campaign is costed with; null = no price anywhere */
  price_per_unit_min: number | null;
  price_per_unit_max: number | null;
  /** After product cost and ad spend over the window, conservative (most pieces at the cheapest promo price) */
  profit: number | null;
  profit_high: number | null;
  /** Estimated pieces sold (order value ÷ price per piece) */
  units_low: number | null;
  units_high: number | null;
  /** page365 = every day of the window uploaded: profit is the real orders credited to this campaign; meta = estimated from Meta's tags */
  profit_source?: 'meta' | 'page365';
  actual_orders?: number | null;
  actual_revenue?: number | null;
  adsets: EntityView[];
}

export interface Guardrails { max_change_pct_per_run: number; min_daily_budget: number; max_daily_budget: number; max_total_daily_budget: number; start_daily_budget?: number; winner_max_daily_budget?: number; increase_gap_hours?: number; free_increase_below?: number; brake_yesterday?: 'off' | 'dry' | 'on'; breakeven_source?: 'catalog' | 'orders'; morning_wait?: boolean }

export interface PageTotals { revenue: number; orders: number; units: number; cost: number; fees: number; gross: number; ads: number; net: number; organic_revenue: number; organic_orders: number;
  /** The same totals split by Facebook page (null = pages aren't split); ads_second null = page two's ad spend couldn't be read */
  pages: { page: ShopPage; orders: number; revenue: number }[] | null; ads_main: number; ads_second: number | null; ads_second_error: string | null }
/** `by_page` = each page's own board (worker/shopTotals.ts pageTotals); the three add up to the totals here. null = pages aren't split */
export interface OverviewActual extends PageTotals { dates: number; covered: number; by_page: Record<ShopPage, PageTotals> | null }
/** Page two's ad account over the window, from the day the pages were split (GET /api/page-two); campaigns null = couldn't be read */
export interface PageTwo extends SplitState { from: string; to: string; campaigns: { id: string; name: string; spend: number; purchases: number; purchase_value: number }[] | null; error: string | null }
export interface SignStep { page: number; next: number | null; checked: number; read: number; saved: number; fields: string[]; hits: { order_no: string; date: string; sign: string; field: string; was: ShopPage }[] }

export interface Overview {
  account: string;
  window: Window;
  /** Real orders (Page365) for the window's days that have an upload; null when none */
  actual: OverviewActual | null;
  /** Claude-pulled snapshot: read-only, only these windows have data */
  snapshot: { taken_at: string; windows: Window[] } | null;
  /** When this Meta data was fetched (the server reuses it for a few minutes) */
  meta_fetched_at: string;
  /** Meta refused (e.g. rate limit) and older data is shown */
  meta_warning: string | null;
  adjusted?: { purchases: number; value: number };
  settings: { dry_run: boolean; kill_switch: boolean; guardrails: Guardrails; cod_share_pct: number; cod_fee: number; cod: Cod };
  costs_loaded: number;
  last_run: { run_at: string; summary: string; dry_run: boolean } | null;
  stages: Stage[];
  sections: SectionView[];
  campaigns: CampaignView[];
}

export interface OrderFees { cod_pct: number; loss_pct: number; ship: number; vat_pct: number; vat_base: 'total' | 'goods' | 'after_ship'; bag: number }
export interface Goal { monthly_net: number; scale_mer: number; scale_pct: number }
export interface GoalDay { date: string; revenue: number; cost: number; fees: number; ads: number; net: number; orders: number; units: number; multi: number }
export interface GoalWeek {
  from: string; to: string; days: number; counted: number; target_net: number; net: number | null;
  revenue_per_day: number | null; ads_per_day: number | null; mer: number | null;
  target_revenue_per_day: number | null; target_ads_per_day: number | null; state: 'done' | 'current' | 'future';
}
export interface GoalStatus {
  month: string; goal: Goal; days_in_month: number; elapsed: string[]; days: GoalDay[]; missing: string[];
  net: number; revenue: number; ads: number; avg_net: number | null; projected: number | null; needed_per_day: number;
  gross_margin: number | null; mer: number | null; target_revenue_per_day: number | null; mer_7d: number | null; mer_7d_days: number; multi_share: number | null; multi_share_7d: number | null; units_per_order: number | null;
  /** Why page two's ad spend is missing from the net (null = it is in; absent = pages aren't split) */
  second_error?: string | null;
  weeks: GoalWeek[];
}
export interface Settings { dry_run: boolean; kill_switch: boolean; guardrails: Guardrails; sheet_id: string; sheet_tabs: string[]; cod_share_pct: number; cod_fee: number; ads_cost_sheet_id: string; ads_cost_tab: string; cost_editors: string[]; order_fees: OrderFees; goal: Goal }

export interface CostRow {
  tab: string; code: string; name: string; sku_count: number; avg_cost: number; min_cost: number; max_cost: number; avg_price: number;
  /** The catalog's raw ทุน the ads pages use instead of avg_cost, when the catalog has this code */
  catalog_cost?: number | null; catalog_codes?: string[];
}
/** COD surcharge share/fee + per-order fees from settings.order_fees (pct of the order value, fixed baht) */
export interface Cod { share: number; fee: number; pct?: number; per_order?: number }

export interface Decision {
  rule_id: string;
  group?: string;
  entity: { level: Level; id: string; name: string; campaign_name: string };
  window: Window; metric: Metric; observed: number | null; threshold: number;
  action: { type: ActionType; pct?: number };
  plan: string; applied?: boolean; skipped_reason?: string; error?: string;
  before?: { status?: string; daily_budget?: number | null };
  after?: { status?: string; daily_budget?: number | null };
}

export interface MoveDecision extends Decision { move_from: string | null; move_to: string }

export interface RunReport {
  run_at: string; dry_run: boolean; entities_evaluated: number; decisions: Decision[]; moves?: MoveDecision[];
  totals: { daily_budget_before: number; daily_budget_after: number }; errors: string[]; notes: string[];
}

export interface RunRow { id: number; run_at: string; trigger: string; dry_run: boolean; summary: string; report: RunReport }
export interface AuditRow { id: number; at: string; actor: string; action: string; target: string; detail: string }

export type IdeaAction =
  | { type: 'move'; to: string }
  | { type: 'budget_pct'; pct: number }
  | { type: 'pause' }
  | { type: 'open_stage_tab'; tab: string };

export interface Idea {
  id: string;
  kind: 'declining' | 'rising' | 'underfunded' | 'money_sink' | 'no_sales' | 'fatigue' | 'weak_winner' | 'unassigned';
  severity: 'high' | 'medium' | 'low';
  campaign_id: string | null;
  campaign_name: string;
  title: string;
  detail: string;
  action: IdeaAction | null;
  facts: { label: string; value: string }[];
}

export interface PreviewItem {
  campaign_id: string; entity_id: string; level: Level; name: string;
  action: ActionType; plan: string; skipped_reason: string | null;
  after: { status?: string; daily_budget?: number | null } | null;
  move_to?: string;
}
export interface Preview { dry_run: boolean; kill_switch: boolean; items: PreviewItem[]; notes: string[] }

export interface DailyRow { date: string; spend: number; impressions: number; clicks: number; purchases: number; purchase_value: number }

export interface AdPost { ad_id: string; name: string; active: boolean; image: string | null; text: string | null; link: string | null }

export interface CampaignHistory {
  audit: AuditRow[];
  runs: { run_id: number; run_at: string; trigger: string; dry_run: boolean; plan: string; skipped_reason: string | null; applied: boolean; error: string | null }[];
}

export interface CampaignStats {
  breakeven_roas: number | null;
  cost_source: 'sheet' | 'product' | null;
  windows: { window: Window; metrics?: Metrics; profit_low: number | null; profit_high: number | null; units_low: number | null; units_high: number | null; method?: 'orders' | 'estimate'; match_rate?: number }[];
  meta_fetched_at: string;
}

export interface Competitor { id: string; name: string; page_url: string; page_id: string; notes: string; created_at: string }
export type AdFormat = '' | 'video' | 'image' | 'carousel';
export interface CompetitorAd {
  id: string; competitor_id: string; library_url: string; started_at: string | null; last_seen: string | null;
  status: 'active' | 'stopped'; format: AdFormat; promo: string; hook: string; notes: string; section_id: string | null; created_at: string;
}
export interface CompetitorCheck { id: number; competitor_id: string; checked_at: string; active_ads: number; note: string }
export interface CompetitorData { competitors: Competitor[]; ads: CompetitorAd[]; checks: CompetitorCheck[] }

export type SalesCalc =
  | { method: 'orders'; source: string; tiers: CostTier[]; orders: number; matched: number; match_rate: number; cost_ratio: number; units_per_baht: number }
  | { method: 'sheet_exact'; sheet_name: string; tiers: CostTier[]; mix: number[] }
  | { method: 'sheet_ratio'; sheet_name: string; tiers: CostTier[]; ratio_min: number; ratio_max: number }
  | { method: 'product'; product: string; cost_per_unit: number; price_min: number; price_max: number; cod_deducted: number; extra_per_order: number; fees: number }
  | { method: 'actual'; orders: number; customer: number; exact: number; approx: number; cost_known: number; shipping: number; goods: number; product_cost: number; fees: number }
  | { method: 'none'; reason: string };

export interface P365Upload { date: string; orders: number; uploaded_at: string; uploaded_by: string; credits: { customer: number; exact: number; approx: number; none: number }; revenue: number; units: number }
export interface P365Order { fees: number; order_no: string; date: string; created_at: string; total: number; subtotal: number | null; discount: number | null; shipping: number | null; cost: number | null; payment: string | null; paid_at: string | null; units: number; items: { code: string; sku: string; name: string; qty: number; price: number }[]; campaign_id: string | null; match: 'customer' | 'exact' | 'approx' | 'none' }
export interface P365FetchTotals { orders: number; revenue: number; units: number; shipping: number; cost: number; cost_known: number; cod: number; hashed: number }
export interface P365FetchJob {
  date: string; dry: boolean; started_at: string; finished_at: string | null; phase: string; page: number; requests: number; steps: number; error: string | null;
  read: number; pending: number; excluded: number;
  result: { saved: boolean; why: string; orders: number } | null;
  compare: { date: string; fetched: P365FetchTotals; file: P365FetchTotals | null; only_fetched: string[]; only_file: string[]; differ: { order_no: string; fields: string[] }[]; same_customer: number; other_customer: number; excluded: { stage: string; n: number }[] } | null;
}
export interface UploadedOrder { order_no: string; created_at: string; total: number; subtotal?: number | null; discount?: number | null; shipping?: number | null; cost?: number | null; payment?: string | null; paid_at?: string | null; item_detail?: string | null; profile_name?: string | null }

export interface SalesRow {
  date: string; campaign_id: string; name: string; stage_id: string | null;
  revenue: number; orders: number; spend: number; clicks: number;
  units_low: number | null; units_high: number | null;
  cost_low: number | null; cost_high: number | null;
  profit_low: number | null; profit_high: number | null;
  calc: SalesCalc;
}

export interface ActualSales { date: string; orders: number | null; pieces: number | null; revenue: number | null; note: string; updated_by: string; updated_at: string }

export interface ConversionOrder {
  hour: string; value: number; count: number;
  status: 'match' | 'mismatch' | 'no_value' | 'unsplit';
  sets: { units: number; price: number; cost: number }[]; cod: number; cost: number;
}
export type Role = 'owner' | 'admin' | 'costs' | 'viewer';
export interface User { email: string; role: Role; note: string; added_by: string; added_at: string; updated_at: string }
export interface AccessStatus { configured: boolean; policy_name: string | null; in_access: string[]; missing: string[]; extra: string[]; error: string | null }
export interface UsersData { users: User[]; owners: string[]; legacy_cost_editors: string[]; access: AccessStatus | null; me: string }

export interface WebhookStatus {
  configured: { app_secret: boolean; verify_token: boolean; app_id: boolean };
  callback_url: string;
  app_subscribed: boolean | null;
  page: { id: string; name: string; subscribed: boolean } | null;
  events_total: number;
  referrals_total: number;
  order_notes_total: number;
  echoes_total: number;
  last_echo_at: string | null;
  last_event_at: string | null;
  last_referral_at: string | null;
  last_order_note_at: string | null;
  echoes_missing: boolean;
  error: string | null;
}
export interface FillPlan {
  order: { id: number; no: number; stage: string } | null;
  lines: { code: string; sold_as?: string | null; size: string; qty: number; product_id: number | null; variant_id: number | null; sku: string | null; price: number | null; available: number | null }[];
  payment: 'cod' | 'transfer' | null; subtotal: number; shipping: number; discount: number; total: number | null; problems: string[]; said: string[];
  chat_total: number | null; bill_name: string | null; address: PlanAddress | null; warnings: string[]; notes?: string[];
}
export interface PlanAddress { name: string; phone: string; street: string; subdistrict: string; district: string; province: string; postal_code: string; from_image: boolean; source: 'page365' | 'chat' }
export interface NoteCheck {
  mid: string;
  fill: { at: string | null; by: string | null; order_no: number | null; error: string | null };
  at: string; text: string;
  items: { code: string; prefix: string; size: string; qty: number; catalog: { tab: string; sku: string; name: string; color: string; price: number | null; image: string; others: string[] } | null; sizes: string[] }[];
  unknown: string[]; payment: 'cod' | 'transfer' | null; total: number | null;
  order_no: string | null; order_total: number | null; order_items: { sku: string; qty: number }[];
  linked_by: 'customer' | 'total' | null;
  verdict: 'same' | 'diff_items' | 'diff_total' | 'unparsed' | 'no_order';
  missing: string[]; extra: string[];
}
export interface ReferralSummary { date: string; campaign_id: string | null; ad_id: string | null; ad_name: string | null; people: number; bought: number; events: number }

export interface ConversionCampaign {
  campaign_id: string; name: string; stage_id: string | null;
  tiers: CostTier[]; cost_source: 'sheet' | 'product' | null; cost_label: string;
  count: number; value: number; matched: number; match_rate: number;
  cost: number | null; spend: number | null; profit: number | null;
  orders: ConversionOrder[];
}

export interface BulkBudgetResult { id: string; name: string; from: number | null; to?: number; ok: boolean; message?: string }

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: any = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export interface CatalogTab { tab: string; gid: string; sort: number; skus: number; synced_at: string; synced_by: string }
export interface CatalogImage { key: string; tab: string; spu: string; url: string | null; uploaded: boolean; bytes: number; updated_by: string; updated_at: string }
export interface CatalogSupplier { key: string; tab: string; spu: string; shop: string; updated_by: string; updated_at: string }
/** A supplier for some sizes of one model. `rest` = every size the lists do not name ("ไซส์อื่น"). `sizes` is "28,29,38+". */
export interface CatalogSizeSupplier { key: string; tab: string; spu: string; sizes: string; rest: boolean; shop: string; updated_by: string; updated_at: string }
export interface CatalogPrice { key: string; tab: string; spu: string; price: number; updated_by: string; updated_at: string }
export interface CatalogAlias { alias: string; sku: string; force?: boolean; created_by: string; created_at: string }
export interface CatalogLabel { key: string; tab: string; spu: string; label: string; updated_by: string; updated_at: string }
export interface CatalogMeta { version: string; tabs: CatalogTab[]; web: WebSku[]; images: CatalogImage[]; suppliers: CatalogSupplier[]; supplier_sizes: CatalogSizeSupplier[]; prices: CatalogPrice[]; sell_prices: CatalogPrice[]; labels: CatalogLabel[]; aliases: CatalogAlias[]; sheet_configured: boolean }
/** Bills filled in after their day was read (worker/lateBills.ts) */
export interface LateJob { from: string; to: string; phase: string; error: string | null; started_at: string; days: { date: string; bills: number; total: number; no_customer: number }[]; result: { saved: boolean; why: string; orders: number } | null }

export type ShopPage = 'main' | 'second' | 'unknown';
export interface SplitState { on: boolean; since: string }
export interface PageBill { order_no: string; date: string; created_at: string; total: number; units: number; items: string; opener: string | null; auto_page: string | null; manual_page: ShopPage | null; manual_by: string | null }

/** /catalog/profit: Page365 orders (with the shop's per-order fee), marketplace money, order-sheet items, Meta spend. */
export interface ProfitData {
  from: string; to: string;
  page365: { order_no: string; date: string; total: number; fee: number; cost?: number | null; page?: ShopPage; campaign?: string; items: { sku: string; name: string; qty: number; price: number }[] }[];
  /** Two pages in one Page365 shop (worker/pageSplit.ts). On: `spend` = the main account, `spend2` = page two's (null = couldn't be read) */
  split?: SplitState; spend2?: { date: string; spend: number }[] | null; spend2Error?: string | null;
  marketplace: (MpOrder & { file: string })[];
  sheetItems: { order_no: string; date: string; store: string; sku: string; qty: number }[];
  spend: { date: string; spend: number }[] | null;
  spendError: string | null;
  /** The main account's spend per campaign, over the days that have a Page365 file */
  campaigns?: { id: string; name: string; spend: number }[];
  page365Days: string[];
  mpFiles: { file: string; orders: number; updated_by: string; updated_at: string }[];
}
export interface ImportMap { signature: string; map: MoneyMap; platform: Platform | 'auto'; updated_by: string; updated_at: string }
/** /catalog/stock: our own stock at พี่เปีย's BB branch ('pia') and in GoSell's warehouse ('gosell'). */
export interface StockReturnRow { id: number; loc: StockLoc; sku: string; qty: number; track_tail: string; status: 'pending' | 'approved' | 'rejected'; created_by: string; created_at: string; decided_by: string | null; decided_at: string | null }
export interface SheetReturnItem { sku: string; qty: number; loc: StockLoc | null; known: boolean }
export interface SheetReturnRow {
  id: number; order_id: string; tracks: string[]; condition: string; note: string; scanner: string; scanned_at: string;
  order_type: string; shop: string; items_raw: string; items: SheetReturnItem[]; problems: string[]; flags: string[];
  sheet_rows: number[]; sheet_status: string; status: 'pending' | 'approved' | 'rejected' | 'already';
  created_by: string; created_at: string; decided_by: string | null; decided_at: string | null;
}
export type StockLoc = 'pia' | 'gosell' | 'pk' | ShopLoc;
export interface StockItem { sku: string; code: string; size: string; sort: number; locs: StockLoc[] }
export interface StockMove { id: number; loc: StockLoc; sku: string; qty: number; kind: 'open' | 'in' | 'out' | 'adjust'; ref: string; date: string; note: string; created_by: string; created_at: string }
export interface StockData {
  items: StockItem[];
  balances: { loc: StockLoc; sku: string; qty: number }[];
  start: Partial<Record<StockLoc, string>>;
  moves: StockMove[];
  cut: { loc: StockLoc; order_no: string; sku: string; ref: string; qty: number }[];
  links: { loc: StockLoc; sku: string; stock_sku: string }[];
  /** The shops' SKUs that have stock entries (AR / BB / … tabs) */
  shops: { loc: StockLoc; sku: string; code: string | null; name: string | null; color: string | null; size: string | null }[];
}
export interface GosellCut { cut: { sku: string; qty: number }[]; orders: number; already: number; other: number }
/** A round's item that is not from the Bigseller file: a Facebook order line (Page365) or a line typed by hand. */
export interface PurchaseExtra { source: 'facebook' | 'manual'; order: string; sku: string; name: string; option: string; qty: number }
export type PurchaseKind = 'supplier' | 'warehouse' | 'unassigned' | 'review';
export interface SalesData {
  from: string; to: string;
  bigseller: { date: string; store: string; sku: string; qty: number }[];
  bigsellerOrders: { date: string; store: string; orders: number }[];
  page365: { date: string; sku: string; name: string; qty: number; page?: ShopPage }[];
  page365Orders: { date: string; orders: number; units: number; total: number; page?: ShopPage }[];
  split?: SplitState;
  bigsellerDays: string[];
  page365Days: string[];
}
export interface FoundOrder { upload_id: string; date: string; round: number; grp: string; kind: string; label: string; size: string; qty: number; sku: string; order_no: string; store: string | null; term: string }
export interface LedgerRow { upload_id: string; date: string; round: number; grp: string; kind: string; due: number; unpriced: number; paid: number | null; done: boolean; note: string; updated_by: string | null; updated_at: string | null }
export interface PurchaseUpload { id: string; date: string; round: number; file: string; pieces: number; review: number; missing: number; groups: { name: string; kind: PurchaseKind; pieces: number }[]; saved_by: string; saved_at: string }
export interface SavedPurchaseLine { grp: string; kind: PurchaseKind; sku: string; tab: string; label: string; size: string; qty: number; note: string; orders: string[]; missing: number; stores: Record<string, string>; price: number | null; price_source: string }
export type WebSkuInput = Omit<WebSku, 'created_by' | 'created_at' | 'updated_at'>;

export const api = {
  me: () => call<{ email: string; role: Role; mock: boolean }>('GET', '/api/me'),
  catalog: () => call<CatalogMeta>('GET', '/api/catalog'),
  catalogRows: (tab: string, after: string, version: string) =>
    call<{ rows: unknown[][]; next: string | null }>('GET', `/api/catalog/rows?tab=${encodeURIComponent(tab)}&after=${encodeURIComponent(after)}&v=${encodeURIComponent(version || 'none')}`),
  uploadCatalogImage: async (tab: string, spu: string, pics: { thumb: Blob; full: Blob }) => {
    const form = new FormData();
    form.set('tab', tab);
    form.set('spu', spu);
    form.set('thumb', pics.thumb, 'thumb.jpg');
    form.set('full', pics.full, 'full.jpg');
    const res = await fetch('/api/catalog/image', { method: 'POST', body: form });
    const data: any = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
    return data as { image: CatalogImage };
  },
  linkCatalogImage: (tab: string, spu: string, url: string) => call<{ image: CatalogImage }>('POST', '/api/catalog/image', { tab, spu, url }),
  deleteCatalogImage: (tab: string, spu: string) => call<{ ok: true }>('DELETE', `/api/catalog/image?tab=${encodeURIComponent(tab)}&spu=${encodeURIComponent(spu)}`),
  setAlias: (alias: string, sku: string, force = false) => call<{ alias: CatalogAlias | null }>('PUT', '/api/catalog/alias', { alias, sku, force }),
  setLabels: (items: { tab: string; spu: string; label: string }[]) => call<{ labels: CatalogLabel[] }>('PUT', '/api/catalog/label', { items }),
  setPrices: (items: { tab: string; spu: string; price: number | null }[]) => call<{ prices: CatalogPrice[] }>('PUT', '/api/catalog/price', { items }),
  setSellPrices: (items: { tab: string; spu: string; price: number | null }[]) => call<{ prices: CatalogPrice[] }>('PUT', '/api/catalog/sell-price', { items }),
  setSuppliers: (items: { tab: string; spu: string; shop: string }[]) => call<{ suppliers: CatalogSupplier[] }>('PUT', '/api/catalog/supplier', { items }),
  setSizeSuppliers: (body: { items: { tab: string; spu: string; rules: { sizes: string[]; rest?: boolean; shop: string }[] }[] }) =>
    call<{ supplier_sizes: CatalogSizeSupplier[] }>('PUT', '/api/catalog/supplier-sizes', body),
  purchases: () => call<{ uploads: PurchaseUpload[] }>('GET', '/api/purchase'),
  purchaseLines: (id: string) => call<{ lines: SavedPurchaseLine[]; extra: PurchaseExtra[] }>('GET', `/api/purchase/lines?id=${encodeURIComponent(id)}`),
  savePurchase: (p: { date: string; round: number; file: string; lines: unknown[]; items?: unknown[]; extra?: PurchaseExtra[] }) => call<{ upload: PurchaseUpload }>('PUT', '/api/purchase', p),
  setMissing: (id: string, items: { grp: string; sku: string; missing: number }[]) => call<{ missing: number }>('PUT', '/api/purchase/missing', { id, items }),
  stock: () => call<StockData>('GET', '/api/stock'),
  stockMoves: (loc: StockLoc, kind: 'in' | 'adjust' | 'open', date: string, note: string, items: { sku: string; qty: number }[]) =>
    call<{ saved: number }>('POST', '/api/stock/moves', { loc, kind, date, note, items }),
  addStockCode: (loc: StockLoc, code: string) => call<{ sizes: string[] }>('POST', '/api/stock/items', { loc, code }),
  removeStockCode: (loc: StockLoc, code: string) => call<{ removed: number }>('DELETE', `/api/stock/items?loc=${loc}&code=${encodeURIComponent(code)}`),
  deleteStockMove: (id: number) => call<{ ok: true }>('DELETE', `/api/stock/moves?id=${id}`),
  stockReturns: () => call<{ returns: StockReturnRow[] }>('GET', '/api/stock/returns'),
  addStockReturns: (loc: StockLoc, parcels: { hash: string; tail: string; items: { sku: string; qty: number }[] }[]) =>
    call<{ added: number; repeated: string[] }>('POST', '/api/stock/returns', { loc, parcels }),
  scanStockReturn: (hash: string, tail: string) => call<{ status: 'added'; items: { sku: string; qty: number; loc: StockLoc }[] } | { status: 'repeat' | 'notfound' } | { status: 'nostock' | 'pick'; skus: string[] }>('POST', '/api/stock/returns/scan', { hash, tail }),
  scanFacebookReturn: (fb: string) => call<{ status: 'added'; items: { sku: string; qty: number; loc: StockLoc }[] } | { status: 'repeat'; left?: number } | { status: 'notfound' } | { status: 'nostock' | 'pick'; skus: string[] }>('POST', '/api/stock/returns/scan', { fb }),
  decideStockReturn: (id: number, approve: boolean) => call<{ ok: true }>('POST', '/api/stock/returns/decide', { id, approve }),
  sheetReturns: () => call<{ returns: SheetReturnRow[]; can_write: boolean; sa_email: string }>('GET', '/api/stock/sheet-returns'),
  syncSheetReturns: () => call<{ added: number; updated: number; skipped: number; unmatched: number }>('POST', '/api/stock/sheet-returns/sync', {}),
  decideSheetReturns: (ids: number[], approve: boolean) =>
    call<{ decided: { ok: number; errors: { id: number; error: string }[] }; sheet: { ok: number; errors: { id: number; error: string }[] } }>('POST', '/api/stock/sheet-returns/decide', { ids, approve }),
  retrySheetReturnWrite: (id: number) => call<{ ok: true }>('POST', '/api/stock/sheet-returns/sheet', { id }),
  gosellCut: (file: string, lines: { order_no: string; sku: string; qty: number }[], dry: boolean) => call<GosellCut>('POST', '/api/stock/gosell', { file, lines, dry }),
  profit: (from: string, to: string) => call<ProfitData>('GET', `/api/profit?from=${from}&to=${to}`),
  importMaps: () => call<{ maps: ImportMap[] }>('GET', '/api/mp-import-maps'),
  saveImportMap: (signature: string, map: MoneyMap, platform: Platform | 'auto') => call<{ ok: true }>('PUT', '/api/mp-import-map', { signature, map, platform }),
  saveMpOrders: (file: string, orders: MpOrder[]) => call<{ saved: number }>('PUT', '/api/mp-orders', { file, orders }),
  p365Late: () => call<{ on: boolean; live: LateJob | null; dry: LateJob | null }>('GET', '/api/p365/late'),
  p365LateSwitch: (on: boolean) => call<{ on: boolean }>('PUT', '/api/p365/late', { on }),
  p365LateDry: (restart: boolean) => call<LateJob>('POST', '/api/p365/late', { restart }),
  pageSplit: (from: string, to: string) => call<SplitState & { bills: PageBill[] }>('GET', `/api/page-split?from=${from}&to=${to}`),
  pageTwo: (window: Window) => call<PageTwo>('GET', `/api/page-two?window=${window}`),
  pageSigns: (page: number, apply: boolean) => call<SignStep>('POST', '/api/page-split/signs', { page, apply }),
  pageSplitSwitch: (on: boolean) => call<SplitState & { dates: string[] }>('PUT', '/api/page-split', { on }),
  pageSplitRecredit: (date: string) => call<{ date: string }>('POST', '/api/page-split/recredit', { date }),
  choosePage: (order_no: string, page: ShopPage | null) => call<{ ok: true }>('PUT', '/api/page-split/bill', { order_no, page }),
  sales: (from: string, to: string) => call<SalesData>('GET', `/api/sales?from=${from}&to=${to}`),
  findOrders: (q: string) => call<{ terms: string[]; rows: FoundOrder[] }>('GET', `/api/purchase/find?q=${encodeURIComponent(q)}`),
  ledger: (days = 60) => call<{ since: string; rows: LedgerRow[] }>('GET', `/api/purchase/ledger?days=${days}`),
  savePayments: (id: string, items: { grp: string; paid: number | null; done: boolean; note: string }[]) => call<{ ok: true }>('PUT', '/api/purchase/payments', { id, items }),
  deletePurchase: (id: string) => call<{ ok: true }>('DELETE', `/api/purchase?id=${encodeURIComponent(id)}`),
  setCatalogSheet: (sheet: string) => call<{ ok: true }>('PUT', '/api/catalog/sheet', { sheet }),
  catalogSheetTabs: () => call<{ tabs: { tab: string; gid: string }[] }>('GET', '/api/catalog/sheet'),
  catalogCsv: async (gid: string) => {
    const res = await fetch(`/api/catalog/sheet/csv?gid=${encodeURIComponent(gid)}`);
    if (!res.ok) throw new Error(((await res.json().catch(() => null)) as any)?.error ?? `HTTP ${res.status}`);
    return res.text();
  },
  catalogSync: (b: { tab: string; gid: string; sort: number; rows: unknown[][]; remove: string[]; done: { skus: number } | null }) =>
    call<{ written: number; removed: number }>('POST', '/api/catalog/sync', b),
  addWebSkus: (items: WebSkuInput[]) => call<{ rows: WebSku[] }>('POST', '/api/catalog/web', { items }),
  updateWebSku: (sku: string, v: Partial<WebSkuInput>) => call<{ row: WebSku }>('PUT', `/api/catalog/web?sku=${encodeURIComponent(sku)}`, v),
  deleteWebSku: (sku: string) => call<{ ok: true }>('DELETE', `/api/catalog/web?sku=${encodeURIComponent(sku)}`),
  overview: (window: Window, fresh = false) => call<Overview>('GET', `/api/overview?window=${window}${fresh ? '&fresh=1' : ''}`),
  createSection: (s: Partial<Section>) => call<Section>('POST', '/api/sections', s),
  saveSection: (s: Section) => call<Section>('PUT', `/api/sections/${s.id}`, s),
  deleteSection: (id: string) => call<{ ok: true }>('DELETE', `/api/sections/${id}`),
  saveStage: (s: Stage) => call<Stage>('PUT', `/api/stages/${s.id}`, s),
  saveCampaign: (id: string, c: { name: string; section_id: string | null; stage_id: string | null; mode: Mode; rules: Rule[] | null }) =>
    call('PUT', `/api/campaigns/${id}`, c),
  setStatus: (id: string, status: 'ACTIVE' | 'PAUSED', name: string) => call('POST', `/api/entities/${id}/status`, { status, name }),
  setBudget: (id: string, amount: number, from: number | null, name: string) => call('POST', `/api/entities/${id}/budget`, { amount, from, name }),
  searchCosts: (q: string) => call<{ total: number; results: CostRow[] }>('GET', `/api/costs?q=${encodeURIComponent(q)}`),
  suggestCosts: (text: string) => call<{ total: number; results: CostRow[] }>('GET', `/api/costs?suggest=${encodeURIComponent(text)}`),
  webCosts: () => call<{ total: number; results: CostRow[] }>('GET', `/api/costs?tab=${WEB_TAB}`),
  saveWebCost: (c: { code: string; name: string; cost: number; price: number | null }) => call<{ ok: true }>('POST', '/api/costs', c),
  deleteWebCost: (code: string) => call<{ ok: true }>('DELETE', `/api/costs?code=${encodeURIComponent(code)}`),
  syncCostTab: (tab: string) => call<{ tab: string; codes: number; error?: string }[]>('POST', `/api/costs/sync?tab=${encodeURIComponent(tab)}`),
  run: (dry_run: boolean) => call<RunReport>('POST', '/api/run', { dry_run }),
  runs: () => call<RunRow[]>('GET', '/api/runs'),
  audit: () => call<AuditRow[]>('GET', '/api/audit'),
  settings: () => call<Settings>('GET', '/api/settings'),
  ideas: () => call<{ ideas: Idea[]; costs_loaded: boolean; meta_fetched_at: string; meta_warning: string | null }>('GET', '/api/ideas'),
  preview: () => call<Preview>('GET', '/api/preview'),
  daily: (id: string, window: Window) => call<{ days: DailyRow[] }>('GET', `/api/campaigns/${id}/daily?window=${window}`),
  posts: (id: string) => call<{ posts: AdPost[] }>('GET', `/api/campaigns/${id}/posts`),
  stats: (id: string) => call<CampaignStats>('GET', `/api/campaigns/${id}/stats`),
  actualSales: () => call<ActualSales[]>('GET', '/api/actual-sales'),
  saveActualSales: (date: string, v: { orders: number | null; pieces: number | null; revenue: number | null }) => call<{ ok: true }>('PUT', `/api/actual-sales/${date}`, v),
  conversions: (date: string, window: Window) => call<{ date: string; cod_fee: number; campaigns: ConversionCampaign[]; fetched_at: string }>('GET', `/api/conversions?date=${date}&window=${window}`),
  salesReport: (window: Window) => call<{ window: Window; rows: SalesRow[]; uploaded: string[]; second_error?: string | null; fetched_at: string; warning: string | null }>('GET', `/api/sales-report?window=${window}`),
  p365Excluded: () => call<{ bills: P365ExcludedBill[] }>('GET', '/api/p365/excluded'),
  excludeP365: (order_no: string, why: string) => call<{ ok: true }>('POST', '/api/p365/excluded', { order_no, why }),
  unexcludeP365: (order_no: string) => call<{ ok: true; note: string }>('DELETE', `/api/p365/excluded?order_no=${encodeURIComponent(order_no)}`),
  p365Uploads: (window: Window) => call<{ uploads: P365Upload[] }>('GET', `/api/p365?window=${window}`),
  p365Orders: (date: string) => call<{ date: string; fees: OrderFees; orders: P365Order[] }>('GET', `/api/p365/orders?date=${date}`),
  p365Upload: (orders: UploadedOrder[]) => call<{ dates: string[]; orders: number; errors: string[]; skipped: number; credits: Record<string, { customer: number; exact: number; approx: number; none: number }>; costs?: { changed: number; missing: string[] } | null }>('POST', '/api/p365/upload', { orders }),
  p365Recredit: (date: string) => call<{ date: string; credits: { customer: number; exact: number; approx: number; none: number } | null }>('POST', '/api/p365/recredit', { date }),
  users: () => call<UsersData>('GET', '/api/users'),
  addUser: (u: { email: string; role: Role; note: string }) => call<{ ok: true; sync: { ok: boolean; error?: string } | null }>('POST', '/api/users', u),
  updateUser: (email: string, u: { role: Role; note?: string }) => call<{ ok: true; sync: { ok: boolean; error?: string } | null }>('PUT', `/api/users/${encodeURIComponent(email)}`, u),
  removeUser: (email: string) => call<{ ok: true; sync: { ok: boolean; error?: string } | null }>('DELETE', `/api/users/${encodeURIComponent(email)}`),
  syncAccess: () => call<{ emails: string[] }>('POST', '/api/users/access-sync'),
  webhook: () => call<WebhookStatus>('GET', '/api/webhook'),
  orderNoteMisses: () => call<{ misses: { mid: string; at: string; text: string; alerted_at: string | null; resolved_at: string | null }[] }>('GET', '/api/order-notes/misses'),
  orderNoteDays: () => call<{ days: { date: string; notes: number }[] }>('GET', '/api/order-notes/days'),
  p365Fetch: () => call<{ on: boolean; live: P365FetchJob | null; dry: P365FetchJob | null }>('GET', '/api/p365/fetch'),
  p365FetchSwitch: (on: boolean) => call<{ on: boolean }>('PUT', '/api/p365/fetch', { on }),
  p365FetchDry: (date: string, restart = false) => call<P365FetchJob>('POST', '/api/p365/fetch/dry', { date, restart }),
  stockPush: () => call<StockPushState>('GET', '/api/stock-push'),
  stockPushMode: (mode: 'off' | 'dry' | 'live') => call<StockPushState>('PUT', '/api/stock-push', { mode }),
  stockPushRun: () => call<{ mode: string; read: number; sent: number; failed: number; skipped?: string } | null>('POST', '/api/stock-push/run'),
  p365Session: () => call<{ ok: boolean; error: string | null }>('GET', '/api/p365/session'),
  fillPlan: (mid: string) => call<FillPlan>('GET', `/api/order-notes/plan?mid=${encodeURIComponent(mid)}`),
  fillNote: (mid: string, opts: { address?: PlanAddress | null; allow_warnings?: boolean } = {}) => call<{ ok: true; order_no: number; total: number }>('POST', '/api/order-notes/fill', { mid, ...opts }),
  orderNotes: (date: string) => call<{ date: string; uploaded: boolean; orders: number; orders_without_note: number; notes: NoteCheck[] }>('GET', `/api/order-notes?date=${date}`),
  sendPostIdeas: () => call<{ sent: boolean; ideas: number }>('POST', '/api/post-ideas/send'),
  goal: (month?: string) => call<GoalStatus>('GET', `/api/goal${month ? `?month=${month}` : ''}`),
  goalScaleCheck: () => call<{ asked: boolean; reason: string }>('POST', '/api/goal/scale-check'),
  discordPersona: () => call<{ avatar: boolean; nick: boolean; error?: string }>('POST', '/api/discord/persona'),
  discordTest: (kind?: 'upload') => call<{ ok: true }>('POST', `/api/discord/test${kind ? `?kind=${kind}` : ''}`),
  setupWebhook: () => call<{ app: unknown; page: unknown }>('POST', '/api/webhook/setup'),
  adReferrals: (q: { date?: string; window?: Window }) => call<{ dates: string[]; rows: ReferralSummary[] }>('GET', `/api/ad-referrals?${q.date ? `date=${q.date}` : `window=${q.window ?? 'last_7d'}`}`),
  conversionHours: () => call<{ stored: number; of: number; dates: string[] }>('GET', '/api/conversion-hours'),
  syncConversionHours: () => call<{ fetched: string[]; missing: number; errors: string[] }>('POST', '/api/conversion-hours/sync'),
  campaignCosts: () => call<{ synced_at: string | null; campaigns: { name: string; tiers: CostTier[] }[] }>('GET', '/api/campaign-costs'),
  syncCampaignCosts: () => call<{ campaigns: number; error?: string }>('POST', '/api/campaign-costs/sync'),
  competitors: () => call<CompetitorData>('GET', '/api/competitors'),
  saveCompetitor: (c: Partial<Competitor>) => call<Competitor>('POST', '/api/competitors', c),
  deleteCompetitor: (id: string) => call<{ ok: true }>('DELETE', `/api/competitors/${id}`),
  saveCompetitorAd: (a: Partial<CompetitorAd>) => call<CompetitorAd>('POST', '/api/competitors/ads', a),
  deleteCompetitorAd: (id: string) => call<{ ok: true }>('DELETE', `/api/competitors/ads/${id}`),
  addCompetitorCheck: (id: string, active_ads: number, note: string) => call<{ ok: true }>('POST', `/api/competitors/${id}/checks`, { active_ads, note }),
  history: (id: string) => call<CampaignHistory>('GET', `/api/campaigns/${id}/history`),
  bulkStage: (items: { id: string; name: string }[], stage_id: string | null) => call<{ ok: true; changed: number }>('POST', '/api/bulk/stage', { items, stage_id }),
  bulkBudget: (items: { id: string; name: string }[], pct: number) => call<{ results: BulkBudgetResult[] }>('POST', '/api/bulk/budget', { items, pct }),
  saveSettings: (s: Settings) => call<Settings>('PUT', '/api/settings', s),
};

// ---- labels ----

/** Costs typed into the dashboard live under this pseudo tab (same as worker/model.ts). */
export const WEB_TAB = 'WEB';
/** The catch-all product line has a fixed meaning; its stored name is never shown. */
export const sectionName = (s: { id: string; name: string }) => (s.id === 'default' ? 'อื่นๆ (ไม่ตรงคำค้น)' : s.name);
export const tabLabel = (tab: string) => (tab === WEB_TAB ? 'กรอกในเว็บ' : tab);

export const WINDOW_LABEL: Record<Window, string> = {
  today: 'วันนี้', yesterday: 'เมื่อวาน', last_3d: '3 วัน', last_7d: '7 วัน', last_14d: '14 วัน', last_30d: '30 วัน',
};

/** A custom date range, written into the window string as Ads Manager's picker would: "range:since:until" (Bangkok, inclusive). */
export const rangeWindow = (since: string, until: string) => `range:${since <= until ? since : until}:${since <= until ? until : since}` as Window;
export function parseRange(w: string): { since: string; until: string } | null {
  const m = /^range:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(w);
  return m ? { since: m[1], until: m[2] } : null;
}
/** Label for any window, presets and custom ranges alike ("11 ต.ค.", "5–11 ต.ค.") */
export function windowLabel(w: Window): string {
  const r = parseRange(w);
  if (!r) return WINDOW_LABEL[w] ?? w;
  const fmt = (d: string, month = true) => new Date(`${d}T00:00:00+07:00`).toLocaleDateString('th-TH', { day: 'numeric', ...(month ? { month: 'short' } : {}), timeZone: 'Asia/Bangkok' });
  if (r.since === r.until) return fmt(r.since);
  return r.since.slice(0, 7) === r.until.slice(0, 7) ? `${fmt(r.since, false)}–${fmt(r.until)}` : `${fmt(r.since)} – ${fmt(r.until)}`;
}
export const METRIC_LABEL: Record<Metric, string> = {
  spend: 'ใช้จ่าย', impressions: 'Impressions', clicks: 'คลิก', ctr: 'CTR %', cpc: 'CPC', frequency: 'Frequency',
  purchases: 'ยอดซื้อ', cpa: 'ต้นทุน/ออเดอร์', roas: 'ROAS', messages: 'แชท', cost_per_message: 'ต้นทุน/แชท',
};
export const ACTION_LABEL: Record<ActionType, string> = {
  pause: 'หยุด', enable: 'เปิด', budget_pct: 'ปรับงบ %', notify: 'แจ้งเตือนอย่างเดียว', move: 'ย้ายไปกลุ่ม',
};
export const LEVEL_LABEL: Record<Level, string> = { campaign: 'แคมเปญ', adset: 'ad set' };
export const MODE_LABEL: Record<Mode, string> = { stage: 'ตามกลุ่ม', custom: 'กฎเฉพาะ', off: 'ไม่อัตโนมัติ' };

export interface P365ExcludedBill { order_no: string; date: string; total: number; units: number; why: string; by: string; at: string }

/** PK stock held at the Page365 bill (worker/stockPush.ts). */
export interface StockPushState {
  mode: 'off' | 'dry' | 'live'; from: string | null; by?: string; at?: string;
  log?: { id: number; at: string; mode: string; bill_no: number; action: string; payload: string; ok: number; response: string | null }[];
}
