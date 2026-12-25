// /catalog/profit/sku — "กำไรต่อ SKU": which products made the profit and which lost money, after ads. Same data and
// same sums as /catalog/profit (profit.ts); here every row is after its share of ad spend, and the rows less the ads no
// bill can carry add up to that page's profit. Display only.

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { api, type ProfitData } from './api.ts';
import { spuOf, thumb, webToRow, type CatalogRow } from './catalog.ts';
import { num } from './fmt.ts';
import { PageTabs } from './PageSplit.tsx';
import { PAGE_LABEL, profitView, type PageView } from './pageView.ts';
import { profit, type ProductProfit, type SkuProfit } from './profit.ts';
import { makeLookup } from './purchase.ts';
import { HomeLogo, SiteNav } from './SiteNav.tsx';
import { useUi } from './ui.tsx';
import { useCatalog } from './useCatalog.ts';

const PRESETS: [number, string][] = [[1, 'เมื่อวาน'], [7, '7 วัน'], [14, '14 วัน'], [30, '30 วัน']];
const FIRST = 10;
const todayBkk = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const minus = (iso: string, d: number) => new Date(Date.parse(iso) - d * 86400_000).toISOString().slice(0, 10);
const baht = (n: number) => { const r = Math.round(Math.abs(n)); return `${n < 0 && r ? '−' : ''}฿${num(r)}`; };
const signed = (n: number) => (n > 0 && Math.round(n) ? `+${baht(n)}` : baht(n));

type Item = (ProductProfit | SkuProfit) & { image: string; skus?: SkuProfit[] };

/** Why a product lost money, in the shop's words. */
function whyLoss(p: Item): string {
  if (p.profit < 0) return 'ขายได้ไม่คุ้มทุน + ค่าธรรมเนียม แม้ยังไม่หักแอด';
  return `ก่อนหักแอดกำไร ${baht(p.profit)} แต่ค่าแอด ${baht(p.ads)}`;
}

