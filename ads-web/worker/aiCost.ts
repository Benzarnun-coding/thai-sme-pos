// Yesterday's AI bill by job, for #report after the 07:30 back-office report (Benz 2026-12-14, after the room's
// picture loop spent ~70 USD unnoticed in a week). Read from what each job already logs — nothing here calls a model:
// audit `studio.ai` (ห้องฝึก, per job), `address.read`, `chat.insights`, `botkb.round`, table `note_shadow`, and
// OpenAI's picture cost from `studio.image.ai.made`. It is our own count, not the Console's invoice.

import { ADDRESS_PRICES } from './addressReader.ts';

export interface CostLine { key: string; label: string; calls: number; usd: number }
export interface AiCostDay { date: string; lines: CostLine[]; claude_usd: number; openai_usd: number; pictures: number }
export interface AiCostFacts { day: AiCostDay; week: { date: string; claude_usd: number }[] }

const STUDIO_LABEL: Record<string, string> = {
  judge: 'กรรมการเทียบภาพ', screen: 'คัดภาพก่อนลงแอด', check: 'ตรวจสินค้าในภาพ', pair: 'ตรวจแคปชันกับภาพ', caption: 'เขียนแคปชัน',
  prompt: 'เขียน prompt ภาพ', tag: 'ติดป้ายภาพ', playbook: 'คู่มือแคปชัน', refine: 'เรียนจากที่ตีตก', inbox: 'อ่านข้อความทีม', other: 'อื่น ๆ',
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/** USD of a logged call that kept only tokens (chat summary, answer bank: Haiku unless the row names a model). */
export function tokenUsd(model: string | null, input: number, output: number): number {
  const p = ADDRESS_PRICES[model ?? ''] ?? ADDRESS_PRICES['claude-haiku-5-5'];
  return (input * p[0] + output * p[1]) / 1e6;
}

/** A Bangkok day (or the `days` ending on it) as the UTC ISO range the tables store. */
export function bkkRange(date: string, days = 1): [string, string] {
  const start = Date.parse(`${date}T00:00:00+07:00`);
  return [new Date(start - (days - 1) * 86_400_000).toISOString(), new Date(start + 86_400_000).toISOString()];
}

const DAY = `substr(datetime(at, '+7 hours'), 1, 10)`;

export async function aiCostFacts(db: D1Database, date: string): Promise<AiCostFacts> {
  const [from, to] = bkkRange(date, 7);
  const [logged, tokens, shadow] = await Promise.all([
    db.prepare(`SELECT ${DAY} day, action, CASE WHEN action = 'studio.ai' THEN target ELSE '' END job, count(*) calls,
        sum(coalesce(detail ->> '$.usd', detail ->> '$.cost', 0)) usd
      FROM audit WHERE action IN ('studio.ai', 'address.read', 'studio.image.ai.made') AND at >= ?1 AND at < ?2 GROUP BY 1, 2, 3`)
      .bind(from, to).all<{ day: string; action: string; job: string; calls: number; usd: number }>(),
    db.prepare(`SELECT ${DAY} day, action, detail ->> '$.model' model, count(*) calls, sum(detail ->> '$.input_tokens') tin, sum(detail ->> '$.output_tokens') tout
      FROM audit WHERE action IN ('chat.insights', 'botkb.round') AND at >= ?1 AND at < ?2 GROUP BY 1, 2, 3`)
      .bind(from, to).all<{ day: string; action: string; model: string | null; calls: number; tin: number; tout: number }>(),
    db.prepare(`SELECT substr(datetime(done_at, '+7 hours'), 1, 10) day, count(*) calls, sum(coalesce(usd, 0)) usd FROM note_shadow WHERE done_at >= ?1 AND done_at < ?2 GROUP BY 1`)
      .bind(from, to).all<{ day: string; calls: number; usd: number }>(),
  ]);
  const days = new Map<string, AiCostDay>();
  const at = (d: string): AiCostDay => {
    let day = days.get(d);
    if (!day) { day = { date: d, lines: [], claude_usd: 0, openai_usd: 0, pictures: 0 }; days.set(d, day); }
    return day;
  };
  const add = (d: string, key: string, label: string, calls: number, usd: number) => {
    const day = at(d);
    let line = day.lines.find((l) => l.key === key);
    if (!line) { line = { key, label, calls: 0, usd: 0 }; day.lines.push(line); }
    line.calls += calls; line.usd += usd; day.claude_usd += usd;
  };
  for (const r of logged.results) {
    if (r.action === 'studio.image.ai.made') { at(r.day).openai_usd += r.usd ?? 0; at(r.day).pictures += r.calls; }
    else if (r.action === 'address.read') add(r.day, 'address', 'อ่านที่อยู่ใส่บิล', r.calls, r.usd ?? 0);
    else add(r.day, `studio.${r.job}`, `ห้องฝึก · ${STUDIO_LABEL[r.job] ?? r.job}`, r.calls, r.usd ?? 0);
  }
  for (const r of tokens.results) add(r.day, r.action, r.action === 'chat.insights' ? 'สรุปแชท' : 'คลังคำตอบบอท', r.calls, tokenUsd(r.model, r.tin ?? 0, r.tout ?? 0));
  for (const r of shadow.results) add(r.day, 'shadow', 'AI ลองเขียนสรุปออเดอร์', r.calls, r.usd ?? 0);
  const week: AiCostFacts['week'] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.parse(`${date}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10);
    week.push({ date: d, claude_usd: r2(days.get(d)?.claude_usd ?? 0) });
  }
  const day = at(date);
  return { day: { ...day, lines: day.lines.map((l) => ({ ...l, usd: r2(l.usd) })).sort((a, b) => b.usd - a.usd), claude_usd: r2(day.claude_usd), openai_usd: r2(day.openai_usd) }, week };
}

const thDay = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

export function aiCostText(f: AiCostFacts): string {
  const d = f.day;
  const out = [`🤖 **ค่า AI เมื่อวาน (${thDay(d.date)})** · Claude **$${d.claude_usd.toFixed(2)}**${d.pictures ? ` · ทำภาพ ${d.pictures} ใบ (OpenAI) $${d.openai_usd.toFixed(2)}` : ''}`];
  for (const l of d.lines) out.push(`• ${l.label}: ${l.calls.toLocaleString('en-US')} ครั้ง $${l.usd.toFixed(2)}`);
  if (!d.lines.length) out.push('• ไม่มีการเรียก AI');
  out.push(`7 วัน: ${f.week.map((w) => `${thDay(w.date)} $${w.claude_usd.toFixed(2)}`).join(' · ')} = **$${r2(f.week.reduce((s, w) => s + w.claude_usd, 0)).toFixed(2)}**`);
  out.push('-# นับจาก log ของระบบ (ห้องฝึกเริ่มนับ 14/12) ไม่ใช่ยอดบิลใน Console');
  return out.join('\n');
}
