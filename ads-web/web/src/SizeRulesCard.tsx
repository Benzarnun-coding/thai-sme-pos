// Size-scoped supplier rules on /catalog/orders (Max 2026-12-02). A listed size goes to that shop; "ไซส์อื่น" covers
// every other size; otherwise the model-level supplier (จำไว้ทุกวัน) still applies. One rule set can be saved for
// several colours of a code at once (200, 200/3, 200/4, 200/5).

import { useMemo, useState } from 'react';
import type { CatalogSizeSupplier } from './api.ts';
import { COLOR_NAMES, compareSize, normSizeToken, spuOf, type CatalogRow } from './catalog.ts';
import { num } from './fmt.ts';
import { useUi } from './ui.tsx';

const WAIST = ['28', '29', '30', '31', '32', '34', '36'];

interface Product { key: string; tab: string; spu: string; code: string; color: string; name: string; sizes: string[] }
interface Draft { id: number; sizes: Set<string>; extra: string; shop: string }
interface Cluster { sig: string; code: string; tab: string; products: Product[]; rules: CatalogSizeSupplier[] }

const colorOf = (code: string) => COLOR_NAMES[code.toUpperCase()] ?? code;
const emptyDraft = (id: number): Draft => ({ id, sizes: new Set(), extra: '', shop: '' });

function codeHit(code: string, word: string): boolean {
  const c = code.toLowerCase(), w = word.toLowerCase();
  return c === w || c.startsWith(`${w}/`) || c.startsWith(`${w}-`);
}

function tokensOf(d: Draft): string[] {
  const extra = d.extra.split(/[\s,]+/).map((s) => normSizeToken(s)).filter(Boolean);
  return [...new Set([...d.sizes].map((s) => normSizeToken(s)).filter(Boolean).concat(extra))];
}

