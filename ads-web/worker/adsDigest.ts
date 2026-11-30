// Daily ads digest for Max (Benz 2026-11-30: "ให้แมคได้สรุปว่าวันนี้ทีมเรามี Ads อะไรบ้าง เปิดโพสต์ไหนไปบ้าง").
// With autopilot on, test ads are launched, copied, staged and stopped without anyone pressing, so once a day after
// the 20:00 rule run the bot posts in the ads channel (tagging the deciders) what changed today: new test ads and
// their posts, copies, pauses, stage moves, budget changes, the cap, site-made pictures and bills sent.
// Everything comes from what the system already records: today's live rule runs and the audit table.

export interface DigestData {
  date: string;
  launched: { set_id: string; code: string; caption: string; text: string }[];
  copies: { name: string; budget: number | null }[];
  paused: string[];
  moves: { name: string; from: string | null; to: string }[];
  budgets: { name: string; before: number; after: number }[];
  totals: { before: number; after: number } | null;
  cap: { from: number; to: number } | null;
  done14: string[];
  images: { ai: number; people: number; cost: number };
  bills: { sent: number; failed: number };
}

const STAGE: Record<string, string> = { experiment: 'ทดลอง', testing: 'ทดสอบ', winning: 'ทำเงิน', retest: 'ทดสอบใหม่' };
const st = (s: string | null) => (s ? STAGE[s] ?? s : 'ไม่มีกลุ่ม');
const b = (n: number) => Math.round(n).toLocaleString('en-US');

/** Midnight Bangkok of `now`'s Bangkok day, as an ISO string, and that date. */
export function bkkDay(now: Date): { start: string; date: string } {
  const bkk = new Date(now.getTime() + 7 * 3_600_000);
  const date = bkk.toISOString().slice(0, 10);
  return { start: new Date(Date.parse(`${date}T00:00:00Z`) - 7 * 3_600_000).toISOString(), date };
}

export async function gatherDigest(db: D1Database, now = new Date()): Promise<DigestData> {
  const { start, date } = bkkDay(now);
  const audit = async (actions: string[]) => (await db.prepare(
    `SELECT at, actor, action, target, detail FROM audit WHERE at >= ? AND action IN (SELECT value FROM json_each(?)) ORDER BY at`,
  ).bind(start, JSON.stringify(actions)).all<{ at: string; actor: string; action: string; target: string; detail: string | null }>()).results;
  const js = (s: string | null) => { try { return JSON.parse(s ?? '{}') ?? {}; } catch { return {}; } };

  const [launchRows, copyRows, stageRows, capRows, doneRows, billRows, runs, imgs] = await Promise.all([
    audit(['grokad.launched']), audit(['campaign.copy']), audit(['campaign.stage']), audit(['settings.update']), audit(['grokad.done']),
    audit(['bill.sent', 'bill.send_failed']),
    db.prepare('SELECT report FROM runs WHERE dry_run = 0 AND run_at >= ? ORDER BY run_at').bind(start).all<{ report: string }>().then((r) => r.results).catch(() => []),
    db.prepare(`SELECT created_by, count(*) AS n FROM creative_candidates WHERE kind = 'image' AND created_at >= ? AND hook != 'real' GROUP BY created_by = 'ai'`).bind(start).all<{ created_by: string; n: number }>().then((r) => r.results).catch(() => []),
  ]);

  const launched: DigestData['launched'] = [];
  for (const r of launchRows) {
    const s = await db.prepare('SELECT code, caption_text FROM creative_sets WHERE id = ?').bind(Number(r.target)).first<{ code: string; caption_text: string | null }>().catch(() => null);
    launched.push({ set_id: r.target, code: s?.code ?? '', caption: String(s?.caption_text ?? '').split('\n').find((l) => l.trim())?.trim().slice(0, 90) ?? '', text: String(js(r.detail).text ?? '') });
  }
  const copies: DigestData['copies'] = [];
  for (const r of copyRows) {
    const p = await db.prepare(`SELECT entity_name FROM proposals WHERE kind = 'dup' AND entity_id = ? ORDER BY created_at DESC LIMIT 1`).bind(r.target).first<{ entity_name: string }>().catch(() => null);
    copies.push({ name: p?.entity_name ?? r.target, budget: Number(js(r.detail).budget) || null });
  }
  const moves = stageRows.map((r) => { const d = js(r.detail); return { name: String(d.name ?? r.target), from: d.from ?? null, to: String(d.to ?? '') }; });

  // Rule runs: pauses, and each campaign's budget from its first "before" to its last "after" today.
  const paused = new Set<string>();
  const budgets = new Map<string, { name: string; before: number; after: number }>();
  let firstBefore: number | null = null, lastAfter = 0;
  for (const run of runs) {
    let rep: any = {};
    try { rep = JSON.parse(run.report); } catch { continue; }
    if (rep.totals) {
      if (firstBefore === null) firstBefore = Number(rep.totals.daily_budget_before) || 0;
      lastAfter = Number(rep.totals.daily_budget_after) || 0;
    }
    for (const d of rep.decisions ?? []) {
      if (!d.applied || d.skipped_reason) continue;
      const name = d.entity?.name ?? d.entity?.id ?? '?';
      if (d.action?.type === 'pause') paused.add(name);
      const bf = d.before?.daily_budget, af = d.after?.daily_budget;
      if (typeof bf === 'number' && typeof af === 'number' && bf !== af) {
        const cur = budgets.get(d.entity.id);
        budgets.set(d.entity.id, { name, before: cur?.before ?? bf, after: af });
      }
    }
  }
  const capRow = capRows.filter((r) => r.actor === 'autopilot' || r.actor.startsWith('discord:')).map((r) => js(r.detail))
    .find((d) => d.before?.guardrails?.max_total_daily_budget !== d.after?.guardrails?.max_total_daily_budget);
  const ai = imgs.find((r) => r.created_by === 'ai')?.n ?? 0;
  const people = imgs.filter((r) => r.created_by !== 'ai').reduce((t, r) => t + r.n, 0);
  const costRows = await db.prepare(`SELECT detail FROM audit WHERE at >= ? AND action = 'studio.image.ai.made'`).bind(start).all<{ detail: string }>().then((r) => r.results).catch(() => []);
  return {
    date, launched, copies, paused: [...paused], moves,
    budgets: [...budgets.values()].filter((x) => x.before !== x.after),
    totals: firstBefore === null ? null : { before: firstBefore, after: lastAfter }, cap: capRow ? { from: capRow.before.guardrails.max_total_daily_budget, to: capRow.after.guardrails.max_total_daily_budget } : null,
    done14: doneRows.map((r) => String(js(r.detail).text ?? r.target).slice(0, 120)),
    images: { ai, people, cost: costRows.reduce((t, r) => t + (Number(js(r.detail).cost) || 0), 0) },
    bills: { sent: billRows.filter((r) => r.action === 'bill.sent').length, failed: billRows.filter((r) => r.action === 'bill.send_failed').length },
  };
}

