// Closing the "(Grok)" loop (Benz 2026-11-10, docs/creative.md "Full loop"). Pure parts, tested in grokLoop.test.ts:
//   reviewAd   a running test ad → graduate (hand it to the testing-stage rules), stop early, or wait
//   brief      the month's goal gap → how many test posts and new images are needed now (the card Grok reads)
//   chatVoice  what customers asked / why they didn't buy, from the daily chat reads → the caption writer's prompt

export type ReviewMode = 'off' | 'dry' | 'on';
export const GRADUATE = { spend: 500, orders: 3, x_be: 1.5 };
export const STOP = { days: 5, spend: 300 };

export interface AdNumbers { days: number; spend: number; meta_purchases: number; real_orders: number; real_value: number }
export interface Verdict { action: 'graduate' | 'stop' | 'wait'; why: string }

/**
 * Real orders (Page365, credited to the campaign) over Meta's spend, which also counts days not uploaded yet, so the
 * ROAS here is never higher than the true one. Stop needs both Meta's tags and Page365 to say nothing sold.
 */
export function reviewAd(a: AdNumbers, breakeven: number | null): Verdict {
  const roas = a.spend > 0 ? a.real_value / a.spend : 0;
  const nums = `ค่าแอด ${Math.round(a.spend)} · ออเดอร์จริง ${a.real_orders} · ROAS จริง ${roas.toFixed(2)}`;
  if (a.spend >= GRADUATE.spend && a.real_orders >= GRADUATE.orders) {
    if (breakeven === null) return { action: 'wait', why: `${nums} — ยังไม่มีจุดคุ้มทุนของร้าน (ต้องมีไฟล์ Page365 ≥ 7 วัน)` };
    if (roas >= GRADUATE.x_be * breakeven) return { action: 'graduate', why: `${nums} ≥ ${GRADUATE.x_be}× คุ้มทุน (${(GRADUATE.x_be * breakeven).toFixed(2)}) → ย้ายเข้ากลุ่มทดสอบ ให้กฎงบดูแลต่อ` };
  }
  if (a.days >= STOP.days && a.spend >= STOP.spend && a.meta_purchases === 0 && a.real_orders === 0) return { action: 'stop', why: `${a.days} วัน ค่าแอด ${Math.round(a.spend)} ยังไม่มีออเดอร์เลย (ทั้ง Meta และ Page365) → หยุดก่อนกำหนด เปิดช่องให้ชุดใหม่` };
  return { action: 'wait', why: `${nums} — รอ (ผ่าน: ค่าแอด ≥ ${GRADUATE.spend}, ≥ ${GRADUATE.orders} ออเดอร์, ROAS ≥ ${GRADUATE.x_be}× คุ้มทุน · หยุดก่อน: ${STOP.days} วัน ≥ ${STOP.spend} บาท ไม่มีออเดอร์)` };
}

/** A graduated post is taken to absorb about this much a day (the copy ramp's ceiling, DUP_RAMP_TO). */
export const WINNER_ABSORBS = 1000;
/** Share of tests that graduate, assumed until MIN_FINISHED tests have ended. */
export const ASSUMED_HIT_RATE = 1 / 3, MIN_FINISHED = 5;
/** New images the site makes every day even when the goal is on pace, so the tests never run dry while today's
 * winners wear out (2 Dec the goal was met, the brief asked for 0 and 6/100 ran). Benz 2026-12-03: first 4, then
 * "ทำวันละ 5-10 โพสต์ทุกวัน … อันไหนไม่เวิร์คมันก็ปิด ads เอง" → at least 5; the ceiling is the daily image cap
 * (settings `studio_image_ai.max_per_day`). */
export const MIN_IMAGES_PER_DAY = 5;

