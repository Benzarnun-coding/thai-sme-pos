// Watchdog (Benz 2026-11-30: "ผมกับแมคไม่ต้องมายุ่ง"): with autopilot on, nobody reads the Discord notes any more,
// so once a day (10:00 Bangkok, REMIND_CRON) the system checks that every part still works and tags Benz and Max
// (DISCORD_APPROVER_IDS) ONLY when something is wrong. A normal day posts nothing.
// Checks: Page365 login (fills + sends), chats arriving (Meta webhook), yesterday's Page365 orders in, the 08:00/20:00
// rule runs ran without errors, pictures made by the site (when the OpenAI key is set), and yesterday's failures:
// picture / launch / copy / bill-send / Discord / AI errors from the audit table.

export interface WatchFacts {
  now: string;
  p365_login: { ok: boolean; error: string | null } | null;
  last_chat_at: string | null;
  yesterday_orders_in: boolean;
  last_run: { run_at: string; errors: number; first_error: string | null } | null;
  openai_key: boolean;
  ai_images_yesterday: number;
  /** why the site made no picture, from the last 24 h of the audit (empty task list), if it says */
  ai_images_why?: string | null;
  /** audit actions of the last 24 h that mean something failed: action → count + last detail */
  failures: Record<string, { n: number; last: string }>;
  kill_switch: boolean;
}

const LABEL: Record<string, string> = {
  'studio.image.ai.error': 'ทำภาพเองไม่สำเร็จ',
  'grokad.failed': 'ลงแอดทดสอบ (Grok) ไม่สำเร็จ',
  'grokad.auto.error': 'ออโต้ลงแอดพัง',
  'grokad.review.error': 'ตรวจแอดทดสอบที่รันอยู่พัง',
  'studio.autosets.error': 'จับคู่ภาพกับแคปชันพัง',
  'bill.send_failed': 'ส่งบิลให้ลูกค้าไม่สำเร็จ',
  'bill.ready_failed': 'ย้ายบิลไปเตรียมส่งไม่สำเร็จ (บิลส่งแล้ว ค้างที่ยังไม่จ่าย)',
  'campaign.copy.failed': 'คัดลอกแคมไม่สำเร็จ',
  'p365.fetch.refused': 'ดึงออเดอร์ Page365 ได้น้อยผิดปกติ (ระบบไม่บันทึก และลองใหม่เอง)',
};
export const FAILURE_ACTIONS = Object.keys(LABEL);

const hoursSince = (iso: string | null, now: string) => (iso ? (Date.parse(now) - Date.parse(iso)) / 3_600_000 : Infinity);

/** What is wrong, one Thai line each, with what to do. Empty = all fine. */
export function findIssues(f: WatchFacts): string[] {
  const out: string[] = [];
  if (f.kill_switch) out.push('⛔ kill switch เปิดอยู่ — ระบบไม่แตะ Meta เลย (ปิดที่หน้าตั้งค่าถ้าไม่ได้ตั้งใจ)');
  if (f.p365_login && !f.p365_login.ok) out.push(`🔑 ล็อกอิน Page365 ใช้ไม่ได้ — ใส่บิลและส่งบิลหยุดอยู่ ต้องล็อกอินใหม่ (P365_COOKIE)${f.p365_login.error ? ` · ${f.p365_login.error.slice(0, 120)}` : ''}`);
  if (hoursSince(f.last_chat_at, f.now) > 6) out.push(`💬 ไม่มีแชทเข้าระบบเลย ${f.last_chat_at ? `ตั้งแต่ ${bkk(f.last_chat_at)}` : ''} — webhook ของ Meta อาจหลุด (หน้าตั้งค่า › เชื่อมต่อใหม่)`);
  if (!f.yesterday_orders_in) out.push('📂 ยังไม่มีออเดอร์ Page365 ของเมื่อวานในระบบ — กฎแอดจะใช้ยอดของ Meta แทนยอดจริง');
  if (!f.last_run) out.push('📊 ไม่เจอรอบกฎแอดเลย — ตารางเวลา 08:00/20:00 อาจไม่ทำงาน');
  else if (hoursSince(f.last_run.run_at, f.now) > 15) out.push(`📊 กฎแอดไม่ได้รันมา ${Math.round(hoursSince(f.last_run.run_at, f.now))} ชม. (รอบล่าสุด ${bkk(f.last_run.run_at)})`);
  else if (f.last_run.errors) out.push(`📊 รอบกฎแอดล่าสุด (${bkk(f.last_run.run_at)}) มี error ${f.last_run.errors} ข้อ: ${(f.last_run.first_error ?? '').slice(0, 160)}`);
  if (f.openai_key && f.ai_images_yesterday === 0 && !f.failures['studio.image.ai.error']) out.push(`🖼 24 ชม. ที่ผ่านมาระบบไม่ได้ทำภาพเองเลย (ขั้นต่ำวันละ 5) — ${f.ai_images_why ?? 'ไม่รู้สาเหตุ: ดูหน้าตั้งค่า › ภาพ AI (กุญแจ OpenAI, เงินในบัญชี, ปุ่มทำภาพเองเปิดอยู่ไหม)'}`);
  for (const [action, x] of Object.entries(f.failures)) {
    const quota = /quota|billing|insufficient|credit/i.test(x.last);
    out.push(`⚠️ ${LABEL[action] ?? action} ${x.n} ครั้งใน 24 ชม.${quota ? ' — น่าจะเงินในบัญชี AI หมด เติมเงินที่ platform.openai.com' : ''}: ${x.last.slice(0, 160)}`);
  }
  return out;
}