export function SkuProfitApp() {
  useEffect(() => { document.title = 'กำไรต่อ SKU'; }, []);
  const { toast } = useUi();
  const { meta, rows, loading, error, supplierMap, priceMap, sellMap, labelMap, aliasMap, aliasForce, imageMap } = useCatalog();
  const [preset, setPreset] = useState<number | null>(7);
  const [to, setTo] = useState(minus(todayBkk(), 1));
  const [from, setFrom] = useState(minus(todayBkk(), 7));
  const [raw, setRaw] = useState<ProfitData | null>(null);
  const [view, setView] = useState<PageView>('all');
  const [level, setLevel] = useState<'product' | 'sku'>('product');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    api.profit(from, to).then((d) => { if (!cancelled) setRaw(d); }).catch((e) => { if (!cancelled) { setRaw(null); toast(e.message, 'bad'); } }).finally(() => !cancelled && setBusy(false));
    return () => { cancelled = true; };
  }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (days: number) => { setPreset(days); setTo(minus(todayBkk(), 1)); setFrom(minus(todayBkk(), days)); };
  const allRows = useMemo<CatalogRow[]>(() => [...rows, ...(meta?.web ?? []).map((w) => webToRow(w, 0))], [rows, meta?.web]);
  const lookup = useMemo(() => makeLookup(allRows, supplierMap, priceMap, labelMap, aliasMap, aliasForce), [allRows, supplierMap, priceMap, labelMap, aliasMap, aliasForce]);
  const imageOf = useMemo(() => {
    const first = new Map<string, string>();
    for (const r of allRows) { const k = `${r.tab}|${spuOf(r.sku)}`; if (r.image && !first.has(k)) first.set(k, r.image); }
    return (key: string) => imageMap.get(key)?.thumb || thumb(first.get(key) ?? '');
  }, [allRows, imageMap]);
  const shown = useMemo(() => (raw ? profitView(raw, view) : null), [raw, view]);
  const result = useMemo(() => (shown && !loading ? profit(shown.data, lookup, sellMap) : null), [shown, lookup, sellMap, loading]);

  const items = useMemo<Item[]>(() => (result?.products ?? []).flatMap((p): Item[] => {
    const image = p.known ? imageOf(p.key) : '';
    return level === 'sku' ? p.skus.map((s) => ({ ...s, image })) : [{ ...p, image }];
  }), [result, level, imageOf]);
  const winners = useMemo(() => items.filter((p) => p.net >= 0).sort((a, b) => b.net - a.net), [items]);
  const losers = useMemo(() => items.filter((p) => p.net < 0).sort((a, b) => a.net - b.net), [items]);
  const max = Math.max(1, winners[0]?.net ?? 0, -(losers[0]?.net ?? 0));
  const match = (p: Item) => `${p.label} ${p.spu} ${p.tab}`.toLowerCase().includes(q.trim().toLowerCase());

  const data = shown?.data, t = result?.total;
  const days = data ? Math.round((Date.parse(data.to) - Date.parse(data.from)) / 86400_000) + 1 : 0;
  const noAds = !!shown && (shown.missing.length > 0 || !shown.data.spend);
  const unit = level === 'sku' ? 'SKU' : 'สินค้า';
  const listKey = `${from}|${to}|${view}|${level}|${q}`;

  return (
    <div className="app skup">
      <SiteNav current="/catalog/profit/sku" />
      <header className="top">
        <div className="brand">
          <HomeLogo text="฿" />
          <div>
            <h1>กำไรต่อ SKU</h1>
            <p className="muted small clip">ตัวไหนทำกำไร ตัวไหนขาดทุน หลังหักค่าแอดแล้ว · ตัวเลขชุดเดียวกับหน้ากำไร</p>
          </div>
        </div>
      </header>

      <section className="card units-range">
        <div className="segmented" role="group" aria-label="ช่วงวัน">
          {PRESETS.map(([d, label]) => <button key={d} className={preset === d ? 'on' : ''} aria-pressed={preset === d} onClick={() => pick(d)}>{label}</button>)}
        </div>
        <label>ตั้งแต่<input type="date" value={from} max={to} onChange={(e) => { if (e.target.value) { setPreset(null); setFrom(e.target.value); } }} /></label>
        <label>ถึง<input type="date" value={to} min={from} max={todayBkk()} onChange={(e) => { if (e.target.value) { setPreset(null); setTo(e.target.value); } }} /></label>
        {raw?.split?.on && <PageTabs view={view} onChange={setView} />}
        {(busy || loading) && <span className="muted small" role="status">กำลังโหลด…</span>}
      </section>

      {error && <div className="error">โหลดแคตตาล็อกไม่ได้: {error}</div>}
      {noAds && <div className="error">อ่านค่าแอด{shown!.missing.map((m) => PAGE_LABEL[m.page]).join('และ')}ไม่ได้ กำไรในหน้านี้ยังไม่ได้หักค่าแอดส่วนนี้ ตัวที่เห็นว่ากำไรอาจขาดทุนจริง</div>}

      {result && data && t && !items.length && <section className="card muted">ยังไม่มีออเดอร์ในช่วงนี้ ลองเลือกช่วงวันที่ยาวขึ้น</section>}

      {result && data && t && items.length > 0 && (
        <div className={busy ? 'skup-busy' : ''}>
          <Flow winners={winners} losers={losers} loose={result.loose.total} net={t.profit} unit={unit} days={days} noAds={noAds} />

          <div className="skup-tools">
            <div className="segmented" role="group" aria-label="ระดับ">
              <button className={level === 'product' ? 'on' : ''} aria-pressed={level === 'product'} onClick={() => setLevel('product')}>รวมทุกไซส์</button>
              <button className={level === 'sku' ? 'on' : ''} aria-pressed={level === 'sku'} onClick={() => setLevel('sku')}>แยกทุก SKU</button>
            </div>
            <input type="search" placeholder="ค้นหาชื่อหรือ SKU" aria-label="ค้นหาชื่อหรือ SKU" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>

          <div className="skup-cols">
            <Side key={`w${listKey}`} tone="good" title="ตัวทำกำไร" list={winners.filter(match)} max={max} empty={q ? 'ไม่พบที่ค้นหา' : 'ช่วงนี้ยังไม่มีตัวที่กำไร'} />
            <Side key={`l${listKey}`} tone="bad" title="ตัวขาดทุน" list={losers.filter(match)} max={max} empty={q ? 'ไม่พบที่ค้นหา' : 'ช่วงนี้ไม่มีตัวขาดทุน'} />
          </div>

          {result.loose.campaigns.length > 0 && (
            <details className="card skup-loose">
              <summary><b>แอดที่ใช้เงินแต่ไม่มีออเดอร์จับคู่ได้</b> <span className="muted">{num(result.loose.campaigns.length)} แคมเปญ</span> <b className="bad">{baht(-result.loose.total)}</b></summary>
              <p className="muted small">ไม่รู้ว่าเป็นค่าแอดของสินค้าตัวไหน จึงไม่ใส่ให้ตัวใด แต่หักจากกำไรรวมแล้ว</p>
              <ul>{result.loose.campaigns.map((c) => <li key={c.id}><span>{c.name}</span><b>{baht(c.spend)}</b></li>)}</ul>
            </details>
          )}
        </div>
      )}

      <section className="card small muted profit-notes">
        <p><b>ที่มาของตัวเลข</b></p>
        <ul>
          <li>กำไรของแต่ละตัว = ยอดขาย − ทุน − ค่าธรรมเนียม − ค่าแอด · ยังไม่หักค่าใช้จ่ายคงที่{data ? ` · มีไฟล์ Page365 ${data.page365Days.length}/${days} วัน` : ''}</li>
          <li>ค่าแอดเป็นค่าประมาณ: ค่าแอดของแต่ละแคมเปญแบ่งให้สินค้าในบิลที่จับคู่กับแคมเปญนั้น ตามยอดขาย · บิลที่จับคู่แอดไม่ได้จะไม่มีค่าแอด{raw?.split?.on ? ' · เพจสองแบ่งทั้งบัญชีตามยอดขายของเพจสอง' : ''}</li>
          <li>บิลที่มีหลายตัว แบ่งยอดขายและค่าธรรมเนียมตามราคาของแต่ละตัว · TikTok / Shopee / Lazada นับเฉพาะออเดอร์ที่มีไฟล์ยอดเงิน{t?.noMoney ? ` (ยังขาด ${num(t.noMoney)} ออเดอร์)` : ''}</li>
        </ul>
      </section>
    </div>
  );
}

