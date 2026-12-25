// "ยอดขายรายวัน": one row per day, then the selected day broken down by campaign — revenue, orders, pieces,
// product cost, ad spend, profit — with the working for each row and a CSV for Excel.

import { Fragment, useEffect, useMemo, useState } from 'react';
import { api, WINDOW_LABEL, type ActualSales, type ConversionCampaign, type Overview, type P365ExcludedBill, type P365FetchJob, type P365Upload, type ReferralSummary, type SalesRow, type UploadedOrder, type Window } from './api.ts';
import { readFirstSheet } from './xlsx.ts';
import { stageLabel } from './actions.tsx';
import { baht, num, profitTone, roasTone, when } from './fmt.ts';
import { formulaLines, methodLabel } from './salesFormula.ts';
import { Icon, useUi } from './ui.tsx';

const WINDOWS: Window[] = ['last_7d', 'last_14d', 'last_30d'];

interface DayTotal { date: string; revenue: number; orders: number; units: number; cost: number; fees: number; spend: number; profit: number; campaigns: number; uncosted: number; costedRevenue: number; organicRevenue: number; organicOrders: number; actual: boolean }

/** Rows that are no campaign: bills no ad fits, page two, bills without a page. */
const notCampaign = (id: string) => id === 'none' || id.startsWith('page-');

/** Conservative figures (higher cost, lower profit) throughout, matching the rest of the dashboard. */
function totalOf(rows: SalesRow[], date = ''): DayTotal {
  return rows.reduce<DayTotal>((t, r) => ({
    ...t,
    revenue: t.revenue + r.revenue,
    orders: t.orders + r.orders,
    units: t.units + (r.units_high ?? 0),
    cost: t.cost + (r.cost_high ?? 0),
    // Page365 days: the per-order fees (COD 1%, loss, shipping, VAT, bag) are inside cost; shown in their own column.
    fees: t.fees + (r.calc.method === 'actual' ? r.calc.fees : 0),
    spend: t.spend + r.spend,
    profit: t.profit + (r.profit_low ?? 0),
    campaigns: t.campaigns + (notCampaign(r.campaign_id) ? 0 : 1),
    uncosted: t.uncosted + (r.calc.method === 'none' ? 1 : 0),
    costedRevenue: t.costedRevenue + (r.calc.method === 'none' ? 0 : r.revenue),
    // Real orders no ad could be credited for (Page365 days only): organic, came back later, untagged.
    organicRevenue: t.organicRevenue + (notCampaign(r.campaign_id) ? r.revenue : 0),
    organicOrders: t.organicOrders + (notCampaign(r.campaign_id) ? r.orders : 0),
    actual: t.actual || r.calc.method === 'actual',
  }), { date, revenue: 0, orders: 0, units: 0, cost: 0, fees: 0, spend: 0, profit: 0, campaigns: 0, uncosted: 0, costedRevenue: 0, organicRevenue: 0, organicOrders: 0, actual: false });
}

const thaiDay = (iso: string) => new Date(`${iso}T00:00:00+07:00`).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
const todayBkk = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

