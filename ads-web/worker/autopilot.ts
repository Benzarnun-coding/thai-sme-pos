// Autopilot (Benz 2026-11-30, for December: "ให้มันอนุมัติเองหมดไม่ต้องแมคแล้ว"): the questions that still waited for a
// press in Discord are decided by the system itself, the same way an approver's ✅ would, and Discord gets a note.
//   grok  — a "(Grok)" test ad proposal is launched (worker/grokAds.ts launchSet), up to 6 per hourly studio run (AUTO_GROK_PER_RUN in index.ts)
//   dup   — a winner at the per-campaign cap is copied (copyWinner), one per 10-minute morning tick / 3-hourly sweep
//   cap   — the Monday cap check raises max_total_daily_budget by goal.scale_pct when real 7-day MER ≥ scale_mer
//   botkb — answer-bank fixes for Meta's Business AI are approved (and written to the live Google Doc)
//   stage — a NEW campaign nobody gave a stage gets 'experiment', so the rules look after it (stageNew)
//   teamstop — a reply in Discord saying a "(Grok)" post doesn't pass pauses that campaign (teamInbox.ts; off = the
//           reply only says what it would do)
// Pauses and moves to retest already follow the rules without asking (since 2026-11-12). Unchanged limits: the
// total/day cap (only grows through `cap`), 3,200 per campaign, 15 test slots, and the kill switch, which stops
// grok / dup / cap. Each switch is on the Settings page (owners).

export interface Autopilot { grok: boolean; dup: boolean; cap: boolean; botkb: boolean; stage: boolean; brain: boolean; teamstop: boolean }
export const AUTOPILOT_OFF: Autopilot = { grok: false, dup: false, cap: false, botkb: false, stage: false, brain: false, teamstop: false };
/** Who decided, in the proposal rows, audit and Discord. */
export const AUTO_WHO = 'ออโต้ (autopilot)';

export function cleanAutopilot(x: any): Autopilot {
  return { grok: x?.grok === true, dup: x?.dup === true, cap: x?.cap === true, botkb: x?.botkb === true, stage: x?.stage === true, brain: x?.brain === true, teamstop: x?.teamstop === true };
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
export async function nextGrok(db: D1Database, now = new Date()): Promise<{ set_id: number } | null> {
  // Also one that stopped on Meta's call limit (the app is on development access: "User request limit reached", #613,
  // 30 Nov) or was left half-way, after 30 minutes — so nobody has to press 🔁 for it. instr, not LIKE: D1 refuses a
  // LIKE pattern this long in Thai bytes ("LIKE or GLOB pattern too complex", 16 failed runs 30 Nov–1 Dec).
  const stale = new Date(now.getTime() - 30 * 60_000).toISOString();
  return db.prepare(
    `SELECT set_id FROM grok_ads WHERE status = 'proposed'
        OR (status = 'failed' AND (instr(error, 'limit') > 0 OR instr(error, '#613') > 0 OR instr(error, 'too many') > 0 OR instr(error, ?2) > 0 OR instr(error, ?3) > 0) AND coalesce(claimed_at, '') < ?1)
        OR (status = 'working' AND coalesce(claimed_at, '') < ?1)
      ORDER BY status = 'proposed' DESC, announced_at, set_id LIMIT 1`,
  ).bind(stale, 'อ่านงบรวมจาก Meta', 'ให้ใช้เป็นต้นแบบ').first<{ set_id: number }>(); // + no template yet (8 Dec: templateAd fixed, 801/3 ×4 waiting)
}

/**
 * Campaigns that need a stage: running, with no stage row (or a row without a stage in 'stage' mode), and not in the
 * list of campaigns that were already unstaged when the switch was first used (`autopilot_stage_known`): those were
 * left out on purpose. The first call only writes that list. Returns the campaigns to put into 'experiment'.
 */
export async function stageNew(db: D1Database, entities: { id: string; name: string; level: string; status: string }[]): Promise<{ campaign_id: string; name: string }[]> {
  const live = entities.filter((e) => e.level === 'campaign' && e.status === 'ACTIVE');
  const { results } = await db.prepare(`SELECT campaign_id, stage_id, mode FROM campaigns`).all<{ campaign_id: string; stage_id: string | null; mode: string }>();
  const rows = new Map(results.map((r) => [r.campaign_id, r]));
  const unstaged = live.filter((e) => { const r = rows.get(e.id); return !r || (!r.stage_id && r.mode === 'stage'); });
  const known = await db.prepare(`SELECT value FROM settings WHERE key = 'autopilot_stage_known'`).first<{ value: string }>();
  if (!known) {
    await db.prepare(`INSERT INTO settings (key, value) VALUES ('autopilot_stage_known', ?)`).bind(JSON.stringify(unstaged.map((e) => e.id))).run();
    return [];
  }
  const skip = new Set<string>(JSON.parse(known.value));
  return unstaged.filter((e) => !skip.has(e.id)).map((e) => ({ campaign_id: e.id, name: e.name }));
}
