// สมองกลาง (Benz 2026-11-30: "ตรงนี้ผมอยากให้คุณทำเองได้ไหม เป็นสมองกลาง"). The rules decide campaign by campaign
// from fixed thresholds; nobody looked at the whole: will the month reach the goal, which products to push, are the
// thresholds right. Every Monday after the morning run (and on demand) Claude reads the week's real numbers and:
//   - writes a short analysis (forecast vs the monthly goal, what worked, what didn't) → brain_notes + /brain + Discord
//   - acts inside fixed bounds (Benz: "ปรับเองในขอบเขต"): which product families the test-ad task list pushes or rests,
//     the goal's scale MER (when the cap may grow), the test-ad start budget, the site-made pictures per day
//   - lists what only people can do (prices, promos, new products, photos) for Benz and Max.
// Everything it changes is logged with the before value; settings key `brain` holds focus/avoid; switch: autopilot.brain.

export const BOUNDS = {
  scale_mer: [3.4, 4.4] as const,
  test_budget: [50, 150] as const,
  images_per_day: [5, 12] as const, // Benz 2026-12-03: at least 5 a day, "ปรับเพดานเองได้ดีกว่า"; 12 = one per hourly run 08:15–19:15
  families: 3,
};

/**
 * The goal counts yesterday's month, so a Monday run on the 1st saw the finished month against the new month's goal
 * (1 Dec: November's 227,959 judged against December's 500,000). When the counted month isn't today's, it is shown as
 * closed and the goal is the new month's, from zero.
 */
export function monthView(g: { month: string; goal: { monthly_net: number }; net: number; projected: number | null; needed_per_day: number; days: unknown[]; days_in_month: number }, today: string): Pick<BrainFacts, 'month' | 'goal_net' | 'net_so_far' | 'projected' | 'needed_per_day' | 'closed_month' | 'days_counted' | 'days_in_month'> {
  const now = today.slice(0, 7);
  if (g.month === now) return { month: g.month, goal_net: g.goal.monthly_net, net_so_far: g.net, projected: g.projected, needed_per_day: g.needed_per_day, closed_month: null, days_counted: g.days.length, days_in_month: g.days_in_month };
  const [y, m] = now.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { month: now, goal_net: g.goal.monthly_net, net_so_far: 0, projected: null, needed_per_day: Math.round(g.goal.monthly_net / days), closed_month: { month: g.month, net: g.net }, days_counted: 0, days_in_month: days };
}

export interface BrainFacts {
  month: string; goal_net: number; net_so_far: number; projected: number | null; needed_per_day: number;
  /** the month the numbers were counted in is over (a run on the 1st counts yesterday's month): the goal is the new month's */
  closed_month?: { month: string; net: number } | null;
  mer_7d: number | null; gross_margin: number | null; days_counted: number; days_in_month: number;
  breakeven: number | null;
  families: { family: string; label: string; orders: number; pieces: number; spend: number; roas: number | null; net_before_ads: number }[];
  picture_lessons: string[]; caption_lessons: string[];
  tests: { running: number; slots: number; launched_7d: number; graduated_7d: number; stopped_7d: number };
  budget: { total_daily_cap: number; daily_now: number | null };
  settings_now: { scale_mer: number; test_budget: number; images_per_day: number };
  team_notes: string[];
  last_brain: string | null;
}

export interface BrainPlan {
  summary: string;
  forecast: { month_net: number | null; on_track: boolean | null; why: string };
  working: string[]; not_working: string[];
  focus: string[]; avoid: string[];
  settings: { scale_mer?: number; test_budget?: number; images_per_day?: number };
  for_people: string[];
  why_changes: string;
}

const clamp = (n: unknown, [lo, hi]: readonly [number, number]) => { const x = Number(n); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : undefined; };
const strs = (x: unknown, n: number, len = 300) => (Array.isArray(x) ? x.map((s) => String(s ?? '').trim().slice(0, len)).filter(Boolean).slice(0, n) : []);

/** Claude's JSON held to the bounds: unknown families dropped, numbers clamped, at most 3 focus / 3 avoid. */
export function parsePlan(text: string, known: Set<string>): BrainPlan {
  let x: any = {};
  try { x = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? '{}'); } catch { /* empty plan */ }
  const fam = (v: unknown) => strs(v, 20, 20).map((f) => f.toUpperCase()).filter((f) => known.has(f)).slice(0, BOUNDS.families);
  const focus = fam(x.focus);
  const s = x.settings ?? {};
  const settings: BrainPlan['settings'] = {};
  const mer = clamp(s.scale_mer, BOUNDS.scale_mer); if (mer !== undefined) settings.scale_mer = Math.round(mer * 100) / 100;
  const tb = clamp(s.test_budget, BOUNDS.test_budget); if (tb !== undefined) settings.test_budget = Math.round(tb / 10) * 10;
  const ip = clamp(s.images_per_day, BOUNDS.images_per_day); if (ip !== undefined) settings.images_per_day = Math.round(ip);
  return {
    summary: String(x.summary ?? '').trim().slice(0, 800),
    forecast: { month_net: Number.isFinite(Number(x.forecast?.month_net)) ? Math.round(Number(x.forecast.month_net)) : null, on_track: typeof x.forecast?.on_track === 'boolean' ? x.forecast.on_track : null, why: String(x.forecast?.why ?? '').slice(0, 400) },
    working: strs(x.working, 5), not_working: strs(x.not_working, 5),
    focus, avoid: fam(x.avoid).filter((f) => !focus.includes(f)),
    settings, for_people: strs(x.for_people, 5), why_changes: String(x.why_changes ?? '').slice(0, 600),
  };
}