/** Winners − losers − loose ads = profit, as a waterfall on one scale: each bar starts where the one above ended. */
function Flow({ winners, losers, loose, net, unit, days, noAds }: { winners: Item[]; losers: Item[]; loose: number; net: number; unit: string; days: number; noAds: boolean }) {
  const up = winners.reduce((s, p) => s + p.net, 0), down = losers.reduce((s, p) => s + p.net, 0);
  const lo = Math.min(0, net, up + down), span = Math.max(up, 1) - lo;
  const steps = [
    { label: 'ตัวทำกำไร', note: `${num(winners.length)} ${unit}`, from: 0, to: up, value: signed(up), tone: 'good' },
    { label: 'ตัวขาดทุน', note: `${num(losers.length)} ${unit}`, from: up, to: up + down, value: baht(down), tone: 'bad' },
    ...(loose ? [{ label: 'แอดไม่มีออเดอร์', note: 'ไม่รู้ว่าของตัวไหน', from: up + down, to: net, value: baht(-loose), tone: 'bad' }] : []),
    { label: net < 0 ? 'ขาดทุนรวม' : 'เหลือกำไร', note: `${num(days)} วัน`, from: 0, to: net, value: baht(net), tone: net < 0 ? 'bad' : 'net' },
  ];
  const top = winners.slice(0, 3), topShare = up > 0 ? (top.reduce((s, p) => s + p.net, 0) / up) * 100 : 0;
  return (
    <section className="card skup-flow">
      <p className="muted">{net < 0 ? 'ขาดทุน' : 'กำไร'} {num(days)} วัน {noAds ? '(ยังหักค่าแอดไม่ครบ)' : 'หลังหักค่าแอด'}</p>
      <p className={`skup-hero ${net < 0 ? 'bad' : ''}`}>{baht(net)}</p>
      <p className="skup-say">
        {top.length > 0 && winners.length > 3 && <>{top.map((p) => p.label).join(', ')} ทำกำไร {num(topShare)}% ของกำไรจากทุกตัวที่กำไร </>}
        {losers.length > 0 && <>ถ้าตัวที่ขาดทุนเท่าทุน กำไรจะเพิ่มอีก {baht(-down)}</>}
      </p>
      <div className="skup-steps">
        {steps.map((s) => (
          <div key={s.label} className="skup-step">
            <span className="skup-step-label">{s.label}<small>{s.note}</small></span>
            <span className="skup-track" aria-hidden="true"><i className={s.tone} style={{ left: `${((Math.min(s.from, s.to) - lo) / span) * 100}%`, width: `${(Math.abs(s.to - s.from) / span) * 100}%` }} /></span>
            <b className={s.tone === 'net' ? '' : s.tone}>{s.value}</b>
          </div>
        ))}
      </div>
    </section>
  );
}