const bkk = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(5, 16).replace('T', ' ').replace(/^(\d\d)-(\d\d)/, '$2/$1');

export function watchMessage(issues: string[], mention: string): string {
  return [`🚨 **ยามเฝ้าระบบ: มี ${issues.length} เรื่องต้องดู** ${mention}`, ...issues.map((i) => `- ${i}`), 'วันที่ทุกอย่างปกติ ยามจะไม่โพสต์อะไรค่ะ'].join('\n').slice(0, 1990);
}

/** The facts from D1 (+ the Page365 login check, passed in so tests need no network). */
export async function gatherFacts(db: D1Database, opts: { p365Login: () => Promise<{ ok: boolean; error: string | null } | null>; openaiKey: boolean; yesterday: string; now?: Date }): Promise<WatchFacts> {
  const now = opts.now ?? new Date();
  const since = new Date(now.getTime() - 86_400_000).toISOString();
  const [chat, up, run, imgs, fails, ks, login, none] = await Promise.all([
    db.prepare('SELECT max(at) AS at FROM chat_messages').first<{ at: string | null }>().catch(() => null),
    db.prepare('SELECT count(*) AS n FROM p365_uploads WHERE date = ?').bind(opts.yesterday).first<{ n: number }>().catch(() => null),
    db.prepare('SELECT run_at, report FROM runs WHERE dry_run = 0 ORDER BY run_at DESC LIMIT 1').first<{ run_at: string; report: string }>().catch(() => null),
    db.prepare(`SELECT count(*) AS n FROM creative_candidates WHERE kind = 'image' AND created_by = 'ai' AND created_at >= ?`).bind(since).first<{ n: number }>().catch(() => null),
    // A test-ad launch that failed and then went live on a later try is not a problem any more (9 Dec: 7 sets failed on
    // 8 Dec, all were running by midnight, and the 10:00 watchdog still tagged Benz and Max about them).
    db.prepare(`WITH f AS (SELECT action, at, detail FROM audit a WHERE a.at >= ?1 AND a.action IN (SELECT value FROM json_each(?2))
                  AND NOT (a.action = 'grokad.failed' AND EXISTS (SELECT 1 FROM grok_ads g WHERE g.set_id = CAST(a.target AS INTEGER) AND g.status IN ('running', 'graduated', 'done', 'stopped'))))
                SELECT action, count(*) AS n, (SELECT detail FROM f b WHERE b.action = f.action ORDER BY b.at DESC LIMIT 1) AS last FROM f GROUP BY action`).bind(since, JSON.stringify(FAILURE_ACTIONS)).all<{ action: string; n: number; last: string | null }>().catch(() => ({ results: [] as { action: string; n: number; last: string | null }[] })),
    db.prepare(`SELECT value FROM settings WHERE key = 'kill_switch'`).first<{ value: string }>().catch(() => null),
    opts.p365Login().catch((err) => ({ ok: false, error: String(err?.message ?? err) })),
    db.prepare(`SELECT detail FROM audit WHERE action = 'studio.image.ai.none' AND at >= ? ORDER BY at DESC LIMIT 1`).bind(since).first<{ detail: string }>().catch(() => null),
  ]);
  let lastRun: WatchFacts['last_run'] = null;
  if (run) {
    let errs: string[] = [];
    try { errs = (JSON.parse(run.report).errors ?? []) as string[]; } catch { /* old shape */ }
    lastRun = { run_at: run.run_at, errors: errs.length, first_error: errs[0] ?? null };
  }
  return {
    now: now.toISOString(), p365_login: login, last_chat_at: chat?.at ?? null, yesterday_orders_in: (up?.n ?? 0) > 0, last_run: lastRun,
    openai_key: opts.openaiKey, ai_images_yesterday: imgs?.n ?? 0,
    ai_images_why: none ? (() => { try { return String(JSON.parse(none.detail).why ?? '') || null; } catch { return null; } })() : null,
    failures: Object.fromEntries(fails.results.map((r) => [r.action, { n: r.n, last: r.last ?? '' }])), kill_switch: ks?.value === 'true',
  };
}