export function SalesPage({ data, onOpenCampaign }: { data: Overview; onOpenCampaign: (id: string) => void }) {
  const { toast } = useUi();
  const [window, setWindow] = useState<Window>('last_14d');
  const [report, setReport] = useState<{ rows: SalesRow[]; uploaded: string[]; second_error?: string | null; fetched_at: string; warning: string | null } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    setReport(null); setError('');
    let live = true; // a slower answer for a window no longer selected is dropped
    api.salesReport(window).then((r) => { if (live) setReport(r); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [window, reloadKey]);

  const days = useMemo(() => {
    const by = new Map<string, SalesRow[]>();
    for (const r of report?.rows ?? []) by.set(r.date, [...(by.get(r.date) ?? []), r]);
    return [...by].map(([d, rows]) => totalOf(rows, d)).sort((a, b) => b.date.localeCompare(a.date));
  }, [report]);
  // Default to the latest complete day: today is still being tagged by the admins.
  const selected = date ?? days.find((d) => d.date !== todayBkk())?.date ?? days[0]?.date ?? null;
  const dayRows = (report?.rows ?? []).filter((r) => r.date === selected).sort((a, b) => b.revenue - a.revenue);
  const all = totalOf(report?.rows ?? []);

  function exportCsv() {
    if (!report) return;
    const head = ['วันที่', 'แคมเปญ', 'กลุ่ม', 'ยอดขาย', 'ออเดอร์', 'จำนวนตัว', 'ทุนสินค้า', 'ค่าแอด', 'กำไร', 'กำไร (สูงสุด)', 'ROAS', 'วิธีคิดทุน', 'สูตร'];
    const esc = (v: string | number | null) => {
      const s = v === null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const r2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
    const lines = [...report.rows].sort((a, b) => a.date.localeCompare(b.date) || b.revenue - a.revenue).map((r) => [
      r.date, r.name, stageLabel(data.stages, r.stage_id), r2(r.revenue), r.orders, r2(r.units_high), r2(r.cost_high), r2(r.spend),
      r2(r.profit_low), r2(r.profit_high), r.spend ? r2(r.revenue / r.spend) : null, methodLabel(r), formulaLines(r).join(' | '),
    ].map(esc).join(','));
    // BOM so Excel opens Thai text correctly.
    const blob = new Blob(['﻿' + [head.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pkjeans-sales-${window}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('ดาวน์โหลด CSV แล้ว — เปิดด้วย Excel ได้เลย', 'ok');
  }

  return (
    <div className="sales">
      <div className="ideas-intro">
        <div>
          <h2>ยอดขายรายวัน</h2>
          <p className="muted small">
            ยอดขายและออเดอร์จาก Meta (ที่แอดมินติ๊ก) · ทุนจากชีตรายแคมเปญ หรือทุนตามสินค้า · ตัวเลขแบบระวัง (ทุนสูง กำไรต่ำ) · กด "วิธีคิด" เพื่อดูสูตรของแต่ละแถว
            {report && <> · ข้อมูลเมื่อ {when(report.fetched_at)}</>}
          </p>
        </div>
        <div className="row wrap">
          <div className="segmented">
            {WINDOWS.map((w) => <button key={w} className={w === window ? 'on' : ''} onClick={() => { setWindow(w); setDate(null); }}>{WINDOW_LABEL[w]}</button>)}
          </div>
          <button className="ghost small" disabled={!report} onClick={exportCsv}><Icon name="down" size={14} /> CSV (Excel)</button>
        </div>
      </div>
      <P365UploadCard window={window} onUploaded={() => setReloadKey((k) => k + 1)} campaignName={(id) => data.campaigns.find((c) => c.id === id)?.name ?? `แคมเปญ ${id}`} />
      {report?.second_error && <p className="small warn">อ่านค่าแอดเพจสองไม่ได้ ({report.second_error}) กำไรด้านล่างยังไม่ได้หักส่วนนี้</p>}
      {report?.warning && <div className="banner">{report.warning}</div>}
      {error && <div className="error">{error}</div>}
      {!report && !error && <div className="skeleton" style={{ height: 320 }} />}

      {report && (
        <>
          <section className="card table-card">
            <div className="table-card-head">
              <h2>สรุปรายวัน <span className="muted small">กดวันเพื่อดูแยกตามแอด · "จากแอด / ไม่ใช่แอด" มีเฉพาะวันที่อัปโหลดไฟล์ Page365</span></h2>
              {all.uncosted > 0 && <p className="small warn">กำไรนับเฉพาะแอดที่มีทุน — แอดที่ไม่มีทุนนับยอดขายและค่าแอด แต่ไม่นับทุนและกำไร (ผูกสินค้าที่มีทุนในแคตตาล็อกเพื่อให้ครบ)</p>}
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>วันที่</th><th className="num">ยอดขาย</th><th className="num">จากแอด</th><th className="num">ไม่ใช่แอด</th><th className="num">ออเดอร์</th><th className="num">ตัว</th><th className="num">ทุนสินค้า</th><th className="num" title="วันที่อัปโหลด Page365: COD 1% (เฉพาะเก็บปลายทาง) · เสียหาย 1% · ค่าส่ง 15 · VAT 7% · ถุง 1 ต่อออเดอร์">ค่าใช้จ่ายต่อออเดอร์</th><th className="num">ค่าแอด</th><th className="num">กำไร</th><th className="num">ROAS</th><th className="num">แอดที่มียอด</th></tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d.date} className={`clickable ${d.date === selected ? 'selected' : ''}`} onClick={() => setDate(d.date)}>
                      <td><b>{thaiDay(d.date)}</b>{d.date === todayBkk() && <span className="muted small"> (วันนี้ ยังไม่ครบ)</span>}{report?.uploaded.includes(d.date) && <span className="badge ok-badge" style={{ marginLeft: 6 }}>ของจริง</span>}</td>
                      <td className="num strong">{baht(d.revenue)}</td>
                      <td className="num">{d.actual ? baht(d.revenue - d.organicRevenue) : <span className="muted">–</span>}</td>
                      <td className="num" title="ออเดอร์จริงที่จับคู่กับแอดไม่ได้: organic, เห็นแอดแล้วทักทีหลัง, ไม่ได้ติ๊กเข้า Meta, เพจสอง และบิลไม่ทราบเพจ">{d.actual ? <>{baht(d.organicRevenue)}<span className="muted small"> ({num(d.organicOrders)} ออเดอร์ · {d.revenue ? num((d.organicRevenue / d.revenue) * 100) : 0}%)</span></> : <span className="muted">–</span>}</td>
                      <td className="num">{num(d.orders)}</td>
                      <td className="num">{num(d.units)}</td>
                      <td className="num">{baht(d.cost - d.fees)}</td>
                      <td className="num">{d.actual ? baht(d.fees) : <span className="muted" title="วันที่ยังไม่อัปโหลด: ทุนจากชีตรวมค่าใช้จ่ายแล้ว">–</span>}</td>
                      <td className="num">{baht(d.spend)}</td>
                      <td className={`num strong ${d.profit < 0 ? 'bad' : 'good'}`}>{baht(d.profit)}</td>
                      <td className="num">{d.spend ? num(d.revenue / d.spend, 2) : '–'}</td>
                      <td className="num">{d.campaigns}{d.uncosted > 0 && <span className="warn small" title="แอดที่ยังไม่มีทุน: ไม่ได้นับทุนและกำไร"> ({d.uncosted} ไม่มีทุน)</span>}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="total-row">
                    <td>รวม {WINDOW_LABEL[window]}</td>
                    <td className="num">{baht(all.revenue)}</td>
                    <td className="num">{all.actual ? baht(days.filter((d) => d.actual).reduce((t, d) => t + d.revenue - d.organicRevenue, 0)) : '–'}</td>
                    <td className="num">{all.actual ? baht(all.organicRevenue) : '–'}</td>
                    <td className="num">{num(all.orders)}</td><td className="num">{num(all.units)}</td>
                    <td className="num">{baht(all.cost - all.fees)}</td><td className="num">{all.actual ? baht(all.fees) : '–'}</td><td className="num">{baht(all.spend)}</td>
                    <td className={`num ${all.profit < 0 ? 'bad' : 'good'}`}>{baht(all.profit)}</td>
                    <td className="num">{all.spend ? num(all.revenue / all.spend, 2) : '–'}</td><td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <ActualCompare days={days} />

          {selected && (
            <section className="card table-card">
              <div className="table-card-head">
                <h2>{thaiDay(selected)} <span className="muted small">แยกตามแอด · {dayRows.length} แคมเปญ</span></h2>
                <button className="ghost small" onClick={() => setOpen(open.size ? new Set() : new Set(dayRows.map((r) => r.campaign_id)))}>{open.size ? 'ซ่อนวิธีคิดทั้งหมด' : 'แสดงวิธีคิดทั้งหมด'}</button>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>แคมเปญ</th><th className="num">ยอดขาย</th><th className="num">ออเดอร์</th><th className="num">ตัว</th><th className="num" title="วันที่อัปโหลด Page365: ทุนสินค้า + ค่าใช้จ่ายต่อออเดอร์">ทุน + ค่าใช้จ่าย</th><th className="num">ค่าแอด</th><th className="num">กำไร</th><th className="num">ROAS</th><th>วิธีคิดทุน</th></tr>
                  </thead>
                  <tbody>
                    {dayRows.map((r) => {
                      const isOpen = open.has(r.campaign_id);
                      const roas = r.spend ? r.revenue / r.spend : null;
                      const be = r.calc.method === 'sheet_exact' || r.calc.method === 'sheet_ratio'
                        ? 1 / (1 - Math.max(...r.calc.tiers.map((t) => t.cost / t.price)))
                        : data.campaigns.find((c) => c.id === r.campaign_id)?.breakeven_roas ?? null;
                      return (
                        <Fragment key={r.campaign_id}>
                          <tr className={isOpen ? 'open' : ''}>
                            <td className="campaign-cell">
                              {notCampaign(r.campaign_id) ? <b>{r.name}</b> : <button className="name-link" onClick={() => onOpenCampaign(r.campaign_id)}>{r.name}</button>}
                              <div className="small muted">{stageLabel(data.stages, r.stage_id)}</div>
                            </td>
                            <td className="num strong">{baht(r.revenue)}</td>
                            <td className="num">{num(r.orders)}</td>
                            <td className="num">{r.units_high === null ? '–' : num(r.units_high)}</td>
                            <td className="num">{r.cost_high === null ? '–' : baht(r.cost_high)}</td>
                            <td className="num">{baht(r.spend)}</td>
                            <td className={`num strong ${profitTone(r.profit_low, r.profit_high)}`}>{r.profit_low === null ? '–' : baht(r.profit_low)}</td>
                            <td className={`num ${roasTone(roas, be !== null && Number.isFinite(be) ? be : null)}`}>{roas === null ? '–' : num(roas, 2)}</td>
                            <td>
                              <button className={`small ${r.calc.method === 'none' ? 'warn' : 'ghost'}`} onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(r.campaign_id)) n.delete(r.campaign_id); else n.add(r.campaign_id); return n; })}>
                                {methodLabel(r)} <Icon name={isOpen ? 'up' : 'down'} size={12} />
                              </button>
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="formula-row">
                              <td colSpan={9}>
                                <ol className="formula">{formulaLines(r).map((l, i) => <li key={i}>{l}</li>)}</ol>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    {(() => { const t = totalOf(dayRows); return (
                      <tr className="total-row">
                        <td>รวมวันนี้</td>
                        <td className="num">{baht(t.revenue)}</td><td className="num">{num(t.orders)}</td><td className="num">{num(t.units)}</td>
                        <td className="num">{baht(t.cost)}</td><td className="num">{baht(t.spend)}</td>
                        <td className={`num ${t.profit < 0 ? 'bad' : 'good'}`}>{baht(t.profit)}</td>
                        <td className="num">{t.spend ? num(t.revenue / t.spend, 2) : '–'}</td>
                        <td className="small muted">{t.uncosted ? `${t.uncosted} แอดไม่มีทุน (ไม่นับกำไร)` : ''}</td>
                      </tr>
                    ); })()}
                  </tfoot>
                </table>
              </div>
            </section>
          )}

          {selected && <ConversionList date={selected} window={window} onOpenCampaign={onOpenCampaign} />}
          {selected && <ReferralList date={selected} data={data} onOpenCampaign={onOpenCampaign} />}
        </>
      )}
    </div>
  );
}

/**
 * Real totals from Page365 (typed in daily) against what Meta attributes to ads. The gap is sales without an ad
 * click — organic, people who saw an ad and came back another way, untagged chats. MER and shop profit use the
 * real totals; product cost for them uses that day's cost ÷ revenue from the costed campaigns.
 */
function ActualCompare({ days }: { days: DayTotal[] }) {
  const { toast } = useUi();
  const [actual, setActual] = useState<Map<string, ActualSales> | null>(null);
  const load = () => api.actualSales().then((rows) => setActual(new Map(rows.map((r) => [r.date, r])))).catch(() => setActual(new Map()));
  useEffect(() => { load(); }, []);
  if (!actual) return null;

  const rows = days.map((d) => {
    const a = actual.get(d.date);
    const ratio = d.costedRevenue > 0 ? d.cost / d.costedRevenue : null;
    const shopProfit = a?.revenue != null && ratio !== null ? a.revenue - a.revenue * ratio - d.spend : null;
    return { d, a, ratio, shopProfit, mult: a?.orders != null && d.orders ? a.orders / d.orders : null, mer: a?.revenue != null && d.spend ? a.revenue / d.spend : null };
  });
  const last7 = rows.filter((r) => r.a?.orders != null && r.d.orders).slice(0, 7);
  const avgMult = last7.length ? last7.reduce((t, r) => t + r.a!.orders!, 0) / last7.reduce((t, r) => t + r.d.orders, 0) : null;

  return (
    <section className="card table-card">
      <div className="table-card-head">
        <div>
          <h2>ยอดจริง (Page365) เทียบกับยอดจาก Meta</h2>
          <p className="muted small">
            กรอกยอดจากใบปะหน้าใน Page365 วันละครั้ง · ส่วนต่าง = ยอดที่ไม่ได้มาจากการกดแอด (organic, เห็นแอดแล้วทักทีหลัง, ไม่ได้ติ๊ก)
            · MER = ยอดขายจริง ÷ ค่าแอดทั้งหมด · กำไรทั้งร้าน = ยอดจริง − ทุน (สัดส่วนทุนของวันนั้น) − ค่าแอด
          </p>
        </div>
        {avgMult !== null && (
          <div className="mult-stat" title={`จาก ${last7.length} วันล่าสุดที่กรอกยอดจริง`}>
            <span className="small muted">ยอดจริง ÷ ยอด Meta (เฉลี่ย {last7.length} วัน)</span>
            <b>× {num(avgMult, 2)}</b>
            <span className="small muted">ROAS จริงของแอด ≈ ROAS ใน Meta × {num(avgMult, 2)}</span>
          </div>
        )}
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>วันที่</th>
              <th className="num">ออเดอร์จริง</th><th className="num">ชิ้นจริง</th><th className="num">ยอดเงินจริง</th><th />
              <th className="num">ออเดอร์ Meta</th><th className="num">ส่วนต่าง</th><th className="num">ตัวคูณ</th>
              <th className="num">ค่าแอด</th><th className="num">MER</th><th className="num">กำไรทั้งร้าน</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ d, a, ratio, shopProfit, mult, mer }) => (
              <tr key={d.date}>
                <td><b>{thaiDay(d.date)}</b></td>
                <ActualInputs date={d.date} a={a} onSaved={() => { toast('บันทึกยอดจริงแล้ว', 'ok'); load(); }} />
                <td className="num">{num(d.orders)}</td>
                <td className="num">{a?.orders != null ? <>{a.orders - d.orders >= 0 ? '+' : ''}{num(a.orders - d.orders)} <span className="muted small">({num(d.orders ? ((a.orders - d.orders) / d.orders) * 100 : 0)}%)</span></> : '–'}</td>
                <td className="num strong">{mult === null ? '–' : `× ${num(mult, 2)}`}</td>
                <td className="num">{baht(d.spend)}</td>
                <td className="num">{mer === null ? '–' : num(mer, 2)}</td>
                <td className={`num strong ${shopProfit === null ? '' : shopProfit < 0 ? 'bad' : 'good'}`} title={shopProfit === null ? (a?.revenue == null ? 'กรอกยอดเงินจริงก่อน' : 'วันนั้นยังไม่มีแคมเปญที่มีทุน') : `${baht(a!.revenue!)} − ทุน ${num(ratio! * 100, 1)}% − ค่าแอด ${baht(d.spend)}`}>
                  {shopProfit === null ? '–' : baht(shopProfit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ActualInputs({ date, a, onSaved }: { date: string; a: ActualSales | undefined; onSaved: () => void }) {
  const { toast } = useUi();
  const init = { orders: a?.orders?.toString() ?? '', pieces: a?.pieces?.toString() ?? '', revenue: a?.revenue?.toString() ?? '' };
  const [v, setV] = useState(init);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setV(init); }, [a?.updated_at]);
  const dirty = v.orders !== init.orders || v.pieces !== init.pieces || v.revenue !== init.revenue;
  const toNum = (x: string) => (x.trim() === '' ? null : Number(x));
  async function save() {
    setBusy(true);
    try { await api.saveActualSales(date, { orders: toNum(v.orders), pieces: toNum(v.pieces), revenue: toNum(v.revenue) }); onSaved(); }
    catch (e: any) { toast(e.message, 'bad'); }
    finally { setBusy(false); }
  }
  const input = (k: keyof typeof v, w: number) => (
    <input className="cell-input" style={{ width: w }} type="number" inputMode="decimal" min={0} value={v[k]} placeholder="–"
      onChange={(e) => setV({ ...v, [k]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && dirty) save(); }} />
  );
  return (
    <>
      <td className="num">{input('orders', 64)}</td>
      <td className="num">{input('pieces', 64)}</td>
      <td className="num">{input('revenue', 96)}</td>
      <td>{dirty && <button className="primary small" disabled={busy} onClick={save}>บันทึก</button>}</td>
    </>
  );
}

/**
 * Every time revenue came in on that day, per ad: "1,500 บาท · 3 ครั้ง: 450, 550, 500", each order matched to the
 * ad's promos (ตรงโปร → its real cost; ไม่ตรงโปร → probably another model, costed as a share of its value).
 */
function ConversionList({ date, window, onOpenCampaign }: { date: string; window: Window; onOpenCampaign: (id: string) => void }) {
  const [res, setRes] = useState<{ cod_fee: number; campaigns: ConversionCampaign[] } | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    setRes(null); setError(''); setOpen(new Set());
    let live = true;
    api.conversions(date, window).then((r) => { if (live) setRes(r); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [date, window]);
  const cs = res?.campaigns ?? [];
  const t = cs.reduce((a, c) => ({ n: a.n + c.count, v: a.v + c.value, m: a.m + c.orders.filter((o) => o.status === 'match').reduce((x, o) => x + o.value, 0) }), { n: 0, v: 0, m: 0 });

  return (
    <section className="card table-card">
      <div className="table-card-head">
        <div>
          <h2>รายการยอดเข้า {thaiDay(date)} <span className="muted small">แต่ละแอดเข้ากี่ครั้ง ครั้งละเท่าไร</span></h2>
          <p className="muted small">
            ยอดแต่ละครั้งจับคู่กับราคาโปรของแอด (รวม +{res?.cod_fee ?? 50} เก็บปลายทาง และหลายชุดในออเดอร์เดียว) ·
            <span className="badge ok-badge">ตรงโปร</span> ใช้ทุนของโปรนั้น ·
            <span className="badge warn">ไม่ตรงโปร</span> น่าจะซื้อรุ่นอื่น/ราคาอื่น คิดทุนแบบระวังเป็นสัดส่วน
            {t.v > 0 && <> · ทั้งวันตรงโปร <b>{num((t.m / t.v) * 100)}%</b> ของยอด</>}
          </p>
        </div>
        {cs.length > 0 && <button className="ghost small" onClick={() => setOpen(open.size ? new Set() : new Set(cs.map((c) => c.campaign_id)))}>{open.size ? 'ย่อทั้งหมด' : 'แสดงทุกครั้ง'}</button>}
      </div>
      {error ? <p className="error" style={{ margin: '0 18px 12px' }}>{error}</p> : !res ? <div className="skeleton" style={{ height: 160, margin: '0 18px 12px' }} /> : cs.length === 0 ? <p className="muted small" style={{ padding: '0 18px 12px' }}>ไม่มียอดเข้าในวันนี้</p> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>แคมเปญ</th><th className="num">ยอดรวม</th><th>ยอดแต่ละครั้ง</th><th className="num">ตรงโปร</th><th className="num">ทุนสินค้า</th><th className="num">ค่าแอด</th><th className="num">กำไร</th></tr></thead>
            <tbody>
              {cs.map((c) => {
                const isOpen = open.has(c.campaign_id);
                const toggle = () => setOpen((s) => { const n = new Set(s); if (n.has(c.campaign_id)) n.delete(c.campaign_id); else n.add(c.campaign_id); return n; });
                return (
                  <Fragment key={c.campaign_id}>
                    <tr className={isOpen ? 'open' : ''}>
                      <td className="campaign-cell">
                        <button className="name-link" onClick={() => onOpenCampaign(c.campaign_id)}>{c.name}</button>
                        <div className="small muted">{c.count} ครั้ง{c.cost_source === 'sheet' ? ' · โปรจากชีต' : c.cost_source === 'product' ? ` · ทุนตามสินค้า ${c.cost_label}` : ' · ยังไม่มีทุน'}</div>
                      </td>
                      <td className="num strong">{baht(c.value)}</td>
                      <td>
                        <button className="chips-btn" onClick={toggle} title="ดูรายละเอียดแต่ละครั้ง">
                          {c.orders.map((o, i) => (
                            <span key={i} className={`order-chip ${o.status}`}>{o.status === 'no_value' ? '฿0' : `${o.count > 1 ? `${o.count}× ` : ''}${num(o.value)}`}</span>
                          ))}
                          <Icon name={isOpen ? 'up' : 'down'} size={12} />
                        </button>
                      </td>
                      <td className={`num ${c.match_rate >= 0.9 ? 'good' : c.match_rate >= 0.6 ? '' : 'warn'}`}>{c.tiers.length ? `${c.matched}/${c.orders.length} · ${num(c.match_rate * 100)}%` : '–'}</td>
                      <td className="num">{c.cost === null ? '–' : baht(c.cost)}</td>
                      <td className="num">{c.spend === null ? '–' : baht(c.spend)}</td>
                      <td className={`num strong ${c.profit === null ? '' : c.profit < 0 ? 'bad' : 'good'}`}>{c.profit === null ? '–' : baht(c.profit)}</td>
                    </tr>
                    {isOpen && (
                      <tr className="formula-row">
                        <td colSpan={7}>
                          {c.tiers.length > 0 && <p className="small muted" style={{ margin: '6px 0' }}>โปรของแอดนี้: {c.tiers.map((x) => `${x.units} ตัว ${baht(x.price)} (ทุน ${baht(x.cost, 2)})`).join(' · ')}</p>}
                          <ol className="formula">
                            {c.orders.map((o, i) => (
                              <li key={i}>
                                <span className="muted">{o.hour}</span> · <b>{o.status === 'no_value' ? '฿0' : baht(o.value)}</b>{o.count > 1 && ` (${o.count} ครั้งในชั่วโมงนี้)`} —{' '}
                                {o.status === 'match' && <><span className="badge ok-badge">ตรงโปร</span> {o.sets.map((s2) => `${s2.units} ตัว ${num(s2.price)}`).join(' + ')}{o.cod ? ` + เก็บปลายทาง ${num(o.cod)}` : ''} → ทุน {baht(o.cost, 2)}</>}
                                {o.status === 'mismatch' && (c.tiers.length
                                  ? <><span className="badge warn">ไม่ตรงโปร</span> ไม่ตรงกับราคาโปรของแอดนี้ อาจซื้อรุ่นอื่น → ทุนประมาณ {baht(o.cost, 2)} ({num((o.cost / o.value) * 100, 1)}% ของยอด)</>
                                  : <span className="muted">ยังไม่มีทุน/ราคาโปรของแอดนี้</span>)}
                                {o.status === 'unsplit' && <><span className="badge warn">แยกไม่ได้</span> {o.count} ครั้งรวมกันไม่ตรงกับโปร → ทุนประมาณ {baht(o.cost, 2)}</>}
                                {o.status === 'no_value' && <span className="badge">ไม่มียอดเงิน</span>}
                              </li>
                            ))}
                          </ol>
                          {c.cost !== null && c.spend !== null && <p className="small" style={{ margin: '6px 0 0' }}>กำไร = ยอด {baht(c.value, 2)} − ทุน {baht(c.cost, 2)} − ค่าแอด {baht(c.spend, 2)} = <b>{baht(c.profit ?? 0, 2)}</b></p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="total-row">
                <td>รวม {cs.length} แอด · {num(t.n)} ครั้ง</td><td className="num">{baht(t.v)}</td><td /><td className="num">{t.v ? `${num((t.m / t.v) * 100)}%` : ''}</td>
                <td className="num">{baht(cs.reduce((a, c) => a + (c.cost ?? 0), 0))}</td>
                <td className="num">{baht(cs.reduce((a, c) => a + (c.spend ?? 0), 0))}</td>
                <td className="num">{baht(cs.reduce((a, c) => a + (c.profit ?? 0), 0))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * People who opened a chat from an ad that day (from the Messenger webhook, so only from the day it was switched
 * on). Different from "orders": this is who came in, before anyone bought.
 */
function ReferralList({ date, data, onOpenCampaign }: { date: string; data: Overview; onOpenCampaign: (id: string) => void }) {
  const [rows, setRows] = useState<ReferralSummary[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null); setError('');
    let live = true;
    api.adReferrals({ date }).then((r) => { if (live) setRows(r.rows); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [date]);
  const byCampaign = useMemo(() => {
    const m = new Map<string, { campaign_id: string | null; people: number; bought: number; events: number; ads: ReferralSummary[] }>();
    for (const r of rows ?? []) {
      const k = r.campaign_id ?? '';
      const g = m.get(k) ?? { campaign_id: r.campaign_id, people: 0, bought: 0, events: 0, ads: [] };
      g.people += r.people; g.bought += r.bought; g.events += r.events; g.ads.push(r);
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.people - a.people);
  }, [rows]);
  const nameOf = (id: string | null) => (id ? data.campaigns.find((c) => c.id === id)?.name ?? `แคมเปญ ${id}` : 'ไม่ทราบแอด/ลิงก์อื่น');
  const total = byCampaign.reduce((t, g) => t + g.people, 0);
  const bought = byCampaign.reduce((t, g) => t + g.bought, 0);

  return (
    <section className="card table-card">
      <div className="table-card-head">
        <div>
          <h2>ลูกค้าทักจากแอด {thaiDay(date)} <span className="muted small">{total ? `${num(total)} คน${bought ? ` · ซื้อแล้ว ${num(bought)} (${num((bought / total) * 100)}%)` : ''}` : ''}</span></h2>
          <p className="muted small">นับคนที่กดทักเพจจากแอด (Messenger webhook) · มีข้อมูลตั้งแต่วันที่เชื่อมต่อในหน้าตั้งค่า · "ซื้อแล้ว" = คนที่มีออเดอร์ในไฟล์ Page365 หลังจากทัก (ภายใน 14 วัน)</p>
        </div>
      </div>
      {error ? <p className="error" style={{ margin: '0 18px 12px' }}>{error}</p> : !rows ? <div className="skeleton" style={{ height: 80, margin: '0 18px 12px' }} /> : rows.length === 0 ? <p className="muted small" style={{ padding: '0 18px 12px' }}>ไม่มีข้อมูลวันนี้ (ถ้ายังไม่ได้เชื่อมต่อ webhook ให้เปิดในหน้าตั้งค่า)</p> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>แคมเปญ</th><th>แอด</th><th className="num">คน</th><th className="num">ซื้อแล้ว</th><th className="num">ครั้ง</th></tr></thead>
            <tbody>
              {byCampaign.map((g) => g.ads.map((a, i) => (
                <tr key={`${g.campaign_id}-${a.ad_id}`}>
                  <td className="campaign-cell">{i === 0 && (g.campaign_id ? <button className="name-link" onClick={() => onOpenCampaign(g.campaign_id!)}>{nameOf(g.campaign_id)}</button> : <span className="muted">{nameOf(null)}</span>)}</td>
                  <td className="small">{a.ad_name ?? a.ad_id ?? '–'}</td>
                  <td className="num strong">{num(a.people)}</td>
                  <td className="num">{a.bought ? <span className="good">{num(a.bought)}</span> : <span className="muted">0</span>}</td>
                  <td className="num">{num(a.events)}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const numOrNull = (v: string | undefined) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Page365's daily export, read in the browser (only the columns the numbers need are sent; names are hashed server-side, never stored). */
function P365UploadCard({ window, onUploaded, campaignName }: { window: Window; onUploaded: () => void; campaignName: (id: string) => string }) {
  const { toast } = useUi();
  const [uploads, setUploads] = useState<P365Upload[] | null>(null);
  const [busy, setBusy] = useState('');
  const [showAll, setShowAll] = useState(false);
  const load = () => api.p365Uploads(window).then((r) => setUploads(r.uploads)).catch(() => setUploads([]));
  useEffect(() => { load(); }, [window]);

  const [pending, setPending] = useState<{ name: string; orders: UploadedOrder[]; days: { date: string; n: number; total: number }[] } | null>(null);

  // Step 1: read the file in the browser and show what is in it. Nothing is sent yet.
  async function onFile(file: File) {
    setBusy('กำลังอ่านไฟล์…');
    try {
      const { headers, rows } = await readFirstSheet(file);
      const need = ['Order no.', 'Created At', 'Total'];
      const missing = need.filter((h) => !headers.includes(h));
      if (missing.length) throw new Error(`ไฟล์ไม่มีคอลัมน์ ${missing.join(', ')} — ต้องเป็นไฟล์ export ออเดอร์จาก Page365`);
      const orders: UploadedOrder[] = rows.filter((r) => r['Order no.']).map((r) => ({
        order_no: r['Order no.'], created_at: r['Created At'], total: Number(r['Total']),
        subtotal: numOrNull(r['Subtotal']), discount: numOrNull(r['Discount']), shipping: numOrNull(r['Shipping Cost']), cost: numOrNull(r['Cost']),
        payment: r['Payment Provider'] ?? null, paid_at: r['Paid At'] ?? null, item_detail: r['Item Detail'] ?? null, profile_name: r['Profile name'] ?? r['Customer Name'] ?? null,
      }));
      if (!orders.length) throw new Error('ไม่พบออเดอร์ในไฟล์');
      const byDay = new Map<string, { n: number; total: number }>();
      for (const o of orders) {
        const d = (o.created_at ?? '').slice(0, 10);
        const x = byDay.get(d) ?? { n: 0, total: 0 };
        x.n++; x.total += Number.isFinite(o.total) ? o.total : 0;
        byDay.set(d, x);
      }
      setPending({ name: file.name, orders, days: [...byDay].map(([date, x]) => ({ date, ...x })).sort((a, b) => a.date.localeCompare(b.date)) });
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(''); }
  }

  // Step 2: the person has checked the summary and confirms.
  async function submit() {
    if (!pending) return;
    setBusy(`กำลังส่ง ${pending.orders.length} ออเดอร์…`);
    try {
      const res = await api.p365Upload(pending.orders);
      const c = Object.values(res.credits).reduce((t, x) => ({ customer: t.customer + x.customer, exact: t.exact + x.exact, approx: t.approx + x.approx, none: t.none + x.none }), { customer: 0, exact: 0, approx: 0, none: 0 });
      toast(`บันทึก ${res.orders} ออเดอร์ (${res.dates.join(', ')}) · จับคู่แอดได้ ${c.customer + c.exact + c.approx} · ไม่ทราบแอด ${c.none}${res.skipped ? ` · ไม่นับใบเปลี่ยนของ ${res.skipped}` : ''}${res.errors.length ? ` · ข้าม ${res.errors.length} แถว` : ''}${res.costs?.changed ? ` · ปรับทุนตาม Page365 ${res.costs.changed} ไซส์` : ''}${res.costs?.missing.length ? ` · ไม่มีในแคตตาล็อก ${res.costs.missing.length} รุ่น` : ''}`, 'ok');
      setPending(null);
      await load();
      onUploaded();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(''); }
  }

  // The team's "รวม" sheet, generated: one row per real order with the per-order fees and the campaign it was credited to.
  async function exportOrders(dates: string[]) {
    if (!dates.length) return;
    setBusy('กำลังเตรียมไฟล์…');
    try {
      const days = await Promise.all(dates.map((d) => api.p365Orders(d)));
      const f = days[0]?.fees;
      const esc = (v: string | number | null | undefined) => { const t = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
      const r2 = (n: number) => Math.round(n * 100) / 100;
      const head = ['วันที่', 'เลขออเดอร์', 'สินค้า', 'จำนวนตัว', 'ราคาขาย', 'ต้นทุน', 'ขนส่ง', `COD ${f?.cod_pct ?? ''}%`, `LOSS ${f?.loss_pct ?? ''}%`, `ค่าส่ง ${f?.ship ?? ''}`, `VAT ${f?.vat_pct ?? ''}%`, `ค่าซอง ${f?.bag ?? ''}`, 'กำไรก่อนค่าแอด', 'แคมเปญ', 'วิธีจับคู่'];
      const rows = days.flatMap((d) => d.orders.map((o) => {
        const cod = o.payment === 'cod' && f ? o.total * f.cod_pct / 100 : 0;
        const loss = f ? o.total * f.loss_pct / 100 : 0;
        const vat = f ? (f.vat_base === 'goods' ? Math.max(0, o.total - (o.shipping ?? 0)) : f.vat_base === 'after_ship' ? Math.max(0, o.total - f.ship) : o.total) * f.vat_pct / 100 : 0;
        const net = o.cost === null ? null : o.total - o.cost - o.fees;
        return [
          new Date(o.created_at).toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }), o.order_no, o.items.map((i) => `${i.name} (${i.sku}) x${i.qty}`).join(' | '), o.units, r2(o.total), o.cost === null ? '' : r2(o.cost),
          o.payment === 'cod' ? 'COD' : 'โอน', r2(cod), r2(loss), f?.ship ?? '', r2(vat), f?.bag ?? '', net === null ? '' : r2(net),
          o.campaign_id ? campaignName(o.campaign_id) : 'ไม่ทราบแอด', { customer: 'ลูกค้าทักจากแอด', exact: 'เวลา+ยอด', approx: 'ประมาณ', none: '' }[o.match],
        ].map(esc).join(',');
      }));
      const blob = new Blob(['\ufeff' + [head.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `pkjeans-orders-${dates[dates.length - 1]}_${dates[0]}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast(`ดาวน์โหลด ${rows.length} ออเดอร์แล้ว`, 'ok');
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(''); }
  }

  const list = uploads ?? [];
  const shown = showAll ? list : list.slice(0, 3);
  return (
    <section className="card">
      <div className="table-card-head" style={{ padding: 0, marginBottom: 8 }}>
        <div>
          <h2>ไฟล์ออเดอร์จาก Page365</h2>
          <p className="muted small">
            ทุกเช้า export ออเดอร์ของเมื่อวานจาก Page365 <b>ด้วยตัวกรองเดียวกับที่ใช้ทำชีต "รวม"</b> แล้วอัปโหลดที่นี่ (.xlsx) → วันนั้นใช้ยอด ทุน และจำนวนตัวจริงแทนการประมาณ และจับคู่แต่ละออเดอร์กับแอด
            · ผู้รับผิดชอบ: <b>เคน</b> (ทุกเช้า) · ใบ "เปลี่ยนของ" ราคา 0 ไม่นับเป็นออเดอร์ · อัปโหลดซ้ำวันเดิมได้ (แทนที่ของเดิม) · เก็บเฉพาะตัวเลขและรหัสสินค้า ไม่เก็บชื่อ เบอร์ ที่อยู่
          </p>
        </div>
        <label className={`button ${busy ? 'disabled' : ''}`} style={{ cursor: busy ? 'wait' : 'pointer', whiteSpace: 'nowrap' }}>
          <Icon name="up" size={14} /> {busy || 'เลือกไฟล์ .xlsx'}
          <input type="file" accept=".xlsx" style={{ display: 'none' }} disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
        </label>
      </div>
      {pending && (
        <div className="banner" style={{ marginBottom: 12 }}>
          <div><b>{pending.name}</b> — {num(pending.orders.length)} ออเดอร์ · {pending.days.map((d) => `${thaiDay(d.date)} ${num(d.n)} ออเดอร์ ${baht(d.total)}`).join(' · ')}</div>
          <div className="muted small" style={{ margin: '4px 0 8px' }}>
            {pending.days.some((d) => list.some((u) => u.date === d.date)) ? 'วันนี้เคยอัปโหลดแล้ว — ยืนยันแล้วจะแทนที่ข้อมูลเดิมของวันนั้น · ' : ''}
            ยังไม่ได้ส่งอะไร กดยืนยันเพื่อบันทึก
          </div>
          <div className="row gap">
            <button className="primary" disabled={!!busy} onClick={submit}>{busy || `ยืนยันอัปโหลด ${num(pending.orders.length)} ออเดอร์`}</button>
            <button className="ghost" disabled={!!busy} onClick={() => setPending(null)}>ยกเลิก</button>
          </div>
        </div>
      )}
      {uploads === null ? null : list.length === 0 ? <p className="muted small">ยังไม่มีไฟล์ในช่วงนี้</p> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>วันที่</th><th className="num">ออเดอร์</th><th className="num">ยอด</th><th className="num">ตัว</th><th className="num">จับคู่แอดได้</th><th className="num">ไม่ทราบแอด</th><th>อัปโหลด</th></tr></thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.date}>
                  <td><b>{thaiDay(u.date)}</b></td>
                  <td className="num">{num(u.orders)}</td>
                  <td className="num">{baht(u.revenue)}</td>
                  <td className="num">{num(u.units)}</td>
                  <td className="num">{num(u.credits.customer + u.credits.exact + u.credits.approx)}<span className="muted small"> ({u.credits.customer} ลูกค้า · {u.credits.exact} เวลา/ยอด · {u.credits.approx} ประมาณ)</span></td>
                  <td className="num">{num(u.credits.none)}</td>
                  <td className="small muted">{when(u.uploaded_at)} · {u.uploaded_by === 'auto:page365' ? 'ระบบดึงจาก Page365' : u.uploaded_by}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row gap wrap" style={{ marginTop: 8 }}>
            {list.length > 3 && <button className="ghost small" onClick={() => setShowAll(!showAll)}>{showAll ? 'ย่อ' : `ดูทั้งหมด ${list.length} วัน`}</button>}
            <button className="ghost small" disabled={!!busy} onClick={() => exportOrders(list.map((u) => u.date))}><Icon name="down" size={14} /> รายออเดอร์พร้อมหักค่าใช้จ่าย (CSV เหมือนชีต "รวม")</button>
          </div>
        </div>
      )}
      <ExcludedBills onChanged={() => { load(); onUploaded(); }} />
      <P365FetchBox latest={list.find((u) => u.uploaded_by !== 'auto:page365')?.date ?? null} />
      <LateBillsBox />
    </section>
  );
}

/** Bills not counted as sales (Max 4 Dec: a wholesale bill opened twice doubled 3 Dec's profit). */
function ExcludedBills({ onChanged }: { onChanged: () => void }) {
  const { toast } = useUi();
  const [bills, setBills] = useState<P365ExcludedBill[] | null>(null);
  const [no, setNo] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.p365Excluded().then((r) => setBills(r.bills)).catch(() => setBills([]));
  useEffect(() => { load(); }, []);
  async function add() {
    if (!no.trim()) return;
    setBusy(true);
    try { await api.excludeP365(no.trim(), 'บิลซ้ำ / ไม่ใช่ยอดขาย'); toast(`ไม่นับบิล #${no.trim().replace(/^#/, '')} แล้ว`, 'ok'); setNo(''); load(); onChanged(); }
    catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  }
  async function undo(b: P365ExcludedBill) {
    setBusy(true);
    try { const r = await api.unexcludeP365(b.order_no); toast(r.note, 'ok'); load(); }
    catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  }
  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ margin: '0 0 4px' }}>บิลที่ไม่นับเป็นยอดขาย</h3>
      <p className="muted small" style={{ margin: '0 0 8px' }}>บิลซ้ำ (เปิดบิลเดียวกันสองครั้ง) หรือบิลที่ไม่ใช่การขาย ใส่เลขบิล Page365 แล้วกด ไม่นับ → หายจากยอดขาย กำไร และการจับคู่แอดของวันนั้นทันที ดึงหรืออัปโหลดใหม่ก็ไม่กลับมา · ระบบจับเองด้วย ถ้าบิลไม่มีชื่อลูกค้า 10 ตัวขึ้นไป ยอดและสินค้าเหมือนบิลก่อนหน้าในวันเดียวกัน</p>
      <div className="row gap" style={{ marginBottom: 8 }}>
        <input value={no} onChange={(e) => setNo(e.target.value)} placeholder="เลขบิล เช่น 36649" inputMode="numeric" style={{ maxWidth: 180 }} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
        <button className="small" disabled={busy || !no.trim()} onClick={add}>ไม่นับ</button>
      </div>
      {bills && bills.length > 0 && (
        <table className="data-table">
          <thead><tr><th>บิล</th><th>วันที่</th><th className="num">ยอด</th><th className="num">ตัว</th><th>เหตุผล</th><th /></tr></thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.order_no}>
                <td><b>#{b.order_no}</b></td>
                <td>{thaiDay(b.date)}</td>
                <td className="num">{baht(b.total)}</td>
                <td className="num">{num(b.units)}</td>
                <td className="small">{b.why}<div className="muted">{b.by === 'auto' ? 'ระบบจับเอง' : b.by.split('@')[0]} · {when(b.at)}</div></td>
                <td><button className="ghost small" disabled={busy} onClick={() => undo(b)}>กลับมานับ</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/**
 * The system fetching yesterday's orders from Page365 itself (worker/p365Fetch.ts), switched off until Benz turns it on.
 * Dry run: fetch a day that เคน already uploaded and compare (nothing saved).
 */
/** Bills an admin filled in after the morning fetch had read that day (worker/lateBills.ts). */
function LateBillsBox() {
  const { toast } = useUi();
  const [state, setState] = useState<Awaited<ReturnType<typeof api.p365Late>> | null>(null);
  const [busy, setBusy] = useState('');
  const load = () => api.p365Late().then(setState).catch(() => setState(null));
  useEffect(() => { load(); }, []);
  if (!state) return null;
  async function dryRun() {
    try {
      for (let i = 0; i < 25; i++) {
        setBusy(`กำลังหา… (รอบ ${i + 1})`);
        const job = await api.p365LateDry(i === 0);
        if (job.error) { toast(job.error, 'bad'); break; }
        if (job.phase === 'done') break;
      }
      await load();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(''); }
  }
  async function toggle() {
    try { await api.p365LateSwitch(!state!.on); await load(); } catch (e: any) { toast(e.message, 'bad'); }
  }
  const last = state.dry && (!state.live || state.dry.started_at > state.live.started_at) ? state.dry : state.live;
  return (
    <div className="banner" style={{ marginTop: 12 }}>
      <div className="row gap wrap" style={{ alignItems: 'center' }}>
        <b>เก็บบิลที่เติมทีหลัง</b>
        <span className={state.on ? 'good' : 'muted'}>{state.on ? 'เปิดอยู่' : 'ปิดอยู่'}</span>
        <button className="ghost small" disabled={!!busy} onClick={dryRun}>{busy || 'ทดลองหา 8 วันล่าสุด'}</button>
        <button className="ghost small" onClick={toggle}>{state.on ? 'ปิด' : 'เปิด'} (เจ้าของ)</button>
      </div>
      <div className="muted small" style={{ margin: '4px 0' }}>ทุกเช้าหลังรอบกฎแอด เพิ่มบิลที่ยังว่างตอนดึง 08:00 แต่มีของแล้ว · ไม่แก้บิลที่มีอยู่</div>
      {last?.result && <div className="small">{thaiDay(last.from)} – {thaiDay(last.to)}: {last.result.why}{last.days.length ? ` · ${baht(last.days.reduce((t, d) => t + d.total, 0))} · ไม่มีลูกค้า Facebook ${num(last.days.reduce((t, d) => t + d.no_customer, 0))} ใบ` : ''}</div>}
    </div>
  );
}

function P365FetchBox({ latest }: { latest: string | null }) {
  const { toast } = useUi();
  const [state, setState] = useState<{ on: boolean; live: P365FetchJob | null; dry: P365FetchJob | null } | null>(null);
  const [busy, setBusy] = useState('');
  const load = () => api.p365Fetch().then(setState).catch(() => setState(null));
  useEffect(() => { load(); }, []);

  async function dryRun() {
    const date = latest;
    if (!date) return;
    let job: P365FetchJob | null = null;
    try {
      for (let i = 0; i < 15; i++) {
        setBusy(`กำลังดึง ${thaiDay(date)}… (รอบ ${i + 1})`);
        job = await api.p365FetchDry(date, i === 0);
        if (job.error || job.phase === 'done') break;
      }
      if (job?.error) toast(job.error, 'bad');
      await load();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(''); }
  }
  async function toggle() {
    if (!state) return;
    try { await api.p365FetchSwitch(!state.on); await load(); } catch (e: any) { toast(e.message, 'bad'); }
  }
  if (!state) return null;
  const dry = state.dry;
  const c = dry?.compare;
  const row = (label: string, f: (t: NonNullable<typeof c>['fetched']) => string) => c && (
    <tr><td>{label}</td><td className="num">{c.file ? f(c.file) : '–'}</td><td className="num strong">{f(c.fetched)}</td></tr>
  );
  return (
    <div className="banner" style={{ marginTop: 12 }}>
      <div className="row gap wrap" style={{ alignItems: 'center' }}>
        <b>ให้ระบบดึงออเดอร์เมื่อวานจาก Page365 เอง</b>
        <span className={state.on ? 'good' : 'muted'}>{state.on ? 'เปิดอยู่' : 'ปิดอยู่'}</span>
        <button className="ghost small" disabled={!!busy || !latest} onClick={dryRun}>{busy || `ทดลองดึง ${latest ? thaiDay(latest) : ''} เทียบไฟล์ที่อัป`}</button>
        <button className="ghost small" onClick={toggle}>{state.on ? 'ปิด' : 'เปิด'} (เจ้าของ)</button>
      </div>
      <div className="muted small" style={{ margin: '4px 0' }}>
        เปิดแล้ว: ทุกเช้าตั้งแต่ 08:00 ระบบอ่านบิลของเมื่อวานจาก Page365 (อ่านอย่างเดียว ทีละ ~40 บิลทุก 10 นาที) แล้วบันทึกเหมือนอัปไฟล์ · ไม่นับบิลร่าง/ยกเลิก/หมดอายุ · ไม่อ่านชื่อลูกค้า (ใช้ hash ที่ระบบมีจากแชท) · ถ้าเคนอัปไฟล์ของวันนั้น ไฟล์ชนะเสมอ
        {state.live && <> · ล่าสุด {thaiDay(state.live.date)}: {state.live.result?.why ?? (state.live.error ? `ผิดพลาด: ${state.live.error}` : `กำลังดึง (อ่านแล้ว ${state.live.read} บิล)`)}</>}
      </div>
      {dry && (
        <div className="small">
          ทดลอง {thaiDay(dry.date)}: {dry.phase === 'done' ? `อ่าน ${num(dry.requests)} ครั้ง` : `ยังไม่จบ (${dry.phase}, ค้าง ${dry.pending} บิล)`}{dry.error ? ` · ${dry.error}` : ''}
          {c && (
            <>
              <table className="data-table" style={{ maxWidth: 520, margin: '6px 0' }}>
                <thead><tr><th></th><th className="num">ไฟล์ที่เคนอัป</th><th className="num">ระบบดึงเอง</th></tr></thead>
                <tbody>
                  {row('ออเดอร์', (t) => num(t.orders))}
                  {row('ยอดขาย', (t) => baht(t.revenue))}
                  {row('ตัว', (t) => num(t.units))}
                  {row('ค่าส่ง (COD +50)', (t) => baht(t.shipping))}
                  {row('ทุน', (t) => `${baht(t.cost)} (${num(t.cost_known)} บิล)`)}
                  {row('COD', (t) => num(t.cod))}
                  {row('มี hash ลูกค้า', (t) => num(t.hashed))}
                </tbody>
              </table>
              <div className="muted">
                ลูกค้าตรงกัน {num(c.same_customer)} · ต่างกัน {num(c.other_customer)}
                {c.excluded.length > 0 && <> · ไม่นับ {c.excluded.map((e) => `${e.stage} ${e.n}`).join(', ')}</>}
                {c.only_file.length > 0 && <> · มีแต่ในไฟล์: {c.only_file.slice(0, 15).join(', ')}{c.only_file.length > 15 ? '…' : ''}</>}
                {c.only_fetched.length > 0 && <> · มีแต่ที่ดึง: {c.only_fetched.slice(0, 15).join(', ')}{c.only_fetched.length > 15 ? '…' : ''}</>}
              </div>
              {c.differ.length > 0 && <div className="muted">ตัวเลขต่างกัน {c.differ.length} บิล: {c.differ.slice(0, 8).map((d) => `#${d.order_no} ${d.fields.join(', ')}`).join(' · ')}</div>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
