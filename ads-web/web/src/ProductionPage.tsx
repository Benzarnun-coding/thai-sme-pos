// /catalog/production — "สั่งผลิต" (idea #43, Moss): a list of production orders for stock, moved by hand through
// spec → quote → sample → order (confirmed + deposit) → QC → done. Typed numbers only; nothing feeds stock or costs.

import { useEffect, useState } from 'react';
import { HomeLogo, SiteNav } from './SiteNav.tsx';
import { num } from './fmt.ts';
import { useUi } from './ui.tsx';

type Stage = 'spec' | 'quote' | 'sample' | 'order' | 'qc' | 'done';
interface Order {
  id: number; code: string; spec: string; moq: number | null; qty: number | null; factory: string; unit_price: number | null;
  extra_cost: number | null; lead_days: number | null; needs_sample: number; stage: Stage; deposit: number | null; note: string; updated_at: string;
}

const STEPS: [Stage, string][] = [
  ['spec', '1 สเปก/MOQ'], ['quote', '2 ใบเสนอราคา'], ['sample', '3 ตัวอย่าง'], ['order', '4 ยืนยัน+มัดจำ'], ['qc', '5 ตรวจ QC'], ['done', 'เสร็จ'],
];

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data: any = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

type Form = { [k: string]: string | number | boolean | undefined; id?: number; sample?: boolean };
const n = (s: string) => (s.trim() === '' ? null : Number(s));
const total = (o: Order) => (o.qty == null || o.unit_price == null ? null : o.qty * o.unit_price + (o.extra_cost ?? 0));
/** The step after this one; the sample step is skipped when the product needs none. */
function nextStage(o: Order): Stage {
  const i = STEPS.findIndex(([s]) => s === o.stage);
  const next = STEPS[Math.min(i + 1, STEPS.length - 1)][0];
  return next === 'sample' && !o.needs_sample ? 'order' : next;
}

