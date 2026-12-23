// The page selector (/catalog/profit, /catalog/sales) and the list of bills to sort (/catalog/sales, worker/pageSplit.ts).

import { useEffect, useState } from 'react';
import { api, type PageBill, type ShopPage, type SplitState } from './api.ts';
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

  const left = state.bills.filter((b) => (b.manual_page ?? 'unknown') === 'unknown');
  const done = state.bills.filter((b) => b.manual_page === 'main' || b.manual_page === 'second');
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
                    <button key={p} disabled={!canEdit || !!busy} className={(b.manual_page ?? 'unknown') === p ? 'on' : ''} onClick={() => choose(b, p === 'unknown' ? null : p)}>{PAGE_LABEL[p]}</button>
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
          <p className="muted small">Page365 ไม่มีรหัสลูกค้า Facebook ในบิลพวกนี้ ระบบเลยไม่เดา เลือกเองได้ ดึงบิลใหม่แล้วค่าที่เลือกยังอยู่</p>
        </div>
        {owner && <button disabled={!!busy} onClick={toggle}>{busy && !/^\d+$/.test(busy) ? (busy === 'switch' ? 'กำลังบันทึก…' : busy) : state.on ? 'ปิดแยกเพจ' : 'เปิดแยกเพจ'}</button>}
      </div>
      {!state.on && <p className="small muted" style={{ padding: '0 18px 12px' }}>แยกเพจปิดอยู่ ทุกบิลนับเป็นเพจหลัก · เลือกเพจไว้ก่อนได้ มีผลตอนเปิด</p>}
      {left.length > 0 && table(left)}
      {done.length > 0 && <details style={{ padding: '8px 18px 14px' }}><summary className="small">เลือกเองแล้ว {num(done.length)} ใบ</summary>{table(done)}</details>}
    </section>
  );
}
