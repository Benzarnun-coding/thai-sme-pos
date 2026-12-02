// Standing routing for /catalog/orders. Edit OWNER_ROUTES — that list is the whole policy.
// Applied at upload, after a size rule or a supplier saved on the page ("จำไว้ทุกวัน"), and before the
// sheet's ร้านค้า column and the warehouse tab. A move on this round (applyMoves) still wins.
// A line already claimed by พี่เปีย / GoSell stock is not re-routed. PK stock that cannot cover a line
// already sent to PK still goes to PK_SHORT_SHOP in purchase.ts (ส.ประสาน until that constant changes).
//
// Model codes, not stray numbers: 101 / 101/x / a SKU stem 101, 1011, 1012… (1011-CM-BL). A size of 1011
// does not match. 200 means 200, 200-3, 200-4, 200-5 (SKU stems 200, 2003, 2004, 2005), sizes 28–36 only.

export const PACK_GROUP = 'แพคของPK';

export interface RouteCtx {
  sku: string;
  code: string;
  name: string;
  option: string;
  size: string;
  tab: string;
  wh: string;
  /** Sheet ร้านค้า when it is a real shop. Empty for a blank or a status such as เลิกผลิต. */
  shop: string;
  sheetStatus: string;
  inCatalog: boolean;
}

export interface OwnerRoute {
  id: string;
  /** On the line, and in the printed หมายเหตุ cell when it is short enough. */
  why: string;
  group: string;
  kind: 'supplier' | 'warehouse';
  match: (c: RouteCtx) => boolean;
  /** Appended on screen after " · " (the printed cell keeps `why` only). */
  detail?: (c: RouteCtx) => string;
}

/** Jewelry lives on the JW tab; its SKUs use warehouse code JW or CJ (the sheet's คู่มือ: tab JW → CJ). */
export function isJewelryRow(r: { tab: string; sku: string; wh?: string }): boolean {
  if (r.tab === 'JW') return true;
  const wh = (r.wh ?? '').trim();
  if (wh === 'JW' || wh === 'CJ' || /^jewelry$/i.test(wh)) return true;
  const loc = r.sku.split('-')[1]?.toUpperCase() ?? '';
  return loc === 'JW' || loc === 'CJ';
}

/** The other spelling of a jewelry SKU (CWRI39-JW-GD-10 ↔ CWRI39-CJ-GD-10). Null when it is not that pair. */
export function jewelryTwinSku(sku: string): string | null {
  const parts = sku.split('-');
  if (parts.length < 3) return null;
  const loc = parts[1].toUpperCase();
  if (loc !== 'JW' && loc !== 'CJ') return null;
  parts[1] = loc === 'JW' ? 'CJ' : 'JW';
  return parts.join('-');
}

/** SKU without a trailing size, so a size of 1011 is not read as model 101. */
function skuStem(sku: string): string {
  const parts = sku.split('-').filter(Boolean);
  if (parts.length >= 4) parts.pop();
  return parts.join('-');
}

function optionModel(option: string): string {
  const cut = option.lastIndexOf(',');
  return (cut >= 0 ? option.slice(0, cut) : option).trim();
}

/**
 * Where a model code is allowed to appear. A catalog row is identified by its code and SKU, not by words in the
 * description (those mention other models). A marketplace row has no code, so the product name and the option
 * (without the size after the last comma) count too.
 */
function hay(c: RouteCtx): string {
  const stem = `${skuStem(c.sku)} ${c.code}`;
  return c.inCatalog ? stem : `${stem} ${c.name} ${optionModel(c.option)}`;
}

function hasModel101(c: RouteCtx): boolean {
  const text = hay(c);
  if (/(?:^|[^A-Za-z0-9])101\/\d+(?![A-Za-z0-9])/.test(text)) return true;
  // 101-CM-BL, 1011-CM-BL, 1012-PK-NV: model 101 / 101/x as a SKU stem, not a bare number.
  if (/(?:^|[^A-Za-z0-9])101\d*-[A-Za-z]/.test(text)) return true;
  // Bare 101 as its own token. "101 บาท" is a price.
  return /(?:^|[^A-Za-z0-9])101(?![A-Za-z0-9])(?!\s*(?:บาท|฿))/.test(text);
}