const b = (n: number | null | undefined) => (n === null || n === undefined ? '–' : Math.round(n).toLocaleString('en-US'));

export function brainPrompt(f: BrainFacts): { system: string; user: string } {
  const system = `คุณคือ "สมองกลาง" ของร้านยีนส์ PK Jeans (ขายผ่านแชท Facebook, แอด Meta) ทำหน้าที่ผู้จัดการการตลาดที่ดูภาพรวมทุกสัปดาห์
ระบบกฎทำงานรายแคมเปญอยู่แล้ว (ปรับงบ ±20% หยุดตัวขาดทุน เลื่อนตัวที่ขายได้ ลงแอดทดสอบเอง) งานของคุณคือมองทั้งร้าน:
1) เดือนนี้จะถึงเป้ากำไรสุทธิไหม ด้วยตัวเลขจริงเท่านั้น
2) สินค้ากลุ่มไหนควรดัน (focus: แอดทดสอบใหม่ทำกลุ่มนี้ก่อน) กลุ่มไหนควรพัก (avoid: ไม่ทำแอดทดสอบใหม่) เลือกจากรายการกลุ่มที่ให้เท่านั้น ไม่เกินอย่างละ 3
3) ปรับค่าได้ในกรอบเท่านั้น: scale_mer ${BOUNDS.scale_mer.join('–')} (MER จริง 7 วันที่ต้องถึงก่อนระบบขยายเพดานงบ: ต่ำ = ขยายง่ายขึ้น เสี่ยงขึ้น), test_budget ${BOUNDS.test_budget.join('–')} บาท/วัน (งบเริ่มของแอดทดสอบ), images_per_day ${BOUNDS.images_per_day.join('–')} (ภาพที่ระบบทำเองต่อวัน) ไม่เปลี่ยนก็ได้ ถ้าเปลี่ยนต้องมีเหตุผลจากตัวเลข
4) งานที่ต้องให้คนทำ (ราคา โปร สินค้าใหม่ รูปสินค้า สต็อก) ใส่ for_people
ห้ามแต่งตัวเลข ถ้าข้อมูลไม่พอให้บอกว่าไม่พอ ตอบภาษาไทย กระชับ เป็น JSON เท่านั้น:
{"summary":"<3-4 ประโยค>","forecast":{"month_net":<ตัวเลขหรือ null>,"on_track":true/false/null,"why":"<สั้น>"},"working":["…"],"not_working":["…"],"focus":["FAMILY"],"avoid":["FAMILY"],"settings":{"scale_mer":<ตัวเลข>,"test_budget":<ตัวเลข>,"images_per_day":<ตัวเลข>},"why_changes":"<ทำไมตั้งค่าแบบนี้>","for_people":["…"]}`;
  const fam = f.families.map((x) => `- ${x.family} ${x.label}: ออเดอร์ ${x.orders} · ${x.pieces} ชิ้น · ค่าแอด ${b(x.spend)} · ROAS จริง ${x.roas === null ? '–' : x.roas.toFixed(2)} · กำไรก่อนแอด ${b(x.net_before_ads)}`).join('\n');
  const user = [
    ...(f.closed_month ? [`## เดือน ${f.closed_month.month} จบแล้ว: กำไรสุทธิ ${b(f.closed_month.net)} (เป้าตอนนั้นเป็นของเดือนนั้น ห้ามเทียบกับเป้าด้านล่าง)`] : []),
    `## เป้าเดือน ${f.month}: กำไรสุทธิ ${b(f.goal_net)} (ยังไม่หักค่าใช้จ่ายคงที่)`,
    f.closed_month ? `เดือนนี้เพิ่งเริ่ม ยังไม่มีวันที่นับ · ต้องได้วันละ ${b(f.needed_per_day)} · คาดการณ์จากจังหวะ 7 วันล่าสุด (MER, งบ) ว่าเดือนนี้จะถึงไหม` : `นับแล้ว ${f.days_counted}/${f.days_in_month} วัน · กำไรสุทธิถึงตอนนี้ ${b(f.net_so_far)} · ถ้าเดินแบบนี้ทั้งเดือน ${b(f.projected)} · ต้องได้วันละ ${b(f.needed_per_day)} ในวันที่เหลือ`,
    `MER จริง 7 วัน ${f.mer_7d?.toFixed(2) ?? '–'} · gross margin ${f.gross_margin === null ? '–' : `${Math.round(f.gross_margin * 100)}%`} · จุดคุ้มทุน ROAS ทั้งร้าน ${f.breakeven?.toFixed(2) ?? '–'}`,
    `## งบ: เพดานรวม/วัน ${b(f.budget.total_daily_cap)} · งบรวมตอนนี้ ${b(f.budget.daily_now)}`,
    `## ค่าที่ตั้งอยู่: scale_mer ${f.settings_now.scale_mer} · test_budget ${f.settings_now.test_budget} · images_per_day ${f.settings_now.images_per_day}`,
    `## แอดทดสอบ: รันอยู่ ${f.tests.running}/${f.tests.slots} ช่อง · 7 วัน: ลงใหม่ ${f.tests.launched_7d} · เลื่อนขึ้น ${f.tests.graduated_7d} · ถูกหยุด ${f.tests.stopped_7d}`,
    `## กลุ่มสินค้า (ออเดอร์จริง Page365 14 วัน, ค่าแอด 7 วัน)\n${fam || '(ไม่มีข้อมูล)'}`,
    f.picture_lessons.length ? `## แบบภาพที่ขายได้จริง\n${f.picture_lessons.join('\n')}` : '',
    f.caption_lessons.length ? `## แนวแคปชันที่ขายได้จริง\n${f.caption_lessons.join('\n')}` : '',
    f.team_notes.length ? `## ทีมบอกบอทใน Discord ล่าสุด\n${f.team_notes.map((t) => `- ${t}`).join('\n')}` : '',
    f.last_brain ? `## สรุปสัปดาห์ก่อนของคุณ (เทียบว่าที่ตัดสินใจไว้ได้ผลไหม)\n${f.last_brain}` : '',
  ].filter(Boolean).join('\n\n');
  return { system, user };
}

