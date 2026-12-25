// /catalog/stock — "สต็อก": our own stock of 5 models × sizes 28–36 in two places.
//   พี่เปีย (BB branch): cut by the order sheets — rows in the "พี่เปีย" group of a saved round, each order once.
//   GoSell (fulfillment): cut by the button on the GoSell page after a file (confirmed here).
// Received stock ("รับของเข้า") and count corrections ("ปรับยอด") are typed here. Replaces the "Stock BB" sheet.

import { useEffect, useMemo, useState } from 'react';
import { api, type SheetReturnRow, type StockPushState, type StockReturnRow, type GosellCut, type Role, type SalesData, type StockData, type StockItem, type StockLoc, type StockMove } from './api.ts';
import { coverDays, forecast, refill, sizeShares, type Forecast } from './forecast.ts';
import { compareSize, rowFromArray, type CatalogRow } from './catalog.ts';
import { isShopLoc, shopTab, SHOP_LABEL, SHOP_LOCS } from './stockLocs.ts';
import { num } from './fmt.ts';
import { missingOrderColumns, orderColumns, readOrderItems, roundLabel, thaiShortDate } from './purchase.ts';
import { normTrack, trackHash } from './returns.ts';
import { parseExport } from './gosell.ts';
import { readFirstSheet } from './xlsx.ts';
import { HomeLogo, SiteNav } from './SiteNav.tsx';
import { useUi } from './ui.tsx';

const LOC_LABEL: Record<StockLoc, string> = { pia: 'พี่เปีย (BB)', gosell: 'GoSell', pk: 'PK (โกดัง)', ...SHOP_LABEL };
const LOCS: StockLoc[] = ['pia', 'gosell', 'pk', ...SHOP_LOCS];
const KIND_LABEL: Record<StockMove['kind'], string> = { open: 'ยอดเริ่ม', in: 'ของเข้า', out: 'ออก', adjust: 'ปรับยอด' };
const LOW = 5;
const todayBkk = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const minusDays = (iso: string, d: number) => new Date(Date.parse(iso) - d * 86400_000).toISOString().slice(0, 10);
const TARGET_KEY = 'stock.targetDays';
const HISTORY_DAYS = 28;
const PAGE_SIZE = 30;

/** Forecast per model and days of cover per SKU, for one place (see forecast.ts for the method). */
interface Plan {
  models: Map<string, { f: Forecast; pieces: number }>;
  sku: Map<string, { rate: number; days: number | null; share: number }>;
  source: string;
}

function makePlan(items: StockItem[], sales: SalesData, loc: StockLoc, balance: Map<string, number>, links: Map<string, string>): Plan {
  const today = todayBkk();
  const age = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86400_000);
  const bySku = new Map(items.map((i) => [i.sku, i]));
  // พี่เปีย sells what TikTok/Shopee orders (order-sheet rounds); GoSell what Facebook orders (Page365); PK both.
  const bs = sales.bigseller.map((r) => ({ date: r.date, sku: r.sku, qty: Number(r.qty) || 0 }));
  const fb = sales.page365.map((r) => ({ date: r.date, sku: r.sku, qty: Number(r.qty) || 0 }));
  const rows = (loc === 'pia' ? bs : loc === 'gosell' ? fb : [...bs, ...fb]).map((r) => ({ ...r, sku: links.get(r.sku) ?? links.get(r.sku.toUpperCase()) ?? r.sku }));
  const both = sales.bigsellerDays.filter((d) => sales.page365Days.includes(d));
  const dataDays = (loc === 'pia' ? sales.bigsellerDays : loc === 'gosell' ? sales.page365Days : both.length >= 3 ? both : [...new Set([...sales.bigsellerDays, ...sales.page365Days])]).filter((d) => d < today);
  const perDay = new Map<string, Map<string, number>>(); // model → date → pieces
  const perSize = new Map<string, Map<string, number>>(); // model → size → pieces
  for (const r of rows) {
    const it = bySku.get(r.sku.toUpperCase()) ?? bySku.get(r.sku);
    if (!it || r.date >= today) continue;
    const d = perDay.get(it.code) ?? new Map<string, number>();
    d.set(r.date, (d.get(r.date) ?? 0) + r.qty);
    perDay.set(it.code, d);
    const z = perSize.get(it.code) ?? new Map<string, number>();
    z.set(it.size, (z.get(it.size) ?? 0) + r.qty);
    perSize.set(it.code, z);
  }
  const models = new Map<string, { f: Forecast; pieces: number }>();
  const sku = new Map<string, { rate: number; days: number | null; share: number }>();
  for (const code of [...new Set(items.map((i) => i.code))]) {
    const d = perDay.get(code) ?? new Map<string, number>();
    const f = forecast(dataDays.map((day) => ({ age: age(day), qty: d.get(day) ?? 0 })));
    models.set(code, { f, pieces: [...d.values()].reduce((a, b) => a + b, 0) });
    const sizes = items.filter((i) => i.code === code).map((i) => i.size);
    const shares = sizeShares(perSize.get(code) ?? new Map(), sizes);
    for (const i of items.filter((x) => x.code === code)) {
      // no balance here, or no sales to forecast from: no days shown (rather than a misleading "> 90 วัน")
      if (!balance.has(i.sku) || f.method === 'none' || f.mean === 0) continue;
      const share = shares.get(i.size) ?? 0;
      sku.set(i.sku, { rate: f.at(1) * share, days: coverDays(balance.get(i.sku) ?? 0, f, share), share });
    }
  }
  return { models, sku, source: loc === 'pia' ? 'TikTok/Shopee จากรอบใบสั่ง' : loc === 'gosell' ? 'Facebook จาก Page365' : 'TikTok/Shopee จากรอบใบสั่ง + Facebook จาก Page365' };
}

const daysText = (d: number | null) => (d === null ? '> 90 วัน' : d < 1 ? '< 1 วัน' : `~${Math.floor(d)} วัน`);
const daysClass = (d: number | null, target: number) => (d === null ? '' : d < 7 ? 'bad' : d < target ? 'warn' : 'good');
/** What the GoSell page hands over (same browser): the orders of the file it just made. */
export const GOSELL_HANDOFF = 'gosell.stockCut';
export interface GosellHandoff { file: string; at: string; lines: { order_no: string; sku: string; qty: number }[] }

type Mode = null | 'in' | 'adjust' | 'open';