export interface BriefInput {
  needed_per_day: number | null; avg_net: number | null; mer: number | null; gross_margin: number | null;
  running: number; max_active: number; waiting_images: number; proposed: number; finished: number; graduated: number;
  /** AI images the site already made today (Bangkok); counts toward MIN_IMAGES_PER_DAY. */
  made_today?: number;
}
export interface Brief {
  gap_per_day: number; extra_ads_per_day: number | null; winners_needed: number; tests_needed: number;
  hit_rate: number; hit_rate_assumed: boolean; free_slots: number; images_now: number; lines: string[];
}

/** Goal gap → extra ad spend at today's real efficiency → winners to carry it → tests at the hit rate → images now. */
export function brief(i: BriefInput): Brief {
  const gap = Math.max(0, Math.round((i.needed_per_day ?? 0) - (i.avg_net ?? 0)));
  const perBaht = i.mer !== null && i.gross_margin !== null ? i.mer * i.gross_margin - 1 : null; // net per ad baht
  const extra = gap > 0 && perBaht !== null && perBaht > 0 ? Math.round(gap / perBaht) : null;
  const winners = extra === null ? 0 : Math.ceil(extra / WINNER_ABSORBS);
  const assumed = i.finished < MIN_FINISHED;
  const rate = assumed ? ASSUMED_HIT_RATE : Math.max(0.1, i.graduated / i.finished);
  const tests = Math.ceil(winners / rate);
  const free = Math.max(0, i.max_active - i.running);
  const forGoal = Math.max(0, Math.min(tests, free) - i.waiting_images - i.proposed);
  const floor = Math.min(Math.max(0, free - i.waiting_images - i.proposed), Math.max(0, MIN_IMAGES_PER_DAY - (i.made_today ?? 0)));
  const images = Math.max(forGoal, floor);
  const n = (x: number) => x.toLocaleString('th-TH');
  const lines: string[] = [];
  if (i.needed_per_day === null || i.avg_net === null) lines.push('ยังคำนวณเป้าไม่ได้ (ยังไม่มีไฟล์ Page365 ของเดือนนี้)');
  else if (!gap) lines.push(`กำไรเฉลี่ย ${n(Math.round(i.avg_net))}/วัน ถึงอัตราที่เป้าต้องการแล้ว (${n(Math.round(i.needed_per_day))}/วัน) — ทำโพสต์ใหม่เพื่อรักษาระดับ`);
  else {
    lines.push(`เป้าต้องได้ ${n(Math.round(i.needed_per_day))}/วัน ตอนนี้เฉลี่ย ${n(Math.round(i.avg_net))}/วัน → ขาด ${n(gap)}/วัน`);
    if (extra === null) lines.push('แอดตอนนี้ยังไม่เหลือกำไรต่อบาท (MER × กำไรขั้นต้น ≤ 1) — เพิ่มงบไม่ช่วย ต้องได้โพสต์ที่ขายดีกว่าเดิม');
    else lines.push(`ที่ประสิทธิภาพจริงตอนนี้ (MER ${i.mer!.toFixed(2)} × กำไรขั้นต้น ${Math.round(i.gross_margin! * 100)}%) ต้องใช้ค่าแอดเพิ่ม ~${n(extra)}/วัน = โพสต์ที่ผ่าน ~${winners} ตัว (ตัวละ ~${n(WINNER_ABSORBS)}/วัน) = ต้องทดสอบ ~${tests} โพสต์ (${assumed ? `สมมติผ่าน 1 ใน 3 จนกว่าจะมีผลครบ ${MIN_FINISHED} ตัว` : `ผ่านจริง ${i.graduated}/${i.finished}`})`);
  }
  lines.push(`แอดทดสอบในกลุ่มทดลอง ${i.running}/${i.max_active} · ว่าง ${free} ช่อง · ภาพใหม่รอจับคู่ ${i.waiting_images} · รอแม็กซ์กด ${i.proposed}`);
  const made = i.made_today ?? 0;
  lines.push(images > 0
    ? `👉 วันนี้ทำภาพใหม่ ${images} ภาพ (1 ภาพใหม่ = 1 โพสต์ทดสอบ)${images > forGoal ? ` · ขั้นต่ำวันละ ${MIN_IMAGES_PER_DAY} ทำแล้ว ${made}` : ''}`
    : free === 0 ? '👉 ช่องเต็ม — รอผล ไม่ต้องทำภาพเพิ่มวันนี้'
    : i.waiting_images + i.proposed > 0 ? `👉 วันนี้ทำครบขั้นต่ำ ${MIN_IMAGES_PER_DAY} ภาพแล้ว · มีภาพ/ข้อเสนอรออยู่ ${i.waiting_images + i.proposed} — ตามให้แม็กซ์กดใน Discord`
    : `👉 วันนี้ทำครบขั้นต่ำ ${MIN_IMAGES_PER_DAY} ภาพแล้ว (ทำแล้ว ${made})`);
  return { gap_per_day: gap, extra_ads_per_day: extra, winners_needed: winners, tests_needed: tests, hit_rate: rate, hit_rate_assumed: assumed, free_slots: free, images_now: images, lines };
}