export function SizeRulesCard({ rows, saved, suppliers, targets, canEdit, onSave }: {
  rows: CatalogRow[];
  saved: CatalogSizeSupplier[];
  suppliers: Map<string, string>;
  targets: string[];
  canEdit: boolean;
  onSave: (items: { tab: string; spu: string; rules: { sizes: string[]; rest?: boolean; shop: string }[] }[]) => Promise<void>;
}) {
  const { toast, confirm } = useUi();
  const [form, setForm] = useState(false);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [drafts, setDrafts] = useState<Draft[]>([emptyDraft(1)]);
  const [restShop, setRestShop] = useState('');
  const [busy, setBusy] = useState(false);
  const [seq, setSeq] = useState(2);

  const products = useMemo(() => {
    const m = new Map<string, Product>();
    for (const r of rows) {
      const spu = spuOf(r.sku);
      const key = `${r.tab}|${spu}`;
      const p = m.get(key) ?? { key, tab: r.tab, spu, code: r.code || spu, color: r.color, name: r.name, sizes: [] };
      if (r.size && !p.sizes.includes(r.size)) p.sizes.push(r.size);
      m.set(key, p);
    }
    for (const p of m.values()) p.sizes.sort(compareSize);
    return [...m.values()].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }) || a.color.localeCompare(b.color));
  }, [rows]);
  const byKey = useMemo(() => new Map(products.map((p) => [p.key, p])), [products]);

  const clusters = useMemo(() => {
    const byProduct = new Map<string, CatalogSizeSupplier[]>();
    for (const s of saved) byProduct.set(`${s.tab}|${s.spu}`, [...(byProduct.get(`${s.tab}|${s.spu}`) ?? []), s]);
    const out = new Map<string, Cluster>();
    for (const [key, rules] of byProduct) {
      const p = byKey.get(key) ?? { key, tab: rules[0].tab, spu: rules[0].spu, code: rules[0].spu, color: '', name: '', sizes: [] };
      const sig = `${p.tab}|${p.code}|${rules.map((r) => `${r.rest ? '*' : r.sizes}=${r.shop}`).sort().join(';')}`;
      const c = out.get(sig) ?? { sig, code: p.code, tab: p.tab, products: [], rules };
      c.products.push(p);
      out.set(sig, c);
    }
    return [...out.values()].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }) || a.tab.localeCompare(b.tab));
  }, [saved, byKey]);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? products.filter((p) => words.every((w) => codeHit(p.code, w) || p.name.toLowerCase().includes(w) || colorOf(p.color).toLowerCase().includes(w) || p.tab.toLowerCase() === w)).slice(0, 40) : [];
  const choices = useMemo(() => {
    const s = new Set<string>();
    for (const key of picked) for (const size of byKey.get(key)?.sizes ?? []) s.add(size);
    return [...s].sort(compareSize);
  }, [picked, byKey]);

  const reset = () => { setPicked(new Set()); setDrafts([emptyDraft(1)]); setRestShop(''); setQ(''); setSeq(2); };
  const togglePick = (key: string) => setPicked((prev) => {
    const n = new Set(prev);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  });
  const patch = (id: number, fn: (d: Draft) => Draft) => setDrafts((ds) => ds.map((d) => (d.id === id ? fn(d) : d)));

  const edit = (c: Cluster) => {
    const keys = c.products.map((p) => p.key);
    const choice = new Set(keys.flatMap((k) => byKey.get(k)?.sizes ?? []));
    const sizeRules = c.rules.filter((r) => !r.rest);
    setPicked(new Set(keys));
    setRestShop(c.rules.find((r) => r.rest)?.shop ?? '');
    setDrafts((sizeRules.length ? sizeRules : [{ sizes: '', shop: '' }]).map((r, i) => {
      const known = new Set<string>();
      const extra: string[] = [];
      for (const t of r.sizes.split(',').filter(Boolean)) {
        if (choice.has(t)) known.add(t); else extra.push(t);
      }
      return { id: i + 1, sizes: known, extra: extra.join(' '), shop: r.shop };
    }));
    setSeq(sizeRules.length + 2);
    setForm(true);
  };

  const save = async (items: { tab: string; spu: string; rules: { sizes: string[]; rest?: boolean; shop: string }[] }[]) => {
    setBusy(true);
    try { await onSave(items); setForm(false); reset(); } catch { /* the page shows the error */ } finally { setBusy(false); }
  };

  const submit = async () => {
    if (!picked.size) { toast('เลือกรุ่นอย่างน้อย 1 รุ่น', 'bad'); return; }
    const rules: { sizes: string[]; rest?: boolean; shop: string }[] = [];
    const seen = new Set<string>();
    for (const d of drafts) {
      const sizes = tokensOf(d);
      if (!sizes.length && !d.shop.trim()) continue;
      if (!sizes.length || !d.shop.trim()) { toast('แต่ละข้อต้องมีทั้งไซส์และร้าน', 'bad'); return; }
      for (const s of sizes) {
        if (!s.endsWith('+') && seen.has(s)) { toast(`ไซส์ ${s} ซ้ำ`, 'bad'); return; }
        if (!s.endsWith('+')) seen.add(s);
      }
      rules.push({ sizes, shop: d.shop.trim() });
    }
    if (restShop.trim()) rules.push({ sizes: [], rest: true, shop: restShop.trim() });
    if (!rules.length) { toast('ใส่ไซส์กับร้าน หรือใช้ "ลบ" เพื่อล้างกฎ', 'bad'); return; }
    const items = [...picked].map((key) => {
      const p = byKey.get(key);
      const [tab, spu] = p ? [p.tab, p.spu] : key.split('|');
      return { tab, spu, rules };
    });
    await save(items);
  };

  const remove = async (c: Cluster) => {
    const ok = await confirm({ title: `ลบกฎตามไซส์ของ ${c.code}?`, body: `${num(c.products.length)} รุ่นจะกลับไปใช้ร้านประจำ หรือร้านในชีต`, confirmLabel: 'ลบกฎ', tone: 'danger' });
    if (!ok) return;
    await save(c.products.map((p) => ({ tab: p.tab, spu: p.spu, rules: [] })));
  };

  const ruleText = (rules: CatalogSizeSupplier[]) => rules
    .slice()
    .sort((a, b) => Number(a.rest) - Number(b.rest))
    .map((r) => (r.rest ? `ไซส์อื่น → ${r.shop}` : `${r.sizes.split(',').join(', ')} → ${r.shop}`))
    .join(' · ');

  return (
    <section className="card po-size-card">
      <div className="table-card-head">
        <div>
          <h2>ร้านตามไซส์</h2>
          <p className="muted small">ไซส์ที่ระบุไปร้านนั้น · ไซส์อื่นไปร้านในช่อง "ไซส์อื่น" ถ้าใส่ไว้ · ที่เหลือใช้ร้านประจำของรุ่น (จำไว้ทุกวัน) หรือร้านในชีต · กฎตามไซส์ทับร้านประจำเฉพาะไซส์ที่ระบุ · ถ้าใบ PK แล้วสต็อกโกดัง PK ไม่พอ (หลังตั้งยอดเริ่ม) ส่วนที่ขาดไป ส.ประสาน ให้เอง</p>
        </div>
        {canEdit && !form && <button className="small primary" onClick={() => { reset(); setForm(true); }}>เพิ่มกฎ</button>}
      </div>
      {clusters.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>รุ่น</th><th>กฎ</th>{canEdit && <th />}</tr></thead>
            <tbody>
              {clusters.map((c) => {
                const model = suppliers.get(c.products[0]?.key ?? '');
                return (
                  <tr key={c.sig}>
                    <td>
                      <b>{c.code}</b> <span className="muted small">{c.tab} · {num(c.products.length)} สี</span>
                      <div className="muted small">{c.products.map((p) => colorOf(p.color) || p.spu).slice(0, 6).join(' · ')}{c.products.length > 6 ? ' …' : ''}</div>
                    </td>
                    <td className="small">
                      {ruleText(c.rules)}
                      {model && <div className="muted">ร้านประจำทั้งรุ่น: {model} · ใช้กับไซส์ที่ไม่มีในกฎนี้ เมื่อไม่ได้ตั้งไซส์อื่น</div>}
                    </td>
                    {canEdit && (
                      <td className="row-actions">
                        <button className="link small" disabled={busy} onClick={() => edit(c)}>แก้</button>
                        <button className="link small" disabled={busy} onClick={() => remove(c)}>ลบ</button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!clusters.length && <p className="muted small po-hint">ยังไม่มีกฎตามไซส์ · ทุกรุ่นใช้ร้านประจำหรือร้านในชีตทั้งรุ่น</p>}
      {form && canEdit && (
        <div className="po-size-form">
          <div className="po-size-row">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหารุ่น เช่น 200 หรือ 200/3" aria-label="ค้นหารุ่นที่จะตั้งกฎตามไซส์" />
            {hits.length > 0 && <button className="small" onClick={() => setPicked((prev) => new Set([...prev, ...hits.map((p) => p.key)]))}>เลือกที่แสดง ({num(hits.length)})</button>}
            {picked.size > 0 && <span className="small muted">เลือกแล้ว {num(picked.size)} รุ่น</span>}
          </div>
          {q.trim() && (
            <div className="po-sizes">
              {hits.map((p) => (
                <label key={p.key} className="check">
                  <input type="checkbox" checked={picked.has(p.key)} onChange={() => togglePick(p.key)} />
                  {p.code} {colorOf(p.color)} <span className="muted">{p.tab}</span>
                </label>
              ))}
              {!hits.length && <span className="muted small">ไม่พบรุ่นนี้ในแคตตาล็อก</span>}
            </div>
          )}
          {picked.size > 0 && <p className="small">{[...picked].slice(0, 8).map((k) => byKey.get(k)?.code ?? k).filter((c, i, a) => a.indexOf(c) === i).join(', ')}{picked.size > 8 ? ` และอีก ${num(picked.size - 8)}` : ''}</p>}
          {drafts.map((d, i) => (
            <div key={d.id} className="po-size-block">
              <div className="po-size-row">
                <span className="small">ข้อ {i + 1} · ไซส์</span>
                <button className="link small" onClick={() => patch(d.id, (x) => ({ ...x, sizes: new Set([...x.sizes, ...choices.filter((s) => WAIST.includes(s))]) }))}>ติ๊ก 28–36</button>
                <button className="link small" onClick={() => patch(d.id, (x) => ({ ...x, extra: x.extra.includes('38+') ? x.extra : `${x.extra} 38+`.trim() }))}>38 ขึ้นไป</button>
                {drafts.length > 1 && <button className="link small" onClick={() => setDrafts((ds) => ds.filter((x) => x.id !== d.id))}>เอาข้อนี้ออก</button>}
              </div>
              <div className="po-sizes">
                {choices.map((s) => (
                  <label key={s} className="check">
                    <input type="checkbox" checked={d.sizes.has(s)} onChange={() => patch(d.id, (x) => {
                      const sizes = new Set(x.sizes);
                      if (sizes.has(s)) sizes.delete(s); else sizes.add(s);
                      return { ...x, sizes };
                    })} />
                    {s}
                  </label>
                ))}
                {!choices.length && <span className="muted small">เลือกรุ่นก่อน แล้วไซส์ของรุ่นนั้นจะขึ้นให้ติ๊ก</span>}
              </div>
              <div className="po-size-row">
                <input value={d.extra} onChange={(e) => patch(d.id, (x) => ({ ...x, extra: e.target.value }))} placeholder="ไซส์เพิ่ม เช่น 38+" aria-label="ไซส์ที่พิมพ์เอง" list="po-size-targets" />
                <input value={d.shop} onChange={(e) => patch(d.id, (x) => ({ ...x, shop: e.target.value }))} placeholder="ร้านหรือโกดัง เช่น PK" aria-label="ร้านของไซส์เหล่านี้" list="po-size-targets" />
              </div>
            </div>
          ))}
          <div className="po-size-row">
            <button className="small" onClick={() => { setDrafts((ds) => [...ds, emptyDraft(seq)]); setSeq((n) => n + 1); }}>+ ข้อไซส์อีกชุด</button>
            <label className="small">ไซส์อื่นไปร้าน
              <input value={restShop} onChange={(e) => setRestShop(e.target.value)} placeholder="ว่าง = ใช้ร้านประจำของรุ่น" aria-label="ร้านของไซส์ที่ไม่ได้ระบุ" list="po-size-targets" />
            </label>
          </div>
          <div className="po-size-row">
            <button className="small primary" disabled={busy} onClick={submit}>บันทึกกฎ</button>
            <button className="small" disabled={busy} onClick={() => { setForm(false); reset(); }}>ยกเลิก</button>
          </div>
          <datalist id="po-size-targets">{targets.map((n) => <option key={n} value={n} />)}<option value="PK" /><option value="ส.ประสาน" /></datalist>
        </div>
      )}
    </section>
  );
}