export function ProductionApp() {
  useEffect(() => { document.title = 'สั่งผลิต'; }, []);
  const { toast, confirm } = useUi();
  const [items, setItems] = useState<Order[] | null>(null);
  const [edit, setEdit] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => call<{ items: Order[] }>('GET', '/api/production').then((r) => setItems(r.items)).catch((e) => toast(e.message, 'bad'));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const body = (o: Order, patch: Partial<Order>) => ({ ...o, needs_sample: !!o.needs_sample, ...patch });
  const save = async (payload: unknown, done?: string) => {
    setBusy(true);
    try { await call('POST', '/api/production', payload); if (done) toast(done, 'ok'); setEdit(null); await load(); }
    catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const remove = async (o: Order) => {
    if (!(await confirm({ title: `ลบรายการ ${o.code}?`, body: 'ลบแล้วเอากลับไม่ได้', confirmLabel: 'ลบ', tone: 'danger' }))) return;
    try { await call('DELETE', `/api/production?id=${o.id}`); await load(); } catch (e: any) { toast(e.message, 'bad'); }
  };
  const open = (o?: Order) => setEdit(o ? {
    id: o.id, code: o.code, spec: o.spec, moq: o.moq?.toString() ?? '', qty: o.qty?.toString() ?? '', factory: o.factory, unit_price: o.unit_price?.toString() ?? '',
    extra_cost: o.extra_cost?.toString() ?? '', lead_days: o.lead_days?.toString() ?? '', deposit: o.deposit?.toString() ?? '', note: o.note, stage: o.stage, sample: !!o.needs_sample,
  } : { code: '', stage: 'spec', sample: true });
  const set = (k: string, v: string) => setEdit((e) => ({ ...e, [k]: v }));
  const submit = () => edit && save({
    id: edit.id, code: edit.code, spec: String(edit.spec ?? ''), moq: n(String(edit.moq ?? '')), qty: n(String(edit.qty ?? '')), factory: String(edit.factory ?? ''), unit_price: n(String(edit.unit_price ?? '')),
    extra_cost: n(String(edit.extra_cost ?? '')), lead_days: n(String(edit.lead_days ?? '')), deposit: n(String(edit.deposit ?? '')), note: String(edit.note ?? ''), stage: String(edit.stage ?? 'spec'), needs_sample: edit.sample !== false,
  }, 'บันทึกแล้ว');
  const field = (k: string, label: string, ph = '', type = 'text') => <label>{label}<input type={type} value={String(edit?.[k] ?? '')} placeholder={ph} onChange={(e) => set(k, e.target.value)} /></label>;

  return (
    <div className="kb-page">
      <SiteNav current="/catalog/production" />
      <header className="kb-head">
        <div className="row"><HomeLogo text="ตท" /><h1>สั่งผลิต</h1></div>
        <p className="muted small">ใช้ติดตามการสั่งผลิตสินค้าเข้าสต็อก 5 ขั้น: สเปก/MOQ → ใบเสนอราคา → ตัวอย่าง → ยืนยัน+มัดจำ → ตรวจ QC · ตัวเลขทุกช่องพิมพ์เอง
          ยอดรวม = จำนวน × ราคาต่อหน่วย + ค่าใช้จ่ายแฝง · ไม่ไปแก้สต็อก ต้นทุน หรือกฎแอด (รับของเข้าสต็อกทำที่หน้า สต็อก)</p>
        <div><button onClick={() => open()}>+ เพิ่มรายการสั่งผลิต</button></div>
      </header>

      {edit && (
        <section className="card" style={{ display: 'grid', gap: 8 }}>
          <b>{edit.id ? `แก้ไข ${String(edit.code)}` : 'รายการใหม่'}</b>
          {field('code', 'รหัสสินค้า', '501/1')}
          <label>สเปก (ประเภท คุณสมบัติ วัสดุ)<textarea rows={3} value={String(edit.spec ?? '')} onChange={(e) => set('spec', e.target.value)} /></label>
          {field('moq', 'MOQ ขั้นต่ำของโรงงาน', '', 'number')}
          {field('factory', 'โรงงาน')}
          {field('unit_price', 'ราคาต่อหน่วย (บาท)', '', 'number')}
          {field('extra_cost', 'ค่าใช้จ่ายแฝง เช่น ค่าบล็อก ค่าพิมพ์ (บาท)', '', 'number')}
          {field('lead_days', 'ระยะเวลาผลิต (วัน)', '', 'number')}
          {field('qty', 'จำนวนที่สั่ง', '', 'number')}
          {field('deposit', 'มัดจำที่จ่ายแล้ว (บาท)', '', 'number')}
          <label className="row"><input type="checkbox" checked={edit.sample !== false} onChange={(e) => setEdit({ ...edit, sample: e.target.checked })} /> ต้องทำตัวอย่างก่อน (สินค้าใหม่)</label>
          <label>ขั้นตอน<select value={String(edit.stage)} onChange={(e) => set('stage', e.target.value)}>{STEPS.map(([s, l]) => <option key={s} value={s}>{l}</option>)}</select></label>
          <label>หมายเหตุ<textarea rows={2} value={String(edit.note ?? '')} onChange={(e) => set('note', e.target.value)} /></label>
          <div className="row"><button disabled={busy || !String(edit.code ?? '').trim()} onClick={submit}>บันทึก</button> <button className="ghost" onClick={() => setEdit(null)}>ยกเลิก</button></div>
        </section>
      )}

      {items === null ? <p className="muted">กำลังโหลด…</p> : items.length === 0 ? <section className="card"><p className="muted">ยังไม่มีรายการ — กด "เพิ่มรายการสั่งผลิต"</p></section> : items.map((o) => {
        const t = total(o);
        return (
          <section className="card" key={o.id} style={{ display: 'grid', gap: 6 }}>
            <div className="row"><b>{o.code}</b> <span className="muted small">{o.factory}</span> <span className="muted small">· {STEPS.find(([s]) => s === o.stage)?.[1]}</span></div>
            {o.spec && <p className="small" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{o.spec}</p>}
            <p className="muted small" style={{ margin: 0 }}>
              MOQ {o.moq == null ? '–' : num(o.moq)} · สั่ง {o.qty == null ? '–' : num(o.qty)} ชิ้น · {o.unit_price == null ? 'ยังไม่มีราคา' : `฿${num(o.unit_price)}/ชิ้น`}
              {o.extra_cost ? ` + แฝง ฿${num(o.extra_cost)}` : ''} · ผลิต {o.lead_days == null ? '–' : `${o.lead_days} วัน`}
              {t != null && <> · <b>รวม ฿{num(t)}</b></>}{o.deposit != null && <> · มัดจำแล้ว ฿{num(o.deposit)}{t != null && ` (ค้าง ฿${num(Math.max(0, t - o.deposit))})`}</>}
            </p>
            {o.note && <p className="muted small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{o.note}</p>}
            <div className="row">
              {o.stage !== 'done' && <button disabled={busy} onClick={() => save(body(o, { stage: nextStage(o) }))}>ไปขั้นต่อไป →</button>}
              <button className="ghost small" onClick={() => open(o)}>แก้ไข</button>
              <button className="ghost small" onClick={() => remove(o)}>ลบ</button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
