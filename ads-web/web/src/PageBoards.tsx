// The overview's two-page parts (worker/pageSplit.ts): both pages side by side, and page two's campaigns.
// Page two's ad account is only looked at: no rule, budget or button here reaches it.

import type { OverviewActual, PageTotals, PageTwo, ShopPage } from './api.ts';
import { baht, num } from './fmt.ts';
import { PAGE_LABEL, type PageView } from './pageView.ts';

interface MetaSum { spend: number; purchases: number; value: number }

/** Sales, ads and profit of each page. Real Page365 days when there are any; otherwise (today) Meta's own count, without profit. */
export function PagesCompare({ actual, main, second, loading, onPick }: { actual: OverviewActual | null; main: MetaSum; second: MetaSum | null; loading: boolean; onPick: (v: PageView) => void }) {
  const by = actual?.by_page ?? null;
  if (actual && !by) return null;
  const real = (page: ShopPage | 'all', t: PageTotals) => {
    const noAds = page === 'unknown', unread = t.ads_second === null;
    return { page, revenue: baht(t.revenue), orders: num(t.orders), ads: noAds ? '–' : unread && page === 'second' ? 'อ่านไม่ได้' : baht(t.ads), cost: baht(t.cost + t.fees), net: t.net, unread, roas: !noAds && !unread && t.ads ? num(t.revenue / t.ads, 2) : '–' };
  };
  const tagged = (page: ShopPage | 'all', t: MetaSum | null) => ({
    page, revenue: t ? baht(t.value) : '–', orders: t ? num(t.purchases) : '–', ads: t ? baht(t.spend) : loading ? '…' : 'อ่านไม่ได้', cost: '–', net: null, unread: false, roas: t?.spend ? num(t.value / t.spend, 2) : '–',
  });
  const rows = by
    ? [real('main', by.main), real('second', by.second), ...(by.unknown.orders ? [real('unknown', by.unknown)] : []), real('all', actual!)]
    : [tagged('main', main), tagged('second', second), tagged('all', second && { spend: main.spend + second.spend, purchases: main.purchases + second.purchases, value: main.value + second.value })];
  return (
    <section className="card table-card">
      <div className="table-card-head">
        <div>
          <h2>เทียบสองเพจ</h2>
          <p className="muted small">{by
            ? `ยอดและทุนจากบิล Page365${actual!.covered < actual!.dates ? ` (${actual!.covered}/${actual!.dates} วันที่มีบิล)` : ''} · ค่าแอดจาก Meta ของแต่ละบัญชี`
            : 'ยังไม่มีบิล Page365 ของช่วงนี้ ยอดเป็นตามที่ Meta นับ จึงยังไม่มีกำไร'}</p>
        </div>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>เพจ</th><th className="num">ยอดขาย</th><th className="num">ออเดอร์</th><th className="num">ค่าแอด</th><th className="num">ทุน+ค่าใช้จ่าย</th><th className="num">กำไรสุทธิ</th><th className="num">ROAS</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.page}>
                <td>{r.page === 'all' ? <b>รวม</b> : r.page === 'unknown' ? <a href="/catalog/sales#page-bills">{PAGE_LABEL.unknown}</a>
                  : <button className="ghost small" onClick={() => onPick(r.page as PageView)}>{PAGE_LABEL[r.page]} ›</button>}</td>
                <td className="num">{r.revenue}</td>
                <td className="num">{r.orders}</td>
                <td className="num">{r.ads}</td>
                <td className="num">{r.cost}</td>
                <td className="num strong">{r.net === null ? '–' : <span className={r.net < 0 ? 'bad' : 'good'}>{baht(r.net)}</span>}{r.unread && <div className="muted small">ยังไม่หักแอดเพจสอง</div>}</td>
                <td className="num">{r.roas}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function PageTwoCampaigns({ two }: { two: PageTwo }) {
  const rows = two.campaigns ?? [];
  return (
    <section className="card table-card">
      <div className="table-card-head">
        <div>
          <h2>แคมเปญเพจสอง {num(rows.length)} ตัว</h2>
          <p className="muted small">ค่าแอดและยอดตามที่ Meta นับในบัญชี PKjeans2 · ดูอย่างเดียว กฎอัตโนมัติไม่แตะบัญชีนี้</p>
        </div>
      </div>
      {rows.length === 0 ? <p className="muted small" style={{ padding: '0 18px 12px' }}>ช่วงนี้ไม่มีแคมเปญที่ใช้เงิน</p> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>แคมเปญ</th><th className="num">ใช้จ่าย</th><th className="num">ออเดอร์</th><th className="num">ยอดขาย</th><th className="num">ค่าแอด/ออเดอร์</th><th className="num">ROAS</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="num">{baht(c.spend)}</td>
                  <td className="num">{num(c.purchases)}</td>
                  <td className="num">{baht(c.purchase_value)}</td>
                  <td className="num">{c.purchases ? baht(c.spend / c.purchases) : '–'}</td>
                  <td className="num">{c.spend ? num(c.purchase_value / c.spend, 2) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
