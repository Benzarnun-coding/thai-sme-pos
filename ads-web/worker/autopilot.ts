// Autopilot (Benz 2026-11-30, for December: "ให้มันอนุมัติเองหมดไม่ต้องแมคแล้ว"): the questions that still waited for a
// press in Discord are decided by the system itself, the same way an approver's ✅ would, and Discord gets a note.
//   grok  — a "(Grok)" test ad proposal is launched (worker/grokAds.ts launchSet), one per hourly studio run
//   dup   — a winner at the per-campaign cap is copied (copyWinner), one per 10-minute morning tick / 3-hourly sweep
//   cap   — the Monday cap check raises max_total_daily_budget by goal.scale_pct when real 7-day MER ≥ scale_mer
//   botkb — answer-bank fixes for Meta's Business AI are approved (and written to the live Google Doc)
// Pauses and moves to retest already follow the rules without asking (since 2026-11-12). Unchanged limits: the
// total/day cap (only grows through `cap`), 3,200 per campaign, 15 test slots, and the kill switch, which stops
// grok / dup / cap. Each switch is on the Settings page (owners).

export interface Autopilot { grok: boolean; dup: boolean; cap: boolean; botkb: boolean }
export const AUTOPILOT_OFF: Autopilot = { grok: false, dup: false, cap: false, botkb: false };
/** Who decided, in the proposal rows, audit and Discord. */
export const AUTO_WHO = 'ออโต้ (autopilot)';

export function cleanAutopilot(x: any): Autopilot {
  return { grok: x?.grok === true, dup: x?.dup === true, cap: x?.cap === true, botkb: x?.botkb === true };
}

export async function loadAutopilot(db: D1Database): Promise<Autopilot> {
  const v = await db.prepare(`SELECT value FROM settings WHERE key = 'autopilot'`).first<{ value: string }>().catch(() => null);
  try { return cleanAutopilot(v ? JSON.parse(v.value) : {}); } catch { return { ...AUTOPILOT_OFF }; }
}

export async function saveAutopilot(db: D1Database, patch: unknown): Promise<Autopilot> {
  const next = cleanAutopilot({ ...(await loadAutopilot(db)), ...(patch && typeof patch === 'object' ? patch : {}) });
  await db.prepare(`INSERT INTO settings (key, value) VALUES ('autopilot', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(next)).run();
  return next;
}

/** The oldest copy question still open from the last 24 h (a newer rule run expires older ones). */
export async function nextDup(db: D1Database, now = new Date()): Promise<{ id: string } | null> {
  return db.prepare(`SELECT id FROM proposals WHERE kind = 'dup' AND status = 'pending' AND created_at >= ? ORDER BY created_at LIMIT 1`)
    .bind(new Date(now.getTime() - 86_400_000).toISOString()).first<{ id: string }>();
}

/** The oldest "(Grok)" ad proposal nobody has decided. */
export async function nextGrok(db: D1Database): Promise<{ set_id: number } | null> {
  return db.prepare(`SELECT set_id FROM grok_ads WHERE status = 'proposed' ORDER BY announced_at, set_id LIMIT 1`).first<{ set_id: number }>();
}