const PREFIX_501 = new Set(['5011', '5012', '5013']);

function has501Family(c: RouteCtx): boolean {
  const prefix = c.sku.split('-')[0]?.toUpperCase() ?? '';
  if (PREFIX_501.has(prefix)) return true;
  if (/^501\/[123]$/i.test(c.code.trim())) return true;
  return !c.inCatalog && /(?:^|[^A-Za-z0-9])501\/[123](?![A-Za-z0-9])/.test(hay(c));
}

function hasL68(c: RouteCtx): boolean {
  return /(?:^|[^A-Za-z0-9])L68(?![A-Za-z])/i.test(hay(c));
}

const PREFIX_200 = new Set(['200', '2003', '2004', '2005']);

function has200Family(c: RouteCtx): boolean {
  const prefix = c.sku.split('-')[0]?.toUpperCase() ?? '';
  if (PREFIX_200.has(prefix)) return true;
  if (/^200(?:[-/][345])?$/i.test(c.code.trim())) return true;
  return !c.inCatalog && /(?:^|[^A-Za-z0-9])200[-/][345](?![A-Za-z0-9])/.test(hay(c));
}

function sizeIn(size: string, min: number, max: number): boolean {
  const t = size.trim();
  if (!/^\d+(?:\.\d+)?$/.test(t)) return false;
  const n = Number(t);
  return n >= min && n <= max;
}

/**
 * First match wins. `why` is kept to 16 characters so it fits the one-line หมายเหตุ cell on the printed sheet.
 * To send a model somewhere else, add a row or edit `group`. A size rule or "จำไว้ทุกวัน" still overrides a row here.
 */
export const OWNER_ROUTES: OwnerRoute[] = [
  {
    id: 'jewelry',
    why: 'กฎ: แพคของPK',
    group: PACK_GROUP,
    kind: 'warehouse',
    match: (c) => c.inCatalog && isJewelryRow(c),
  },
  {
    id: 'model-101',
    why: 'กฎ: 101→CM',
    group: 'CM',
    kind: 'warehouse',
    match: hasModel101,
  },
  {
    id: 'model-501-big',
    why: 'กฎ: 501 38-44',
    group: 'J.BIG',
    kind: 'supplier',
    // 501/1, 501/2, 501/3 — SKU stems 5011, 5012, 5013 — any warehouse (5012-PK-NV, 5012-BB-NV), sizes 38 through 44.
    match: (c) => has501Family(c) && sizeIn(c.size, 38, 44),
  },
  {
    id: 'model-l68',
    why: 'กฎ: L68→J.BIG',
    group: 'J.BIG',
    kind: 'supplier',
    match: hasL68,
  },
  {
    id: 'model-200-pk',
    why: 'กฎ: 200 28-36',
    group: 'PK',
    kind: 'warehouse',
    // 200, 200-3, 200-4, 200-5. Sizes outside 28–36 stay on the sheet. Short PK stock: PK_SHORT_SHOP in purchase.ts.
    match: (c) => has200Family(c) && sizeIn(c.size, 28, 36),
  },
  {
    id: 'bb-no-shop',
    why: 'กฎ: BB→J.BIG',
    group: 'J.BIG',
    kind: 'supplier',
    // What used to be the card "BB · ยังไม่ระบุร้าน", including a status such as เลิกผลิต.
    match: (c) => c.inCatalog && c.tab === 'BB' && !c.shop,
    detail: (c) => (c.sheetStatus ? `ชีต: ${c.sheetStatus}` : ''),
  },
];

export interface OwnerHit { id: string; group: string; kind: 'supplier' | 'warehouse'; why: string }

export function matchOwnerRoute(c: RouteCtx, warehouses: Set<string> = new Set()): OwnerHit | null {
  for (const rule of OWNER_ROUTES) {
    if (!rule.match(c)) continue;
    const extra = rule.detail?.(c) ?? '';
    return {
      id: rule.id,
      group: rule.group,
      kind: warehouses.has(rule.group) ? 'warehouse' : rule.kind,
      why: extra ? `${rule.why} · ${extra}` : rule.why,
    };
  }
  return null;
}