/** The Discord text (≤ 2,000 characters; long lists are cut with "และอีก N"). Empty sections are left out. */
export function digestText(d: DigestData, mention = ''): string {
  const list = <T,>(xs: T[], f: (x: T) => string, max = 8) => [...xs.slice(0, max).map((x) => `- ${f(x)}`), ...(xs.length > max ? [`- …และอีก ${xs.length - max}`] : [])];
  const up = d.budgets.filter((x) => x.after > x.before), down = d.budgets.filter((x) => x.after < x.before);
  const lines = [
    `📋 **สรุปแอดวันนี้ ${d.date.slice(8, 10)}/${d.date.slice(5, 7)}** ${mention}`.trim(),
    ...(d.launched.length ? [`🆕 **แอดทดสอบที่เปิดวันนี้ ${d.launched.length} ตัว** (Grok)`, ...list(d.launched, (x) => `${x.code} ชุด#${x.set_id}${x.caption ? ` — "${x.caption}"` : ''}`)] : ['🆕 วันนี้ยังไม่มีแอดทดสอบใหม่']),
    ...(d.copies.length ? [`🧬 **คัดลอกแคมที่ชนะ ${d.copies.length}**`, ...list(d.copies, (x) => `${x.name}${x.budget ? ` (งบเริ่ม ${b(x.budget)})` : ''}`)] : []),
    ...(d.paused.length ? [`⏸ **หยุด ${d.paused.length} แคม/ชุดโฆษณา** (ขาดทุนตามกฎ)`, ...list(d.paused, (x) => x)] : []),
    ...(d.moves.length ? [`↪ **ย้ายกลุ่ม ${d.moves.length}**`, ...list(d.moves, (x) => `${x.name}: ${st(x.from)} → ${st(x.to)}`)] : []),
    ...(d.budgets.length ? [`💰 **ปรับงบ** เพิ่ม ${up.length} · ลด ${down.length}${d.totals ? ` · งบรวม/วัน ${b(d.totals.before)} → ${b(d.totals.after)}` : ''}`, ...list([...up, ...down], (x) => `${x.name}: ${b(x.before)} → ${b(x.after)}`, 6)] : []),
    ...(d.cap ? [`📈 **ขยายเพดานงบรวม** ${b(d.cap.from)} → ${b(d.cap.to)}`] : []),
    ...(d.done14.length ? [`🏁 **แอดทดสอบครบ 14 วัน ${d.done14.length}**`, ...list(d.done14, (x) => x, 4)] : []),
    `🖼 ภาพใหม่ในห้องฝึก: ระบบทำ ${d.images.ai}${d.images.cost ? ` (~$${d.images.cost.toFixed(2)})` : ''} · คนอัป ${d.images.people}`,
    `🧾 ส่งบิลให้ลูกค้าเอง ${d.bills.sent} ใบ${d.bills.failed ? ` · ส่งไม่สำเร็จ ${d.bills.failed}` : ''}`,
    'ดูภาพและแคปชันเต็มที่ https://pkjeans-ads.ads-web.workers.dev/studio/sets',
  ];
  let out = lines.join('\n');
  if (out.length > 1990) out = `${out.slice(0, 1970)}\n…(ตัดเพราะยาวเกิน)`;
  return out;
}
