import type { MouseEvent } from 'react';

/**
 * The standalone pages, grouped by job (Benz 2026-12-08: 16 links in one strip were too many to scan).
 * Top row = the groups; the row under it = the pages of the group you are in. A group's link opens its first page.
 * "/" is the ads dashboard (home).
 */
const GROUPS = [
  { label: 'แอด', pages: [['/', 'แอด'], ['/botkb', 'คลังคำตอบบอท']] },
  { label: 'สั่งของ', pages: [['/catalog/orders', 'สั่งของ'], ['/catalog/todo', 'งานค้าง'], ['/catalog/stock', 'สต็อก'], ['/catalog/production', 'สั่งผลิต'], ['/gosell', 'GoSell']] },
  { label: 'สินค้า', pages: [['/catalog', 'แคตตาล็อก'], ['/substitutes', 'ตัวแทน']] },
  { label: 'ตัวเลข', pages: [['/catalog/sales', 'ยอดขาย (ชิ้น)'], ['/catalog/profit', 'กำไร'], ['/catalog/profit/sku', 'กำไรต่อ SKU']] },
  { label: 'คอนเทนต์', pages: [['/studio', 'วัตถุดิบ'], ['/studio/train', 'ห้องฝึก'], ['/studio/sets', 'ห้องจับคู่']] },
  { label: 'ทีม', pages: [['/brain', 'สมองกลาง'], ['/requests', 'ไอเดียเว็บ']] },
] as const;

export type SitePath = (typeof GROUPS)[number]['pages'][number][0];

/** Same two rows on every page, so moving between them never needs a typed URL. */
export function SiteNav({ current }: { current: SitePath }) {
  const group = GROUPS.find((g) => g.pages.some(([href]) => href === current)) ?? GROUPS[0];
  return (
    <nav className="site-nav" aria-label="หน้าต่างๆ">
      <div className="site-nav-groups">
        {GROUPS.map((g) => (
          <a key={g.label} href={g.pages[0][0]} className={g === group ? 'on' : ''}>{g.label}</a>
        ))}
      </div>
      {group.pages.length > 1 && (
        <div className="site-nav-pages">
          {group.pages.map(([href, label]) => (
            <a key={href} href={href} className={href === current ? 'on' : ''} aria-current={href === current ? 'page' : undefined}>{label}</a>
          ))}
        </div>
      )}
    </nav>
  );
}

/** The square logo top-left: always leads back to the home page. */
export function HomeLogo({ text, onClick }: { text: string; onClick?: (e: MouseEvent<HTMLAnchorElement>) => void }) {
  return <a className="logo" href="/" title="กลับหน้าแรก" aria-label="กลับหน้าแรก" onClick={onClick}>{text}</a>;
}