export function brainText(p: BrainPlan, applied: string[], mention = ''): string {
  const L = (xs: string[]) => xs.map((x) => `- ${x}`);
  return [
    `🧠 **สมองกลาง: สรุปประจำสัปดาห์** ${mention}`.trim(),
    p.summary,
    p.forecast.month_net !== null || p.forecast.why ? `🎯 **เป้าเดือนนี้:** ${p.forecast.on_track === true ? '✅ น่าจะถึง' : p.forecast.on_track === false ? '⚠️ น่าจะไม่ถึง' : '❔'}${p.forecast.month_net !== null ? ` (คาด ~${b(p.forecast.month_net)})` : ''} — ${p.forecast.why}` : '',
    p.working.length ? '👍 **ได้ผล**' : '', ...L(p.working),
    p.not_working.length ? '👎 **ไม่ได้ผล**' : '', ...L(p.not_working),
    applied.length ? '🔧 **ปรับเองแล้ว**' : '🔧 สัปดาห์นี้ไม่ปรับอะไร', ...L(applied),
    p.why_changes ? `เหตุผล: ${p.why_changes}` : '',
    p.for_people.length ? '🙋 **ต้องให้คนทำ**' : '', ...L(p.for_people),
    'ดูย้อนหลังที่ https://pkjeans-ads.ads-web.workers.dev/brain',
  ].filter(Boolean).join('\n').slice(0, 1990);
}

/** Product code → family the way post ideas and the brain name it ("Ni9-1" → "NI9", "501/2" → "501"). */
export function familyOfCode(code: string): string | null {
  const m = /^\s*([A-Za-z]*\d+[A-Za-z]*)/.exec(code);
  return m ? m[1].toUpperCase() : null;
}

/** The task list's products with the brain's choice applied: rested families out, pushed ones first. */
export function applyFocus<T extends { code: string }>(products: T[], focus: string[], avoid: string[]): T[] {
  const f = new Set(focus.map((x) => x.toUpperCase())), a = new Set(avoid.map((x) => x.toUpperCase()));
  const fam = (p: T) => familyOfCode(p.code) ?? '';
  return products.filter((p) => !a.has(fam(p))).map((p, i) => ({ p, i, top: f.has(fam(p)) ? 0 : 1 })).sort((x, y) => x.top - y.top || x.i - y.i).map((x) => x.p);
}

export async function loadBrainChoice(db: D1Database): Promise<{ focus: string[]; avoid: string[] }> {
  const r = await db.prepare(`SELECT value FROM settings WHERE key = 'brain'`).first<{ value: string }>().catch(() => null);
  try { const v = JSON.parse(r?.value ?? '{}'); return { focus: Array.isArray(v.focus) ? v.focus : [], avoid: Array.isArray(v.avoid) ? v.avoid : [] }; } catch { return { focus: [], avoid: [] }; }
}