/**
 * From the daily chat reads (chatInsights.ts headings): what customers asked and why they didn't buy, newest first,
 * with the "ลูกค้า N (…)" citations removed. No customer names are in the reads (the read's own rule).
 */
export function chatVoice(reads: string[], maxChars = 1500): string {
  const out: string[] = [];
  for (const text of reads) {
    for (const head of ['ลูกค้าถามบ่อย', 'ทำไมไม่ซื้อ']) {
      const m = new RegExp(`\\*\\*[^*\\n]*${head}[^*\\n]*\\*\\*([\\s\\S]*?)(?=\\n\\*\\*|$)`).exec(text);
      if (!m) continue;
      for (const line of m[1].split('\n').map((l) => l.replace(/\(?ลูกค้า \d+[^)]*\)/g, '').replace(/\s+/g, ' ').trim()).filter((l) => l.length > 8)) out.push(`[${head}] ${line.replace(/^[-•\d.\s]+/, '')}`);
    }
  }
  const seen = new Set<string>(), kept: string[] = [];
  let used = 0;
  for (const l of out) { if (seen.has(l) || used + l.length > maxChars) continue; seen.add(l); kept.push(`- ${l}`); used += l.length; }
  return kept.join('\n');
}

// ---- proposals nobody answered (Benz 2026-12-10: Max approves each post; no answer in 12 h → tag him) ----

export const REMIND_AFTER_H = 12;
/**
 * The sets to remind about now: waiting ≥ 12 h, at most one reminder per 12 h, only 08:00–21:00 Bangkok (a post from
 * the evening is reminded in the morning, not at night).
 */
export function waitingToRemind(sets: { set_id: number; code: string; announced_at: string | null }[], lastRemind: string | null, now: Date): { set_id: number; code: string; hours: number }[] {
  const h = (now.getUTCHours() + 7) % 24;
  if (h < 8 || h >= 21) return [];
  if (lastRemind && now.getTime() - Date.parse(lastRemind) < REMIND_AFTER_H * 3_600_000) return [];
  return sets.filter((s) => s.announced_at && now.getTime() - Date.parse(s.announced_at) >= REMIND_AFTER_H * 3_600_000)
    .map((s) => ({ set_id: s.set_id, code: s.code, hours: Math.floor((now.getTime() - Date.parse(s.announced_at!)) / 3_600_000) }));
}

export function remindText(waiting: { set_id: number; code: string; hours: number }[], mention: string): string {
  const list = waiting.slice(0, 15).map((w) => `${w.code} ชุด#${w.set_id} (${w.hours} ชม.)`).join(' · ');
  return `⏰ ${mention} มี ${waiting.length} ชุดโพสต์รอคำตอบเกิน ${REMIND_AFTER_H} ชม. แล้วค่ะ: ${list}${waiting.length > 15 ? ' …' : ''}\nเลื่อนขึ้นไปกด ✅ อนุมัติ ลงเลย หรือ ❌ ไม่ลง (พิมพ์สิ่งที่ต้องแก้ได้) — ชุดที่ยังไม่กดจะไม่ถูกลงค่ะ`.slice(0, 1900);
}