export function StockApp() {
  useEffect(() => { document.title = 'สต็อก'; }, []);
  const { toast, confirm } = useUi();
  const [data, setData] = useState<StockData | null>(null);
  const [role, setRole] = useState<Role>('viewer');
  const [loc, setLoc] = useState<StockLoc>(() => {
    const q = new URLSearchParams(location.search);
    if (q.get('pk')) return 'pk';
    if (q.get('gosell')) return 'gosell';
    return 'pia';
  });
  const [mode, setMode] = useState<Mode>(null);
  const [page, setPage] = useState(0);
  const load = () => api.stock().then(setData).catch((e) => toast(e.message, 'bad'));
  const [sales, setSales] = useState<SalesData | null>(null);
  useEffect(() => { api.sales(minusDays(todayBkk(), HISTORY_DAYS), minusDays(todayBkk(), 1)).then(setSales).catch(() => {}); }, []);
  const [target, setTarget] = useState(() => { try { return Number(localStorage.getItem(TARGET_KEY)) || 14; } catch { return 14; } });
  useEffect(() => { try { localStorage.setItem(TARGET_KEY, String(target)); } catch { /* private mode */ } }, [target]);
  useEffect(() => { load(); api.me().then((m) => setRole(m.role)).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const canEdit = role === 'owner' || role === 'admin' || role === 'costs';
  const canOpen = role === 'owner' || role === 'admin';

  // the products this place keeps
  const items = useMemo(() => (data?.items ?? []).filter((i) => i.locs.includes(loc)), [data, loc]);
  const links = useMemo(() => new Map((data?.links ?? []).filter((k) => k.loc === loc).map((k) => [k.sku, k.stock_sku])), [data, loc]);
  // PK lists every code: in code order (200, 200/2 …); the 5-model places keep their own order
  const models = useMemo(() => { const c = [...new Set(items.map((i) => i.code))]; return loc === 'pk' ? c.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) : c; }, [items, loc]);
  const sizes = useMemo(() => [...new Set(items.map((i) => i.size))].sort(compareSize), [items]);
  const skuOf = (code: string, size: string) => items.find((i) => i.code === code && i.size === size)?.sku;
  const balance = useMemo(() => new Map((data?.balances ?? []).filter((b) => b.loc === loc).map((b) => [b.sku, b.qty])), [data, loc]);
  const shop = isShopLoc(loc);
  const started = !!data?.start[loc];
  const total = [...balance.values()].reduce((a, b) => a + b, 0);
  // A size with no entry at all is not kept at this place (e.g. 701/1 at พี่เปีย): shown as — rather than as sold out.
  const lowCount = items.filter((i) => balance.has(i.sku) && (balance.get(i.sku) ?? 0) <= LOW).length;
  const pages = Math.max(1, Math.ceil(models.length / PAGE_SIZE));
  const pageNo = Math.min(page, pages - 1);
  const shownModels = models.slice(pageNo * PAGE_SIZE, (pageNo + 1) * PAGE_SIZE);
  async function addCode() {
    const code = window.prompt(`รหัสสินค้าที่จะเพิ่มใน ${LOC_LABEL[loc]} (เช่น 502/1) · ไซส์ดึงจากแคตตาล็อกแท็บ PK`);
    if (!code?.trim()) return;
    try { const r = await api.addStockCode(loc, code.trim()); toast(`เพิ่ม ${code.trim()} ไซส์ ${r.sizes.join(', ')} · ยอดเริ่มต้นใช้ "ปรับยอด"`, 'ok'); load(); } catch (e: any) { toast(e.message, 'bad'); }
  }
  async function removeCode(code: string) {
    if (!(await confirm({ title: `เอา ${code} ออกจากสต็อก ${LOC_LABEL[loc]}?`, body: 'ประวัติเข้า-ออกยังอยู่ ถ้าเพิ่มรหัสนี้กลับมายอดจะกลับมาด้วย · ใบสั่งของจะไม่ตัดสต็อกรหัสนี้อีก', confirmLabel: 'เอาออก', tone: 'danger' }))) return;
    try { await api.removeStockCode(loc, code); toast(`เอา ${code} ออกแล้ว`, 'ok'); load(); } catch (e: any) { toast(e.message, 'bad'); }
  }
  const plan = useMemo(() => (data && sales ? makePlan(items, sales, loc, balance, links) : null), [data, sales, items, loc, balance, links]);

  return (
    <div className="app stock">
      <SiteNav current="/catalog/stock" />
      <header className="top">
        <div className="brand">
          <HomeLogo text="สต็อก" />
          <div>
            <h1>สต็อก</h1>
            <p className="muted small clip">{models.length} รุ่น · ไซส์ {sizes[0] ?? ''}–{sizes[sizes.length - 1] ?? ''} · พี่เปียและ PK ตัดตามใบสั่งของ (ใบ "พี่เปีย" / ใบ "PK") · GoSell ตัดเมื่อกดหลังทำไฟล์ GoSell · ร้าน AR/BB/BBW/BLD/BT/GG/CM/CN ใส่ของเข้าเอง แล้วตัดตามใบสั่งของ{links.size ? ` · ${loc === 'pia' ? '601/1–3 ตัดจาก 501/1–3' : ''}` : ''}</p>
          </div>
        </div>
      </header>

      <section className="card units-range">
        <div className="segmented" role="tablist" aria-label="สต็อกที่ไหน">
          {LOCS.map((l) => <button key={l} className={loc === l ? 'on' : ''} onClick={() => { setLoc(l); setMode(null); setPage(0); }}>{LOC_LABEL[l]}</button>)}
        </div>
        {data && shop && <span className="small muted">ไม่ต้องตั้งยอดเริ่ม · ใส่ของด้วย "รับของเข้า" / "ปรับยอด" · ตัดตามใบสั่งของ (แถวของ {shopTab(loc)} ที่มีสต็อกแล้ว) ตั้งแต่วันที่ใส่ของ</span>}
        {data && !shop && <span className="small muted">{started ? `ยอดเริ่ม ${thaiShortDate(data.start[loc]!)} · ${loc === 'gosell' ? 'ตัดเมื่อกดจากหน้า GoSell' : `ตัดจากใบ "${loc === 'pia' ? 'พี่เปีย' : 'PK'}" ตั้งแต่ ${thaiShortDate(nextDay(data.start[loc]!))}`}` : 'ยังไม่ได้ตั้งยอดเริ่ม'}</span>}
      </section>

      {loc === 'gosell' && canEdit && <GosellConfirm data={data} onDone={load} />}
      {loc === 'pk' && <StockPushBox owner={role === 'owner'} />}

      {data && shop && <ShopStock loc={loc} data={data} canEdit={canEdit} onChanged={load} />}

      {data && !shop && (
        <section className="card table-card">
          <div className="table-card-head">
            <h2>คงเหลือ {LOC_LABEL[loc]} <span className="muted small">{num(total)} ตัว{lowCount ? ` · เหลือ ≤ ${LOW} ตัว ${lowCount} ไซส์` : ''}</span></h2>
            {canEdit && !mode && (
              <div className="row-actions">
                {started && <button className="small primary" onClick={() => setMode('in')}>+ รับของเข้า</button>}
                {started && <button className="small" onClick={() => setMode('adjust')}>ปรับยอด (นับจริง)</button>}
                <button className="small" onClick={addCode}>+ เพิ่มรหัสสินค้า</button>
                {!started && canOpen && <button className="small primary" onClick={() => setMode('open')}>ตั้งยอดเริ่ม</button>}
              </div>
            )}
          </div>
          <div className="table-wrap">
            {mode ? (
              <StockForm mode={mode} loc={loc} models={shownModels} sizes={sizes} skuOf={skuOf} balance={balance}
                onCancel={() => setMode(null)} onSaved={() => { setMode(null); load(); }} />
            ) : (
              <table className="stock-grid">
                <thead><tr><th>รุ่น</th>{sizes.map((s) => <th key={s}>#{s}</th>)}<th>รวม</th>{canEdit && <th />}</tr></thead>
                <tbody>
                  {shownModels.map((m) => {
                    const row = sizes.map((s) => { const sku = skuOf(m, s); return sku && balance.has(sku) ? balance.get(sku)! : null; });
                    return (
                      <tr key={m}>
                        <td><b>{m}</b></td>
                        {row.map((q, i) => {
                          const p = plan?.sku.get(skuOf(m, sizes[i]) ?? '');
                          return (
                            <td key={sizes[i]} className={q === null ? 'muted' : q <= 0 ? 'out' : q <= LOW ? 'low' : ''}>
                              {q === null ? '—' : num(q)}
                              {q !== null && p && <div className={`stock-days ${daysClass(p.days, target)}`}>{daysText(p.days)}</div>}
                            </td>
                          );
                        })}
                        <td><b>{num(row.reduce<number>((a, b) => a + (b ?? 0), 0))}</b></td>
                        {canEdit && <td><button className="link small danger" title={`เอา ${m} ออกจากสต็อก`} aria-label={`เอา ${m} ออกจากสต็อก`} onClick={() => removeCode(m)}>🗑</button></td>}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr><td>รวม</td>{sizes.map((s) => <td key={s}>{num(models.reduce((t, m) => t + (balance.get(skuOf(m, s) ?? '') ?? 0), 0))}</td>)}<td>{num(total)}</td>{canEdit && <td />}</tr></tfoot>
              </table>
            )}
          </div>
          {!mode && pages > 1 && (
            <div className="row-actions" style={{ padding: 10, justifyContent: 'center' }}>
              <button className="small" disabled={pageNo === 0} onClick={() => setPage(pageNo - 1)}>‹ ก่อนหน้า</button>
              <span className="small muted">หน้า {pageNo + 1}/{pages} · {models.length} รหัส (หน้าละ {PAGE_SIZE}) · ยอดรวมท้ายตารางเป็นของทุกหน้า</span>
              <button className="small" disabled={pageNo >= pages - 1} onClick={() => setPage(pageNo + 1)}>ถัดไป ›</button>
            </div>
          )}
        </section>
      )}

      {canEdit && <SheetReturnsCard onDone={load} />}
      {data && (shop || started) && canEdit && <ReturnsCard data={data} loc={loc} canDecide={canOpen} onDone={load} />}

      {data && !shop && plan && <ForecastCard plan={plan} items={items} balance={balance} target={target} setTarget={setTarget} />}

      {data && <History data={data} loc={loc} canEdit={canEdit} onDelete={async (ids) => {
        if (!(await confirm({ title: 'ลบรายการนี้?', body: 'ยอดคงเหลือจะคำนวณใหม่โดยไม่มีรายการนี้', confirmLabel: 'ลบ', tone: 'danger' }))) return;
        try { for (const id of ids) await api.deleteStockMove(id); toast('ลบแล้ว', 'ok'); load(); } catch (e: any) { toast(e.message, 'bad'); load(); }
      }} />}
    </div>
  );
}

/** A shop's (AR / BB / …) stock: a list of the SKUs that have entries, typed in with received / counted. */
function ShopStock({ loc, data, canEdit, onChanged }: { loc: StockLoc; data: StockData; canEdit: boolean; onChanged: () => void }) {
  const [mode, setMode] = useState<'in' | 'adjust' | null>(null);
  const [q, setQ] = useState('');
  const balance = useMemo(() => new Map(data.balances.filter((b) => b.loc === loc).map((b) => [b.sku, b.qty])), [data, loc]);
  const rows = useMemo(() => data.shops.filter((r) => r.loc === loc), [data, loc]);
  const shown = rows.filter((r) => !q.trim() || `${r.sku} ${r.code ?? ''} ${r.name ?? ''} ${r.color ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const total = rows.reduce((t, r) => t + (balance.get(r.sku) ?? 0), 0);
  // like PK: one line per model (+ colour), sizes across the top (same size order as everywhere else)
  const grid = useMemo(() => {
    const lines = new Map<string, { key: string; label: string; bySize: Map<string, (typeof shown)[number]> }>();
    for (const r of shown) {
      const label = [r.code, r.color].filter(Boolean).join(' · ') || r.name || r.sku;
      const l = lines.get(label) ?? { key: label, label, bySize: new Map() };
      l.bySize.set(r.size || '', r);
      lines.set(label, l);
    }
    const sizes = [...new Set(shown.map((r) => r.size || ''))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : compareSize(a, b)));
    return { sizes, lines: [...lines.values()].sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })) };
  }, [shown]);
  useEffect(() => { setMode(null); setQ(''); }, [loc]);
  return (
    <section className="card table-card">
      <div className="table-card-head">
        <h2>คงเหลือ {LOC_LABEL[loc]} <span className="muted small">{num(rows.length)} SKU · {num(total)} ตัว · เลื่อนเมาส์ที่ตัวเลขเพื่อดู SKU</span></h2>
        {canEdit && !mode && (
          <div className="row-actions">
            <button className="small primary" onClick={() => setMode('in')}>+ รับของเข้า</button>
            <button className="small" onClick={() => setMode('adjust')}>ปรับยอด (นับจริง)</button>
          </div>
        )}
      </div>
      <p className="small muted po-hint">ที่มา: ของที่พิมพ์ใส่ที่นี่ − ชิ้นในใบสั่งของที่บันทึกแล้ว (แถวของแท็บ {shopTab(loc as any)} ในแคตตาล็อก{loc === 'bb' ? ' ทุกร้าน BB รวมเป็นยอดเดียว' : ''}) ไม่นับแถวที่ย้ายไปพี่เปีย / GoSell / เก็บตกแทน และชิ้นที่ติ๊ก "ของไม่มี"</p>
      {mode ? (
        <ShopForm mode={mode} loc={loc} rows={rows} balance={balance} onCancel={() => setMode(null)} onSaved={() => { setMode(null); onChanged(); }} />
      ) : (
        <>
          {rows.length > 6 && <div className="cat-price-actions"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหา SKU / รหัส / สี" /></div>}
          <div className="table-wrap">
            <table className="stock-grid">
              <thead><tr><th>รหัส</th>{grid.sizes.map((z) => <th key={z}>{z ? `#${z}` : '—'}</th>)}<th>รวม</th></tr></thead>
              <tbody>
                {grid.lines.map((l) => (
                  <tr key={l.key}>
                    <td><b>{l.label}</b></td>
                    {grid.sizes.map((z) => {
                      const r = l.bySize.get(z);
                      const n = r ? balance.get(r.sku) ?? 0 : null;
                      return <td key={z} title={r?.sku} className={n === null ? 'muted' : n <= 0 ? 'out' : n <= LOW ? 'low' : ''}>{n === null ? '—' : num(n)}</td>;
                    })}
                    <td><b>{num([...l.bySize.values()].reduce((t, r) => t + (balance.get(r.sku) ?? 0), 0))}</b></td>
                  </tr>
                ))}
                {!grid.lines.length && <tr><td colSpan={grid.sizes.length + 2} className="muted">{rows.length ? 'ไม่พบ' : 'ยังไม่มีสต็อก · กด "+ รับของเข้า" แล้วค้นหา SKU จากแคตตาล็อก'}</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/** Pick SKUs of the shop's catalog tab and type received pieces (in) or counted pieces (adjust → the difference is saved). */
function ShopForm({ mode, loc, rows, balance, onCancel, onSaved }: {
  mode: 'in' | 'adjust'; loc: StockLoc; rows: StockData['shops']; balance: Map<string, number>; onCancel: () => void; onSaved: () => void;
}) {
  const { toast } = useUi();
  const [catalog, setCatalog] = useState<CatalogRow[] | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>(() => (mode === 'adjust' ? rows.map((r) => r.sku) : []));
  const [vals, setVals] = useState<Map<string, string>>(() => new Map(mode === 'adjust' ? [...balance].map(([k, v]) => [k, String(v)]) : []));
  const [date, setDate] = useState(todayBkk());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const m = await api.catalog();
        const out: CatalogRow[] = [];
        for (let after = ''; ;) {
          const page = await api.catalogRows(shopTab(loc as any), after, m.version);
          for (const a of page.rows) out.push(rowFromArray(a));
          if (!page.next) break;
          after = page.next;
        }
        if (live) setCatalog(out);
      } catch (e: any) { toast(e.message, 'bad'); }
    })();
    return () => { live = false; };
  }, [loc]); // eslint-disable-line react-hooks/exhaustive-deps
  const bySku = useMemo(() => new Map((catalog ?? []).map((r) => [r.sku, r])), [catalog]);
  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t || !catalog) return [];
    const words = t.split(/\s+/);
    return catalog.filter((r) => !picked.includes(r.sku) && words.every((w) => `${r.sku} ${r.code} ${r.name} ${r.color} ${r.size}`.toLowerCase().includes(w))).slice(0, 12);
  }, [q, catalog, picked]);
  const label = (sku: string) => { const r = bySku.get(sku), s = rows.find((x) => x.sku === sku); const c = r ?? s; return c ? [c.code, c.color, c.size && `#${c.size}`].filter(Boolean).join(' ') || sku : sku; };
  // adjust: like PK — one line per model (+ colour), sizes across the top, a box in each cell
  const grid = useMemo(() => {
    const lines = new Map<string, { label: string; bySize: Map<string, string> }>();
    const sizeSet = new Set<string>();
    for (const sku of picked) {
      const c = bySku.get(sku) ?? rows.find((x) => x.sku === sku);
      const label = (c && ([c.code, c.color].filter(Boolean).join(' · ') || c.name)) || sku;
      const size = c?.size || '';
      const l = lines.get(label) ?? { label, bySize: new Map() };
      l.bySize.set(size, sku);
      lines.set(label, l);
      sizeSet.add(size);
    }
    const sizes = [...sizeSet].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : compareSize(a, b)));
    return { sizes, lines: [...lines.values()].sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })) };
  }, [picked, bySku, rows]);
  const changes = picked.map((sku) => {
    const v = (vals.get(sku) ?? '').trim();
    if (v === '') return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return null;
    const qty = mode === 'adjust' ? n - (balance.get(sku) ?? 0) : n;
    return qty ? { sku, qty } : null;
  }).filter((x): x is { sku: string; qty: number } => !!x);
  const sum = changes.reduce((t, x) => t + x.qty, 0);
  async function save() {
    if (!changes.length) return;
    setBusy(true);
    try {
      await api.stockMoves(loc, mode, date, note, changes);
      toast(mode === 'in' ? `รับของเข้า ${num(sum)} ตัว` : `ปรับยอด ${changes.length} SKU (${sum > 0 ? '+' : ''}${num(sum)})`, 'ok');
      onSaved();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  }
  return (
    <div className="stock-form">
      <p className="small"><b>{mode === 'in' ? 'รับของเข้า: ค้นหา SKU แล้วใส่จำนวนที่เข้ามา' : 'ปรับยอด: ใส่จำนวนที่นับได้จริง (บันทึกเฉพาะส่วนต่าง) · เพิ่ม SKU ใหม่ได้ด้วยการค้นหา'}</b></p>
      <div className="cat-price-actions">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={catalog ? `ค้นหา SKU / รหัส / สี ในแท็บ ${shopTab(loc as any)}` : 'กำลังโหลดแคตตาล็อก…'} disabled={!catalog} autoFocus />
      </div>
      {found.length > 0 && (
        <ul className="small">
          {found.map((r) => (
            <li key={r.sku}><button className="small" onClick={() => { setPicked((p) => [...p, r.sku]); setQ(''); }}>+ เพิ่ม</button> <code>{r.sku}</code> · {r.code} {r.color} #{r.size}</li>
          ))}
        </ul>
      )}
      {picked.length > 0 && mode === 'adjust' && (
        <div className="table-wrap">
          <table className="stock-grid">
            <thead><tr><th>รหัส</th>{grid.sizes.map((z) => <th key={z}>{z ? `#${z}` : '—'}</th>)}</tr></thead>
            <tbody>
              {grid.lines.map((l) => (
                <tr key={l.label}>
                  <td><b>{l.label}</b></td>
                  {grid.sizes.map((z) => {
                    const sku = l.bySize.get(z);
                    return (
                      <td key={z} title={sku}>
                        {sku ? <input inputMode="numeric" aria-label={`${l.label} #${z}`} value={vals.get(sku) ?? ''} placeholder={String(balance.get(sku) ?? 0)}
                          onChange={(e) => setVals((x) => new Map(x).set(sku, e.target.value.replace(/[^\d-]/g, '')))} /> : '—'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {picked.length > 0 && mode === 'in' && (
        <table className="data-table">
          <thead><tr><th>SKU</th><th>สินค้า</th><th className="num">เข้า</th><th /></tr></thead>
          <tbody>
            {picked.map((sku) => (
              <tr key={sku}>
                <td><code>{sku}</code></td>
                <td>{label(sku)}</td>
                <td className="num"><input inputMode="numeric" aria-label={sku} style={{ width: 80 }} value={vals.get(sku) ?? ''}
                  onChange={(e) => setVals((x) => new Map(x).set(sku, e.target.value.replace(/[^\d-]/g, '')))} /></td>
                <td><button className="link small" onClick={() => setPicked((p) => p.filter((x) => x !== sku))}>เอาออก</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row">
        <label>วันที่<input type="date" value={date} max={todayBkk()} onChange={(e) => setDate(e.target.value)} /></label>
        <label style={{ flex: 1, minWidth: 200 }}>หมายเหตุ<input value={note} maxLength={200} placeholder={mode === 'in' ? 'เช่น รับของจากร้าน' : 'เช่น นับสต็อกสิ้นเดือน'} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <div className="cat-price-actions">
        <span className="small muted">{changes.length ? `${changes.length} SKU · ${sum > 0 ? '+' : ''}${num(sum)} ตัว` : 'ยังไม่มีการเปลี่ยน'}</span>
        <button className="primary" disabled={busy || !changes.length} onClick={save}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button disabled={busy} onClick={onCancel}>ยกเลิก</button>
      </div>
    </div>
  );
}

const nextDay = (d: string) => new Date(Date.parse(d) + 86400_000).toISOString().slice(0, 10);

/** Per model: recent sales, trend and forecast; per size: what runs out before `target` days and how much to add. */
function ForecastCard({ plan, items, balance, target, setTarget }: {
  plan: Plan; items: StockItem[]; balance: Map<string, number>; target: number; setTarget: (n: number) => void;
}) {
  const today = todayBkk();
  const soon = items.filter((i) => plan.sku.has(i.sku)).map((i) => {
    const p = plan.sku.get(i.sku)!, f = plan.models.get(i.code)!.f, stock = balance.get(i.sku) ?? 0;
    return { i, p, stock, add: refill(stock, f, p.share, target) };
  }).filter((x) => x.add > 0 && plan.models.get(x.i.code)!.f.method !== 'none').sort((a, b) => (a.p.days ?? 999) - (b.p.days ?? 999));
  const out = (d: number | null) => (d === null ? '' : thaiShortDate(new Date(Date.parse(today) + Math.floor(d) * 86400_000).toISOString().slice(0, 10)));
  const trend = (f: Forecast) => (f.prev7 === null || !f.prev7 ? null : (f.last7 - f.prev7) / f.prev7);
  return (
    <section className="card table-card">
      <div className="table-card-head">
        <h2>คาดการณ์ตามเทรนด์</h2>
        <label className="small">เติมให้พอ
          <select value={target} onChange={(e) => setTarget(Number(e.target.value))} style={{ marginLeft: 6 }}>
            {[7, 14, 21, 30].map((d) => <option key={d} value={d}>{d} วัน</option>)}
          </select>
        </label>
      </div>
      <p className="small muted po-hint">
        จากยอดขาย {HISTORY_DAYS} วันล่าสุด ({plan.source}) ไม่นับวันนี้ · ข้อมูลตั้งแต่ 7 วัน = เส้นเทรนด์ที่ให้น้ำหนักวันล่าสุดมากกว่า น้อยกว่านั้น = ค่าเฉลี่ย · คิดทั้งรุ่นแล้วแบ่งตามสัดส่วนไซส์ที่ขายได้
      </p>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>รุ่น</th><th className="num">ขาย/วัน (7 วัน)</th><th className="num">เทรนด์</th><th className="num">คาดพรุ่งนี้</th><th className="num">คาด {target} วัน</th><th>ข้อมูล</th></tr></thead>
          <tbody>
            {[...plan.models].filter(([code]) => items.some((i) => i.code === code && plan.sku.has(i.sku))).map(([code, { f }]) => {
              const t = trend(f);
              let next = 0;
              for (let d = 1; d <= target; d++) next += f.at(d);
              return (
                <tr key={code}>
                  <td><b>{code}</b></td>
                  <td className="num">{f.method === 'none' ? '—' : num(f.last7, 1)}</td>
                  <td className={`num ${t === null ? 'muted' : t > 0.05 ? 'good' : t < -0.05 ? 'bad' : ''}`}>{t === null ? '—' : `${t > 0 ? '↑' : t < 0 ? '↓' : ''} ${num(Math.abs(t) * 100, 0)}%`}</td>
                  <td className="num">{f.method === 'none' ? '—' : num(f.at(1), 1)}</td>
                  <td className="num">{f.method === 'none' ? '—' : num(Math.round(next))}</td>
                  <td className="small muted">{f.method === 'none' ? 'ยังไม่มีข้อมูลขาย' : f.mean === 0 ? `ไม่มียอดขาย ${f.days} วัน` : `${f.days} วัน · ${f.method === 'trend' ? 'ตามเทรนด์' : 'ค่าเฉลี่ย (ข้อมูลน้อย)'}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h3 className="po-hint" style={{ marginTop: 14 }}>ไซส์ที่ไม่พอ {target} วัน {soon.length ? <span className="muted small">({soon.length})</span> : null}</h3>
      {soon.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>ไซส์</th><th className="num">คงเหลือ</th><th className="num">คาดขาย/วัน</th><th className="num">พออีก</th><th>หมดราว</th><th className="num">ควรเติม</th></tr></thead>
            <tbody>
              {soon.map(({ i, p, stock, add }) => (
                <tr key={i.sku}>
                  <td><b>{i.code} #{i.size}</b></td>
                  <td className="num">{num(stock)}</td>
                  <td className="num">{num(p.rate, 1)}</td>
                  <td className={`num ${daysClass(p.days, target)}`}>{daysText(p.days)}</td>
                  <td className="small">{p.days !== null && p.days > 0 ? out(p.days) : stock <= 0 ? 'หมดแล้ว' : ''}</td>
                  <td className="num"><b>{num(add)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="small muted po-hint">ทุกไซส์พอขายเกิน {target} วัน</p>}
    </section>
  );
}

/** Grid of inputs: received pieces (in), counted pieces (adjust → difference saved) or the starting balance (open). */
function StockForm({ mode, loc, models, sizes, skuOf, balance, onCancel, onSaved }: {
  mode: Exclude<Mode, null>; loc: StockLoc; models: string[]; sizes: string[]; skuOf: (m: string, s: string) => string | undefined;
  balance: Map<string, number>; onCancel: () => void; onSaved: () => void;
}) {
  const { toast } = useUi();
  const [vals, setVals] = useState<Map<string, string>>(() => new Map(mode === 'adjust' ? [...balance].map(([k, v]) => [k, String(v)]) : []));
  const [date, setDate] = useState(todayBkk());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const changes = [...vals].map(([sku, v]) => {
    if (v.trim() === '') return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return null;
    const qty = mode === 'adjust' ? n - (balance.get(sku) ?? 0) : n;
    return qty ? { sku, qty } : null;
  }).filter((x): x is { sku: string; qty: number } => !!x);
  const sum = changes.reduce((t, x) => t + x.qty, 0);
  async function save() {
    if (!changes.length) return;
    setBusy(true);
    try {
      await api.stockMoves(loc, mode, date, note, changes);
      toast(mode === 'in' ? `รับของเข้า ${num(sum)} ตัว` : mode === 'adjust' ? `ปรับยอด ${changes.length} ไซส์ (${sum > 0 ? '+' : ''}${num(sum)})` : `ตั้งยอดเริ่ม ${num(sum)} ตัว`, 'ok');
      onSaved();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  }
  const title = mode === 'in' ? 'รับของเข้า: ใส่จำนวนที่เข้ามา' : mode === 'adjust' ? 'ปรับยอด: ใส่จำนวนที่นับได้จริง (บันทึกเฉพาะส่วนต่าง)' : 'ตั้งยอดเริ่ม: ใส่ยอดคงเหลือตอนนี้';
  return (
    <div className="stock-form">
      <p className="small"><b>{title}</b></p>
      <table className="stock-grid">
        <thead><tr><th>รุ่น</th>{sizes.map((s) => <th key={s}>#{s}</th>)}</tr></thead>
        <tbody>
          {models.map((m) => (
            <tr key={m}>
              <td><b>{m}</b></td>
              {sizes.map((s) => {
                const sku = skuOf(m, s);
                return (
                  <td key={s}>
                    {sku ? <input inputMode="numeric" aria-label={`${m} #${s}`} value={vals.get(sku) ?? ''} placeholder={mode === 'adjust' ? String(balance.get(sku) ?? 0) : ''}
                      onChange={(e) => setVals((x) => new Map(x).set(sku, e.target.value.replace(/[^\d-]/g, '')))} /> : '—'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <label>วันที่<input type="date" value={date} max={todayBkk()} onChange={(e) => setDate(e.target.value)} /></label>
        <label style={{ flex: 1, minWidth: 200 }}>หมายเหตุ<input value={note} maxLength={200} placeholder={mode === 'in' ? (loc === 'pia' ? 'เช่น ของเข้าจากโรงงาน (ตัดสต็อก PK ให้เอง)' : 'เช่น ของเข้าจากโรงงาน') : mode === 'adjust' ? 'เช่น นับสต็อกสิ้นเดือน' : ''} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <div className="cat-price-actions">
        <span className="small muted">{changes.length ? `${changes.length} ไซส์ · ${sum > 0 ? '+' : ''}${num(sum)} ตัว` : 'ยังไม่มีการเปลี่ยน'}</span>
        <button className="primary" disabled={busy || !changes.length} onClick={save}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button disabled={busy} onClick={onCancel}>ยกเลิก</button>
      </div>
    </div>
  );
}

/** The orders the GoSell page handed over: what would be cut, then cut on confirm. */
function GosellConfirm({ data, onDone }: { data: StockData | null; onDone: () => void }) {
  const { toast } = useUi();
  const [handoff, setHandoff] = useState<GosellHandoff | null>(() => { try { return JSON.parse(localStorage.getItem(GOSELL_HANDOFF) ?? 'null'); } catch { return null; } });
  const [preview, setPreview] = useState<GosellCut | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!handoff) return;
    api.gosellCut(handoff.file, handoff.lines, true).then(setPreview).catch((e) => toast(e.message, 'bad'));
  }, [handoff]); // eslint-disable-line react-hooks/exhaustive-deps
  const drop = () => { try { localStorage.removeItem(GOSELL_HANDOFF); } catch { /* ignore */ } setHandoff(null); setPreview(null); };
  if (!handoff) return null;
  const name = (sku: string) => { const i = data?.items.find((x) => x.sku === sku); return i ? `${i.code} #${i.size}` : sku; };
  const pieces = preview?.cut.reduce((t, c) => t + c.qty, 0) ?? 0;
  async function cut() {
    if (!handoff) return;
    setBusy(true);
    try {
      const r = await api.gosellCut(handoff.file, handoff.lines, false);
      toast(`ตัดสต็อก GoSell ${num(r.cut.reduce((t, c) => t + c.qty, 0))} ตัว จาก ${num(r.orders)} ออเดอร์`, 'ok');
      drop();
      onDone();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  }
  return (
    <section className="card">
      <h2>ตัดสต็อก GoSell จากไฟล์ {handoff.file}</h2>
      {!preview ? <p className="muted small">กำลังตรวจ…</p> : (
        <>
          <p className="small">
            {preview.cut.length ? <>จะตัด <b>{num(pieces)} ตัว</b> จาก {num(preview.orders)} ออเดอร์: {preview.cut.map((c) => `${name(c.sku)} ${c.qty}`).join(' · ')}</> : 'ไม่มีอะไรต้องตัด'}
            {preview.already > 0 && <span className="muted"> · {num(preview.already)} ออเดอร์ตัดไปแล้ว (ข้าม)</span>}
            {preview.other > 0 && <span className="muted"> · {num(preview.other)} รายการไม่ใช่สินค้าในสต็อก</span>}
          </p>
          <div className="cat-price-actions">
            {preview.cut.length > 0 && <button className="primary" disabled={busy} onClick={cut}>{busy ? 'กำลังตัด…' : `ตัดสต็อก ${num(pieces)} ตัว`}</button>}
            <button disabled={busy} onClick={drop}>{preview.cut.length ? 'ไม่ตัด' : 'ปิด'}</button>
          </div>
        </>
      )}
    </section>
  );
}

const SHEET_BATCH = 50; // orders per request (the server's MAX_DECIDE)
/** Ready for the batch button: matched, SKUs known, condition typed as ครบ. A blank or bad condition is confirmed one by one. */
const sheetReady = (r: SheetReturnRow) => r.status === 'pending' && !r.order_id.startsWith('?:') && r.problems.filter((p) => p !== 'เคยคืนเข้าสต็อกแล้ว').length === 0 && r.flags.length === 0;
const sheetBlocked = (r: SheetReturnRow) => r.problems.filter((p) => p !== 'เคยคืนเข้าสต็อกแล้ว');

/**
 * Scanned returns from the Google Sheet "ติดตามของตีกลับ BigSeller". Pull → review → confirm.
 * Stock moves only after ยืนยันคืนเข้าสต็อก; then columns H–I of สแกนรับของ are written so the row highlights.
 */
function SheetReturnsCard({ onDone }: { onDone: () => void }) {
  const { toast, confirm } = useUi();
  const [rows, setRows] = useState<SheetReturnRow[]>([]);
  const [canWrite, setCanWrite] = useState(false);
  const [saEmail, setSaEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const load = () => api.sheetReturns().then((r) => { setRows(r.returns); setCanWrite(r.can_write); setSaEmail(r.sa_email); }).catch(() => {});
  useEffect(() => { load(); }, []);
  const pending = rows.filter((r) => r.status === 'pending');
  const ready = pending.filter(sheetReady);
  const review = pending.filter((r) => !sheetReady(r));
  const failed = rows.filter((r) => (r.status === 'approved' || r.status === 'already') && r.sheet_status !== 'ok');
  const [showAllReview, setShowAllReview] = useState(false);
  const reviewShown = showAllReview ? review : review.slice(0, 20);
  const locName = (loc: StockLoc | null) => (loc ? LOC_LABEL[loc] : '—');

  async function sync() {
    setBusy(true);
    try {
      const r = await api.syncSheetReturns();
      toast(`ดึงจากชีตแล้ว · ใหม่ ${r.added} · อัปเดต ${r.updated} · ข้ามที่ตัดสินแล้ว ${r.skipped}`, 'ok');
      await load();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  }
  async function decide(ids: number[], approve: boolean) {
    if (!ids.length) return;
    if (approve && ids.length > 1 && !(await confirm({ title: `ยืนยันคืนเข้าสต็อก ${ids.length} รายการ?`, body: 'ของจะเข้าสต็อกตาม SKU ของแต่ละออเดอร์ แล้วย้อนกลับไม่ได้จากหน้านี้', confirmLabel: 'ยืนยันคืนเข้าสต็อก' }))) return;
    setBusy(true);
    try {
      // In rounds: every round that came back is finished on its own, so a dropped connection leaves the rest waiting, not half done.
      let ok = 0, sheetOk = 0, sheetBad = 0;
      const errors: string[] = [];
      for (let i = 0; i < ids.length; i += SHEET_BATCH) {
        if (ids.length > SHEET_BATCH) setProgress(`กำลังยืนยัน ${i}/${ids.length}…`);
        const r = await api.decideSheetReturns(ids.slice(i, i + SHEET_BATCH), approve);
        ok += r.decided.ok; sheetOk += r.sheet.ok; sheetBad += r.sheet.errors.length;
        errors.push(...r.decided.errors.map((e) => e.error));
      }
      if (approve) {
        const sheetBit = sheetBad ? ` · เขียนชีตไม่สำเร็จ ${sheetBad} (สต็อกเข้าแล้ว กดลองเขียนชีตอีกครั้ง)` : sheetOk ? ' · เขียนชีตแล้ว' : '';
        toast(`ยืนยัน ${ok} รายการ${sheetBit}`, errors.length || sheetBad ? 'bad' : 'ok');
      } else toast(`ข้าม ${ok} รายการ`, 'ok');
      if (errors[0]) toast(errors.length > 1 ? `${errors[0]} (และอีก ${errors.length - 1} รายการ)` : errors[0], 'bad');
    } catch (e: any) { toast(e.message, 'bad'); } finally { await load(); onDone(); setProgress(''); setBusy(false); }
  }
  async function retry(id: number) {
    try { await api.retrySheetReturnWrite(id); toast('เขียนชีตแล้ว', 'ok'); await load(); } catch (e: any) { toast(e.message, 'bad'); await load(); }
  }

  const line = (r: SheetReturnRow) => (
    <li key={r.id} className={sheetBlocked(r).length ? 'bad' : r.flags.length ? 'warn' : ''}>
      <div>
        <b>{r.order_id.startsWith('?:') ? 'ยังไม่จับคู่' : r.order_id}</b>
        {r.order_type && <span className="muted"> · {r.order_type}</span>}
        {r.shop && <span className="muted"> · {r.shop}</span>}
        {r.tracks.length > 0 && <span className="muted"> · พัสดุ {r.tracks.join(', ')}</span>}
      </div>
      <div className="small">
        {r.items.length ? r.items.map((i) => `${i.sku} ×${i.qty} → ${locName(i.loc)}`).join(' · ') : (r.items_raw || 'ไม่มีสินค้า')}
        {r.condition ? ` · สภาพ ${r.condition}` : ''}
        {r.note ? ` · ${r.note}` : ''}
      </div>
      {(r.problems.length > 0 || r.flags.length > 0) && <div className="small">{[...r.problems, ...r.flags].join(' · ')}</div>}
      {r.status === 'pending' && (
        <div className="cat-price-actions">
          <button className="small primary" disabled={busy || sheetBlocked(r).length > 0 || r.order_id.startsWith('?:')} onClick={() => decide([r.id], true)}>ยืนยันคืนเข้าสต็อก</button>
          <button className="small" disabled={busy} onClick={() => decide([r.id], false)}>ไม่อนุมัติ / ข้าม</button>
        </div>
      )}
    </li>
  );

  return (
    <section className="card">
      <h2>คืนเข้าสต็อกจากชีตสแกน <span className="muted small">กดยืนยันก่อน จึงเข้าสต็อกและไฮไลท์แถวในชีต</span></h2>
      <p className="muted small">ที่มา: แท็บสแกนรับของ + รายการตีกลับ ในชีตติดตามของตีกลับ BigSeller · รวมออเดอร์ยกเลิกก่อนส่ง เพราะตัดสต็อกไปแล้ว · คลังตามรหัส SKU (PK → PK, BB → BB, CM → CM …)</p>
      <div className="cat-price-actions">
        <button className="primary" disabled={busy} onClick={sync}>{busy ? 'กำลังดึง…' : 'ดึงรายการสแกนจากชีต'}</button>
        {ready.length > 0 && <button disabled={busy} onClick={() => decide(ready.map((r) => r.id), true)}>{progress || `ยืนยันที่พร้อม ${ready.length} รายการ`}</button>}
      </div>
      {!canWrite && <p className="small warn">ยังเขียนสถานะลงชีตไม่ได้จนกว่าจะตั้ง secret GOOGLE_SA_KEY และแชร์ชีตให้ service account{saEmail ? ` ${saEmail}` : ''} เป็นผู้แก้ไข · การยืนยันเข้าสต็อกยังทำได้</p>}
      {canWrite && saEmail && <p className="small muted">เขียนคอลัมน์สถานะคืนเข้าสต็อกด้วย {saEmail} หลังกดยืนยัน</p>}
      {ready.length > 0 && (<><h3>รอยืนยัน {ready.length} รายการ</h3><ul className="small">{ready.map(line)}</ul></>)}
      {review.length > 0 && (
        <>
          <h3>ต้องดูก่อน {review.length} รายการ</h3>
          <p className="small muted">รายการที่ยังไม่ได้ระบุสภาพ: เลือก "ครบ" ในช่องสภาพของชีต แล้วกดดึงใหม่ จะย้ายไปรอยืนยันรวม · หรือดูของแล้วกดยืนยันทีละรายการ</p>
          <ul className="small">{reviewShown.map(line)}</ul>
          {review.length > 20 && <button className="small" onClick={() => setShowAllReview((v) => !v)}>{showAllReview ? 'ย่อรายการ' : `แสดงทั้งหมด ${review.length} รายการ`}</button>}
        </>
      )}
      {!pending.length && <p className="small muted">ยังไม่มีรายการรอยืนยัน · กดดึงรายการสแกนจากชีต</p>}
      {failed.length > 0 && (
        <>
          <h3>ยืนยันแล้ว แต่ชีตยังไม่ขึ้นสถานะ</h3>
          <ul className="small">
            {failed.map((r) => (
              <li key={r.id}>{r.order_id} · {r.sheet_status.replace(/^error:\s*/, '') || 'ยังไม่ได้เขียน'} <button className="small" onClick={() => retry(r.id)}>ลองเขียนชีตอีกครั้ง</button></li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * Returned parcels (idea #28): scan or type the number on the parcel. The page asks the server, which finds the SKUs in the
 * saved order rounds (สั่งของ) and puts the pieces straight into the stock they belong to (PK → PK, AR → AR, BB → BB …).
 * Old "รออนุมัติ" rows from the file version (idea #20) can still be decided below.
 */
function ReturnsCard({ data, loc, canDecide, onDone }: { data: StockData; loc: StockLoc; canDecide: boolean; onDone: () => void }) {
  const { toast } = useUi();
  const [code, setCode] = useState('');
  const [log, setLog] = useState<{ track: string; text: string; ok: boolean }[]>([]);
  const [rows, setRows] = useState<StockReturnRow[]>([]);
  const [busy, setBusy] = useState(false);
  const loadRows = () => api.stockReturns().then((r) => setRows(r.returns)).catch(() => {});
  useEffect(() => { loadRows(); }, []);
  const name = (sku: string) => { const i = data.items.find((x) => x.sku === sku); return i ? `${i.code} #${i.size}` : sku; };

  async function scan() {
    const t = normTrack(code), shown = code.trim();
    setCode('');
    if (!t || busy) return;
    setBusy(true);
    const add = (text: string, ok: boolean) => setLog((l) => [{ track: shown, text, ok }, ...l].slice(0, 20));
    try {
      const fb = /^\s*\d{3,8}(\s+\S+){0,3}\s*$/.test(shown); // Facebook order number (+ SKU, + x pieces), not a parcel number
      const r = fb ? await api.scanFacebookReturn(shown) : await api.scanStockReturn(await trackHash(t), t.slice(-4));
      if (r.status === 'added') { add(r.items.map((i) => `${name(i.sku)} ×${i.qty} → ${LOC_LABEL[i.loc]}`).join(', ') + ' · เข้าสต็อกแล้ว', true); toast('เข้าสต็อกแล้ว', 'ok'); onDone(); }
      else if (r.status === 'repeat') add(Number((r as { left?: number }).left) > 0 ? `ยิงเข้าสต็อกไปแล้ว ถ้ายังมีตัวที่ตีกลับอีก พิมพ์จำนวนต่อท้าย เช่น ${shown.split(/\s+/).slice(0, 2).join(' ')} x1 (คืนได้อีกไม่เกิน ${(r as { left?: number }).left} ตัว)` : 'ยิงเข้าสต็อกไปแล้ว (ไม่เพิ่มซ้ำ)', false);
      else if (r.status === 'pick') add(`ออเดอร์นี้มีหลายรายการ พิมพ์เลขตามด้วย SKU ที่ตีกลับ เช่น ${shown.split(/\s+/)[0]} ${r.skus[0]} — มี: ${r.skus.join(', ')}`, false);
      else if (r.status === 'nostock') add(`ไม่มีสต็อกของสินค้านี้ในเว็บ: ${r.skus.join(', ')}`, false);
      else add('ไม่พบเลขนี้ในใบสั่งของที่บันทึกไว้ (พัสดุ: ต้องบันทึกรอบจากไฟล์ Bigseller · Facebook: ต้องอัปโหลดไฟล์ Page365 ในหน้าสั่งของ)', false);
    } catch (e: any) { add(e.message, false); } finally { setBusy(false); loadRows(); }
  }
  async function decide(id: number, approve: boolean) {
    try { await api.decideStockReturn(id, approve); toast(approve ? 'เข้าสต็อกแล้ว' : 'ไม่อนุมัติ', 'ok'); loadRows(); onDone(); } catch (e: any) { toast(e.message, 'bad'); loadRows(); }
  }
  const pending = rows.filter((r) => r.status === 'pending' && r.loc === loc);
  const done = rows.filter((r) => r.status === 'approved' && r.loc === loc).slice(0, 10);
  return (
    <section className="card">
      <h2>พัสดุตีกลับ <span className="muted small">ยิงหรือพิมพ์เลขพัสดุ → เข้าสต็อกของสินค้านั้นเลย</span></h2>
      <p className="muted small">ที่มา: เลขพัสดุ → SKU และจำนวน จากใบสั่งของที่บันทึกไว้ในหน้าสั่งของ (Bigseller) · สินค้า PK เข้า PK, AR เข้า AR, BB เข้า BB (ทุกร้าน) ฯลฯ ตาม SKU · Facebook: เลขคำสั่งซื้อ (ตัวเลขล้วน) → สินค้าจากไฟล์ Page365 ที่อัปโหลดในหน้าสั่งของ ถ้าออเดอร์มีหลายรายการให้พิมพ์ SKU ต่อท้าย ถ้าตีกลับไม่ครบทุกตัวให้พิมพ์จำนวน เช่น x1 · เก็บแค่รหัสย่อของเลขพัสดุและท้าย 4 ตัว</p>
      <form className="cat-price-actions" onSubmit={(e) => { e.preventDefault(); scan(); }}>
        <input autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="ยิงเลขพัสดุ หรือพิมพ์เลขคำสั่งซื้อ Facebook (32594 · 32594 1071-BB-CR-44 · 32594 1071-BB-CR-44 x1)" />
        <button type="submit" className="primary" disabled={busy}>เพิ่ม</button>
      </form>
      {log.length > 0 && (
        <ul className="small">
          {log.map((l, i) => <li key={i} className={l.ok ? '' : 'bad'}>{l.track} → {l.text}</li>)}
        </ul>
      )}
      {pending.length > 0 && (
        <>
          <h3>รออนุมัติ (จากแบบเดิม) {pending.length} รายการ</h3>
          <ul className="small">
            {pending.map((r) => (
              <li key={r.id}>
                {name(r.sku)} ×{r.qty} · พัสดุ …{r.track_tail} · สแกนโดย {r.created_by.split('@')[0]}
                {canDecide ? <> <button className="small primary" onClick={() => decide(r.id, true)}>อนุมัติ</button> <button className="small" onClick={() => decide(r.id, false)}>ไม่อนุมัติ</button></> : <span className="muted"> · รอเจ้าของ/ผู้ดูแลกด</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {done.length > 0 && <p className="small muted">ล่าสุดที่เข้าสต็อกนี้: {done.map((r) => `${name(r.sku)} ×${r.qty}`).join(' · ')}</p>}
    </section>
  );
}

/** Changes of the last 45 days, one row per round / file / typed entry. */
function History({ data, loc, canEdit, onDelete }: { data: StockData; loc: StockLoc; canEdit: boolean; onDelete: (ids: number[]) => void }) {
  const name = (sku: string) => { const i = data.items.find((x) => x.sku === sku); return i ? `${i.code} #${i.size}` : sku; };
  const rows = useMemo(() => {
    const m = new Map<string, { key: string; date: string; kind: StockMove['kind']; ref: string; note: string; by: string; moves: StockMove[] }>();
    for (const mv of data.moves.filter((x) => x.loc === loc)) {
      const key = mv.kind === 'out' ? `out|${mv.ref}` : `${mv.kind}|${mv.created_at}`;
      const r = m.get(key) ?? { key, date: mv.date, kind: mv.kind, ref: mv.ref, note: mv.note, by: mv.created_by, moves: [] };
      r.moves.push(mv);
      m.set(key, r);
    }
    return [...m.values()];
  }, [data, loc]);
  const what = (r: (typeof rows)[number]) => r.kind === 'out' && /^\d{4}-\d{2}-\d{2}#\d+$/.test(r.ref) ? `ใบสั่ง ${thaiShortDate(r.ref.slice(0, 10))} ${roundLabel(Number(r.ref.split('#')[1]))}` : r.note || '';
  return (
    <section className="card table-card">
      <div className="table-card-head"><h2>เข้า-ออก 45 วันล่าสุด</h2></div>
      <div className="table-wrap">
        <table className="data-table stock-moves">
          <thead><tr><th>วันที่</th><th>รายการ</th><th className="num">ตัว</th><th>รายละเอียด</th><th>โดย</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const sum = r.moves.reduce((t, x) => t + x.qty, 0);
              return (
                <tr key={r.key}>
                  <td>{thaiShortDate(r.date)}</td>
                  <td><b>{KIND_LABEL[r.kind]}</b>{what(r) && <div className="small muted">{what(r)}</div>}</td>
                  <td className={`num ${sum < 0 ? 'bad' : 'good'}`}><b>{sum > 0 ? '+' : ''}{num(sum)}</b></td>
                  <td className="small">{r.moves.map((x) => `${name(x.sku)} ${x.qty > 0 ? '+' : ''}${x.qty}`).join(' · ')}</td>
                  <td className="small muted">{r.by.split('@')[0]}</td>
                  <td>{canEdit && r.kind !== 'out' && <button className="link small danger" onClick={() => onDelete(r.moves.map((x) => x.id))}>ลบ</button>}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={6} className="muted">ยังไม่มีรายการ</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * PK stock held the moment a Page365 bill opens (worker/stockPush.ts). Off until Benz switches it; dry run logs what
 * would be held; live cuts the PK balance above. The order sheet's Facebook round gives the hold back when it is saved
 * and cuts as before.
 */
function StockPushBox({ owner }: { owner: boolean }) {
  const { toast } = useUi();
  const [s, setS] = useState<StockPushState | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.stockPush().then(setS).catch(() => setS(null));
  useEffect(() => { load(); }, []);
  if (!s) return null;
  const label = { off: 'ปิดอยู่', dry: 'ทดลอง (ไม่ส่งจริง)', live: 'ส่งจริง' }[s.mode];
  async function setMode(mode: 'off' | 'dry' | 'live') {
    try { setS({ ...s!, ...(await api.stockPushMode(mode)) }); await load(); } catch (e: any) { toast(e.message, 'bad'); }
  }
  async function run() {
    setBusy(true);
    try { const r = await api.stockPushRun(); toast(r ? (r.skipped ?? `อ่าน ${r.read} บิล · ส่ง ${r.sent}${r.failed ? ` · ล้มเหลว ${r.failed}` : ''}`) : 'ยังไม่ได้ตั้ง P365_COOKIE', r?.failed ? 'bad' : 'ok'); await load(); } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  }
  const items = (p: string) => { try { const e = JSON.parse(p); return (e.items as { sku: string; qty: number }[]).map((i) => `${i.sku}×${i.qty}`).join(', '); } catch { return ''; } };
  const act = { open: 'เปิดบิล (จองหัก)', edit: 'แก้บิล (ปรับ)', cancel: 'ยกเลิก (คืน)' } as Record<string, string>;
  return (
    <section className="card">
      <div className="row gap wrap" style={{ alignItems: 'center' }}>
        <b>ตัดสต็อก PK ทันทีที่เปิดบิล Page365</b>
        <span className={s.mode === 'live' ? 'good' : 'muted'}>{label}</span>
        {owner && (['off', 'dry', 'live'] as const).filter((m) => m !== s.mode).map((m) => (
          <button key={m} className="ghost small" onClick={() => setMode(m)}>{m === 'off' ? 'ปิด' : m === 'dry' ? 'ทดลอง' : 'ส่งจริง'}</button>
        ))}
        {s.mode !== 'off' && <button className="ghost small" disabled={busy} onClick={run}>{busy ? 'กำลังอ่าน…' : 'อ่านบิลตอนนี้'}</button>}
      </div>
      <p className="muted small">
        ระบบอ่านบิล Page365 ทุกใบ (รวมที่แอดมินเปิดเอง) ทุก ~3 นาทีที่มีแชตเข้า และทุกชั่วโมง · เปิดบิล = จองหักสต็อก PK, แก้บิล = ปรับตาม, ยกเลิก/ลบ = คืน · ไม่จองรหัสที่ GoSell หรือพี่เปีย (บิล PP) ยังมีของ เพราะส่งจากที่นั่น · พอบันทึกรอบ Facebook ในหน้าสั่งของ รอบจะคืนที่จองแล้วตัดตามเส้นทางของรอบเอง ไม่ตัดซ้ำ · นับเฉพาะบิลที่เปิดหลังเปิดสวิตช์{s.from ? ` (${new Date(s.from).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })})` : ''}
      </p>
      {!!s.log?.length && (
        <table className="data-table small">
          <thead><tr><th>เวลา</th><th>บิล</th><th>เหตุการณ์</th><th>รายการ</th><th>ผล</th></tr></thead>
          <tbody>
            {s.log.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                <td>#{r.bill_no}</td>
                <td>{act[r.action] ?? r.action}{r.mode === 'dry' ? ' · ทดลอง' : ''}</td>
                <td>{items(r.payload)}</td>
                <td className={r.ok ? '' : 'bad'}>{r.ok ? (r.response ?? '').slice(0, 60) : `ล้มเหลว: ${r.response ?? ''}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
