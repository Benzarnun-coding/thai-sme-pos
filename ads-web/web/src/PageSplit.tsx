// The page selector (/catalog/profit, /catalog/sales) and the list of bills to sort (/catalog/sales, worker/pageSplit.ts).

import { useEffect, useState } from 'react';
import { api, type PageBill, type ShopPage, type SignStep, type SplitState } from './api.ts';
import { num } from './fmt.ts';
import { PAGE_LABEL, PAGE_VIEWS, type PageView } from './pageView.ts';
import { thaiShortDate } from './purchase.ts';
import { useUi } from './ui.tsx';

export function PageTabs({ view, onChange }: { view: PageView; onChange: (v: PageView) => void }) {
  return (
    <div className="segmented" role="tablist" aria-label="เพจ">
      {PAGE_VIEWS.map(([v, label]) => <button key={v} className={view === v ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>)}
    </div>
  );
}

export function PageBills({ from, to, owner, canEdit, onChanged }: { from: string; to: string; owner: boolean; canEdit: boolean; onChanged: () => void }) {
  const { toast } = useUi();
  const [state, setState] = useState<(SplitState & { bills: PageBill[] }) | null>(null);
  const [busy, setBusy] = useState('');
  const load = () => api.pageSplit(from, to).then(setState).catch((e) => toast(e.message, 'bad'));
  useEffect(() => { load(); }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!state) return null;

  async function choose(b: PageBill, page: ShopPage | null) {
    setBusy(b.order_no);
    try {
      await api.choosePage(b.order_no, page);
      toast(page ? `บิล #${b.order_no} → ${PAGE_LABEL[page]}` : `บิล #${b.order_no} กลับไปใช้ค่าที่ระบบอ่านได้`, 'ok');
      await load(); onChanged();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(''); }
  }
  async function toggle() {
    setBusy('switch');
    try {
      const { on, dates } = await api.pageSplitSwitch(!state!.on);
      for (const [i, d] of dates.entries()) { setBusy(`จับคู่แอดใหม่ ${i + 1}/${dates.length} วัน…`); await api.pageSplitRecredit(d); }
      toast(on ? 'เปิดแยกเพจแล้ว' : 'ปิดแยกเพจแล้ว ทุกบิลกลับไปนับเป็นเพจหลัก', 'ok');
    } catch (e: any) { toast(`${e.message} · จับคู่แอดยังไม่ครบทุกวัน กดสวิตช์อีกครั้งเพื่อทำใหม่`, 'bad'); } finally { setBusy(''); await load(); onChanged(); }
  }

  /** Reads page two's sign (P2 / STM) on every bill since the split, newest first; bills chosen by hand stay as chosen. */
  async function readSigns() {
    setBusy('signs');
    const dates = new Set<string>();
    let found = 0;
    try {
      for (let p: number | null = 1; p !== null;) {
        const r: SignStep = await api.pageSigns(p, true);
        found += r.hits.length;
        for (const h of r.hits) if (h.was !== 'second') dates.add(h.date);
        setBusy(`อ่านบิลหน้า ${p} · เจอ ${found} ใบ…`);
        p = r.next;
      }
      if (state!.on) for (const [i, d] of [...dates].entries()) { setBusy(`จับคู่แอดใหม่ ${i + 1}/${dates.size} วัน…`); await api.pageSplitRecredit(d); }
      toast(`อ่านครบแล้ว เจอ P2/STM ${num(found)} ใบ`, 'ok');
    } catch (e: any) { toast(`${e.message} · อ่านยังไม่ครบ กดอีกครั้งได้`, 'bad'); } finally { setBusy(''); await load(); onChanged(); }
  }

  const pageNow = (b: PageBill) => (b.manual_page ?? b.auto_page ?? 'unknown') as ShopPage;
  const left = state.bills.filter((b) => pageNow(b) === 'unknown');
  const done = state.bills.filter((b) => pageNow(b) !== 'unknown');
  // "ไม่ทราบ" takes a choice back; on a bill whose sign says page two it has to be a choice of its own.
  const pick = (b: PageBill, p: ShopPage) => choose(b, p === 'unknown' && b.auto_page !== 'second' ? null : p);
  const table = (bills: PageBill[]) => (
    <div className="table-wrap">
      <table className="data-table">
        <thead><tr><th>บิล</th><th>สินค้า</th><th className="num">ยอด</th><th>คนเปิดบิล</th><th>เพจ</th></tr></thead>
        <tbody>
          {bills.map((b) => (
            <tr key={`${b.order_no}|${b.date}`}>
              <td><b>#{b.order_no}</b><div className="muted small">{thaiShortDate(b.date)}</div></td>
              <td className="small">{b.items || <span className="muted">อ่านสินค้าไม่ได้</span>}</td>
              <td className="num">{num(b.total)}</td>
              <td className="small">{b.opener && b.opener !== '-' ? b.opener : <span className="muted">ไม่ทราบ</span>}</td>
              <td>
                <div className="segmented small">
                  {(['main', 'second', 'unknown'] as ShopPage[]).map((p) => (
                    <button key={p} disabled={!canEdit || !!busy} className={pageNow(b) === p ? 'on' : ''} onClick={() => pick(b, p)}>{PAGE_LABEL[p]}</button>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="card table-card page-bills" id="page-bills">
      <div className="table-card-head">
        <div>
          <h2>บิลไม่ทราบเพจ {num(left.length)} ใบ</h2>
          <p className="muted small">บิลที่เขียน P2 หรือ STM นับเป็นเพจสองให้เอง ที่เหลือตรงนี้ไม่มีทั้งสัญลักษณ์และรหัสลูกค้า Facebook ระบบเลยไม่เดา เลือกเองได้ ดึงบิลใหม่แล้วค่าที่เลือกยังอยู่</p>
        </div>
        {owner && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {busy && !/^\d+$/.test(busy) && <span className="small muted">{busy === 'switch' ? 'กำลังบันทึก…' : busy === 'signs' ? 'กำลังอ่านบิล…' : busy}</span>}
            <button disabled={!!busy} onClick={readSigns} title="อ่านบิลใน Page365 ใหม่ทุกใบตั้งแต่เริ่มแยกเพจ (อ่านอย่างเดียว)">อ่าน P2/STM ใหม่</button>
            <button disabled={!!busy} onClick={toggle}>{state.on ? 'ปิดแยกเพจ' : 'เปิดแยกเพจ'}</button>
          </div>
        )}
      </div>
      {!state.on && <p className="small muted" style={{ padding: '0 18px 12px' }}>แยกเพจปิดอยู่ ทุกบิลนับเป็นเพจหลัก · เลือกเพจไว้ก่อนได้ มีผลตอนเปิด</p>}
      {left.length > 0 && table(left)}
      {done.length > 0 && <details style={{ padding: '8px 18px 14px' }}><summary className="small">เพจสองจาก P2/STM และที่เลือกเอง {num(done.length)} ใบ</summary>{table(done)}</details>}
    </section>
  );
}