function Side({ tone, title, list, max, empty }: { tone: 'good' | 'bad'; title: string; list: Item[]; max: number; empty: string }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const sum = list.reduce((s, p) => s + p.net, 0);
  return (
    <section className={`card skup-side is-${tone}`}>
      <div className="skup-side-head"><h2>{title} <span className="muted">{num(list.length)}</span></h2><b className={tone}>{signed(sum)}</b></div>
      {!list.length && <p className="muted">{empty}</p>}
      <ul>
        {(all ? list : list.slice(0, FIRST)).map((p) => (
          <li key={p.key}>
            <button className="skup-row" aria-expanded={open === p.key} onClick={() => setOpen(open === p.key ? null : p.key)}>
              {p.image ? <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="skup-noimg" />}
              <span className="skup-main">
                <span className="skup-line"><b>{p.label}{'size' in p && p.size ? ` · ${p.size}` : ''}</b><b className={tone}>{signed(p.net)}</b></span>
                <span className="skup-bar" aria-hidden="true"><i style={{ '--w': `${(Math.abs(p.net) / max) * 100}%` } as CSSProperties} /></span>
                <span className="skup-line small muted"><span>{p.pieces ? `ขาย ${num(p.pieces)} ตัว · ตัวละ ${signed(p.net / p.pieces)}` : 'ไม่รู้จำนวนตัว'}</span>{p.unpriced > 0 && <span className="pill warn">ไม่มีทุน {num(p.unpriced)} ตัว</span>}</span>
                {p.net < 0 && <span className="small skup-why">{whyLoss(p)}</span>}
              </span>
            </button>
            {open === p.key && <Detail p={p} />}
          </li>
        ))}
      </ul>
      {list.length > FIRST && <button className="wide" onClick={() => setAll(!all)}>{all ? 'ย่อเหลือ 10 ตัวแรก' : `ดูทั้งหมด ${num(list.length)} ตัว`}</button>}
    </section>
  );
}

function Detail({ p }: { p: Item }) {
  const sizes = [...(p.skus ?? [])].sort((a, b) => b.net - a.net);
  const parts: [string, number][] = [['ยอดขาย', p.revenue], ['ทุน', -p.cost], ['ค่าธรรมเนียม', -p.fees], ['ค่าแอด', -p.ads]];
  return (
    <div className="skup-detail">
      <dl>
        {parts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{baht(v)}</dd></div>)}
        <div className="sum"><dt>{p.net < 0 ? 'ขาดทุน' : 'กำไร'}</dt><dd className={p.net < 0 ? 'bad' : 'good'}>{baht(p.net)}</dd></div>
      </dl>
      {p.unpriced > 0 && <p className="small warn">{num(p.unpriced)} ตัวไม่มีทุน นับเป็น 0 กำไรจริงต่ำกว่านี้ <a href="/catalog/todo">ไปเติมทุน</a></p>}
      <p className="small muted">{p.known ? `${p.tab} · ${p.spu}` : 'ไม่มีในแคตตาล็อก'} · {Object.entries(p.channels).map(([c, n]) => `${c} ${num(n ?? 0)} ตัว`).join(' · ')}</p>
      {sizes.length > 1 && (
        <table className="data-table">
          <thead><tr><th>ไซส์</th><th className="num">ขาย</th><th className="num">กำไร</th><th className="num">ต่อตัว</th></tr></thead>
          <tbody>{sizes.map((s) => (
            <tr key={s.key}><td title={s.spu}>{s.size || s.spu}</td><td className="num">{num(s.pieces)}</td><td className={`num ${s.net < 0 ? 'bad' : 'good'}`}>{signed(s.net)}</td><td className="num">{s.pieces ? signed(s.net / s.pieces) : '—'}</td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
