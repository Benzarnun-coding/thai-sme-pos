// The bot reads the team's replies (Benz 2026-11-30: Max replied to "ระบบเปิดโพสต์ใหม่เอง" asking for 3 colours and
// nothing answered — "อยากให้ตอบกลับว่ารับทราบแล้ว ไม่ใช่หายไปเลย"). Every few minutes (webhook deliveries, at most
// every 5 min, + the hourly studio run) the bot reads new messages in the ads and studio channels that reply to one
// of its own posts or mention it, asks Claude what the person wants, answers in the thread ("รับทราบค่ะ …") and stores
// an instruction for the image / caption writers (`team_notes`, migration 0078). They go into every next picture
// prompt and caption prompt as "คำสั่งจากทีม" until replaced. What the system can't do itself tags Benz.
// Needs Discord's "Message Content Intent" switched on for the bot (Developer Portal › Bot), else texts arrive empty.
// Benz 2026-12-10 (Max turned down five "(Grok)" pictures in one go): a reply to one product's post is kept for that
// product family only unless it is a general lesson (`scope`), and a "ไม่ผ่าน" (`verdict: reject`) on a running
// "(Grok)" post pauses that campaign when the autopilot switch `teamstop` is on — off, the reply says what it would do.

export interface InboxEnv { DB: D1Database; DISCORD_BOT_TOKEN?: string; DISCORD_CHANNEL_ID?: string; DISCORD_STUDIO_CHANNEL_ID?: string; DISCORD_APPROVER_IDS?: string; ANTHROPIC_API_KEY?: string; ANTHROPIC_WORKSPACE_ID?: string }

export interface DiscordMsg { id: string; content: string; author: { id: string; username: string; global_name?: string | null; bot?: boolean }; mentions?: { id: string }[]; referenced_message?: { id: string; author: { id: string }; content: string; attachments?: unknown[] } | null; timestamp: string }

export interface Note { kind: 'image' | 'caption' | 'ads' | 'other'; instruction: string; reply: string; needs_person: boolean; scope: 'product' | 'all'; verdict: 'reject' | '' }

/** What a team stop may do: `on` = the autopilot switch `teamstop` (and no kill switch); `pause` sets a campaign PAUSED. */
export interface TeamStop { on: boolean; pause: (campaignId: string) => Promise<void> }

/** Messages that talk to the bot: a reply to its post, or a mention of it. Never its own. */
export function forBot(msgs: DiscordMsg[], botId: string): DiscordMsg[] {
  return msgs.filter((m) => !m.author.bot && m.author.id !== botId && m.content.trim()
    && (m.referenced_message?.author.id === botId || (m.mentions ?? []).some((x) => x.id === botId)));
}

/** Claude's answer, kept to the shape we use; anything odd becomes a plain acknowledgement for a person. */
export function parseNote(text: string): Note {
  let x: any = {};
  try { x = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? '{}'); } catch { /* fall back */ }
  const kind = ['image', 'caption', 'ads', 'other'].includes(x.kind) ? x.kind : 'other';
  const reply = String(x.reply ?? '').trim().slice(0, 600) || 'รับทราบค่ะ 🙏 ส่งต่อให้คุณเบ้นดูนะคะ';
  // A picture or caption request is the system's own job: never tags anyone (Benz 2026-11-30: the first reply tagged
  // him only to ask whether the colour photos existed — they did). Only what the system can't do asks a person.
  const own = kind === 'image' || kind === 'caption';
  return {
    kind, instruction: String(x.instruction ?? '').trim().slice(0, 400), reply, needs_person: !own && (x.needs_person === true || kind === 'other'),
    scope: x.scope === 'all' ? 'all' : 'product', verdict: x.verdict === 'reject' ? 'reject' : '',
  };
}

/** The product and set a bot post is about: "🆕 **ระบบเปิดโพสต์ใหม่เอง** — 501/1 ชุด#89 (Grok)" and the studio proposals. */
export function postRef(content: string): { code: string; set_id: number | null } {
  const set = /ชุด#(\d+)/.exec(content);
  const code = /เปิดโพสต์ใหม่เอง\**\s*[—-]\s*(\S+)\s+ชุด#/.exec(content);
  return { code: code?.[1] ?? '', set_id: set ? Number(set[1]) : null };
}

/** A product family: "501/1" and "501/3" → 501, "Ni9-1" and "Ni9-5" → ni9. Same back pocket, same cut. */
export function family(code: string): string {
  return String(code ?? '').trim().split(/[/\-\s]/)[0].toLowerCase();
}

const SYSTEM = `คุณคือ "น้องอูนิ" บอทของร้านยีนส์ PK Jeans ใน Discord ทีมตอบกลับโพสต์ของคุณ (เช่น ภาพโฆษณาที่ระบบทำเอง แอดที่เปิดเอง สรุปรายวัน)
ระบบทำเองได้: ภาพโฆษณา (OpenAI จากรูปสินค้าจริง: สี ท่าทาง ฉาก ข้อความบนภาพ ราคาตามโปร), แคปชัน, เปิดแอดทดสอบ, ปรับงบตามกฎ
ระบบรู้เอง: รูปจริงของทุกสีในแคตตาล็อก (ถ้าสีไหนไม่มีรูป ระบบข้ามสีนั้นเอง) — ห้ามถามทีมเรื่องรูปหรือข้อมูลที่ระบบมีอยู่แล้ว
ระบบทำเองไม่ได้: เปลี่ยนโปร/ราคา (ทีมต้องใส่ที่หน้าวัตถุดิบ), เปลี่ยนกฎ/เพดานงบ, ลบแอด — ข้อพวกนี้ needs_person = true
คำตอบสั้น ห้ามถามกลับถ้าไม่จำเป็นจริง
scope: "product" ถ้าคำสั่งเป็นเรื่องของสินค้ารุ่นในโพสต์นั้น (ลายกระเป๋า สีที่มี ไซซ์ ราคา ดีเทลของรุ่นนี้) — "all" เฉพาะบทเรียนที่ใช้ได้กับทุกรุ่น (พื้นหลังสว่าง ตัวหนังสือใหญ่ ห้ามดูเป็นภาพ AI)
verdict: "reject" ถ้าเขาบอกว่าโพสต์/ภาพ/แคปชันนั้นไม่ผ่าน ใช้ไม่ได้ ไม่ควรลง — ไม่งั้น ""  (ห้ามบอกในคำตอบว่าหยุดแอดแล้ว ระบบจะต่อท้ายเอง)
ตอบ JSON เท่านั้น: {"kind": "image|caption|ads|other", "instruction": "<คำสั่งสั้น ๆ ที่ระบบจะใช้กับงานถัดไป เขียนให้ตัวเขียน prompt ภาพ/แคปชันทำตามได้ทันที หรือ '' ถ้าไม่มี>", "reply": "<ตอบกลับคนนั้นภาษาไทยสุภาพ ลงท้ายค่ะ 1-2 ประโยค: รับทราบ + จะทำอะไรต่อ ห้ามสัญญาสิ่งที่ระบบทำไม่ได้>", "needs_person": true/false, "scope": "product|all", "verdict": "reject|"}`;

/** One message → what to do. `ask` is the Claude call (studio.askClaude), passed in so tests need no network. */
export async function readNote(ask: (system: string, content: unknown) => Promise<{ text: string }>, m: DiscordMsg): Promise<Note> {
  const context = m.referenced_message?.content ? `โพสต์ของบอทที่เขาตอบ:\n${m.referenced_message.content.slice(0, 1200)}\n\n` : '';
  const out = await ask(SYSTEM, [{ type: 'text', text: `${context}ข้อความจาก ${m.author.global_name || m.author.username}:\n${m.content.slice(0, 2000)}` }]);
  return parseNote(out.text);
}

/**
 * The instructions the writers get for one product: the general ones and those about its family, newest first, one
 * per line, the last 30 days. Without a code only the general ones.
 */
export async function teamInstructions(db: D1Database, kind: 'image' | 'caption', code = '', limit = 8): Promise<string> {
  type Row = { instruction: string; author: string; at: string; code: string; scope: string };
  const { results } = await db.prepare(
    `SELECT instruction, author, at, code, scope FROM team_notes WHERE kind IN (?1, 'ads') AND instruction != '' AND active = 1 AND at >= datetime('now', '-30 days') ORDER BY at DESC LIMIT 200`,
  ).bind(kind).all<Row>().catch(() => ({ results: [] as Row[] }));
  const fam = family(code);
  const mine = results.filter((r) => r.scope !== 'product' || !r.code || (fam && family(r.code) === fam)).slice(0, limit);
  if (!mine.length) return '';
  return `## คำสั่งจากทีม (ใน Discord ล่าสุดก่อน — ทำตามนี้ ถ้าขัดกับข้ออื่นให้ใช้ข้อนี้ ยกเว้นห้ามเปลี่ยนตัวสินค้าและห้ามแต่งราคา)\n${mine.map((r) => `- ${r.instruction} (${r.author} ${r.at.slice(5, 10)}${r.scope === 'product' && r.code ? ` · จากโพสต์ ${r.code}` : ''})`).join('\n')}`;
}

/** Max said a post doesn't pass: pause its "(Grok)" campaign if it's running and the switch is on. Text for the reply. */
export async function stopRejected(db: D1Database, setId: number, stop: TeamStop | undefined): Promise<{ stopped: '' | 'paused' | 'dry' | 'failed'; text: string }> {
  const g = await db.prepare(`SELECT code, campaign_id FROM grok_ads WHERE set_id = ?1 AND status = 'running' AND campaign_id IS NOT NULL`).bind(setId)
    .first<{ code: string; campaign_id: string }>().catch(() => null);
  if (!g) return { stopped: '', text: '' };
  if (!stop?.on) return { stopped: 'dry', text: `🧪 แคม ชุด#${setId} ยังวิ่งอยู่ค่ะ — ถ้าเปิดสวิตช์ "หยุดแอดเมื่อทีมบอกว่าไม่ผ่าน" (หน้าตั้งค่า › ออโต้) ระบบจะหยุดให้ทันที` };
  try {
    await stop.pause(g.campaign_id);
  } catch (err: any) {
    return { stopped: 'failed', text: `⚠️ หยุดแคม ชุด#${setId} ไม่สำเร็จค่ะ (${String(err?.message ?? err).slice(0, 120)}) ช่วยหยุดใน Ads Manager ด้วยนะคะ` };
  }
  await db.prepare(`UPDATE grok_ads SET status = 'done' WHERE set_id = ?1`).bind(setId).run();
  return { stopped: 'paused', text: `⏸ หยุดแคม ชุด#${setId} (${g.code}) แล้วค่ะ` };
}

async function discord(env: InboxEnv, path: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  const res = await fetch(`https://discord.com/api/v10/${path}`, {
    method: init.method ?? 'GET', headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) throw new Error(`Discord ${init.method ?? 'GET'} ${path.split('?')[0]}: ${res.status} ${(await res.text()).slice(0, 160)}`);
  return res.status === 204 ? null : res.json();
}

/**
 * Reads, answers and stores. `force` skips the 5-minute gate. The first look at a channel goes back 3 hours (so the
 * reply that started this gets its answer), then only messages after the last one seen.
 */
export async function inboxStep(env: InboxEnv, ask: (system: string, content: unknown) => Promise<{ text: string }>, opts: { force?: boolean; now?: Date; stop?: TeamStop } = {}): Promise<{ read: number; answered: number; empty: number }> {
  const out = { read: 0, answered: 0, empty: 0 };
  if (!env.DISCORD_BOT_TOKEN || !env.ANTHROPIC_API_KEY) return out;
  const now = opts.now ?? new Date();
  const gate = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'team_inbox_at'`).first<{ value: string }>().catch(() => null);
  if (!opts.force && gate && now.getTime() - Date.parse(gate.value) < 5 * 60_000) return out;
  await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('team_inbox_at', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(now.toISOString()).run();
  const me = await discord(env, 'users/@me') as { id: string };
  const approvers = String(env.DISCORD_APPROVER_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const channel of [...new Set([env.DISCORD_CHANNEL_ID, env.DISCORD_STUDIO_CHANNEL_ID].filter(Boolean) as string[])]) {
    const key = `team_inbox_last:${channel}`;
    const last = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`).bind(key).first<{ value: string }>().catch(() => null);
    const msgs = (await discord(env, `channels/${channel}/messages?limit=50${last ? `&after=${last.value}` : ''}`)) as DiscordMsg[];
    if (!msgs.length) continue;
    const newest = msgs.reduce((a, m) => (BigInt(m.id) > BigInt(a) ? m.id : a), msgs[0].id);
    await env.DB.prepare(`INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(key, newest).run();
    const fresh = last ? msgs : msgs.filter((m) => now.getTime() - Date.parse(m.timestamp) < 3 * 3_600_000);
    // Replies to the bot that came back with no text: the Message Content Intent is off.
    out.empty += fresh.filter((m) => !m.author.bot && m.referenced_message?.author.id === me.id && !m.content.trim()).length;
    for (const m of forBot(fresh, me.id).sort((a, b) => a.timestamp.localeCompare(b.timestamp)).slice(0, 5)) {
      out.read++;
      const seen = await env.DB.prepare('SELECT 1 FROM team_notes WHERE id = ?').bind(m.id).first().catch(() => null);
      if (seen) continue;
      const note = await readNote(ask, m).catch(() => parseNote(''));
      const name = m.author.global_name || m.author.username;
      const ref = postRef(m.referenced_message?.content ?? '');
      if (!ref.code && ref.set_id) ref.code = (await env.DB.prepare('SELECT code FROM grok_ads WHERE set_id = ?').bind(ref.set_id).first<{ code: string }>().catch(() => null))?.code ?? '';
      const scope = ref.code ? note.scope : 'all';
      await env.DB.prepare(`INSERT INTO team_notes (id, channel, author, text, kind, instruction, reply, needs_person, at, active, code, set_id, scope, verdict) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?11, ?12, ?13)`)
        .bind(m.id, channel, name, m.content.slice(0, 2000), note.kind, note.instruction, note.reply, note.needs_person ? 1 : 0, m.timestamp, ref.code, ref.set_id, scope, note.verdict).run();
      const stopped = note.verdict === 'reject' && ref.set_id ? await stopRejected(env.DB, ref.set_id, opts.stop) : { stopped: '' as const, text: '' };
      if (stopped.stopped) await env.DB.prepare('UPDATE team_notes SET stopped = ?2 WHERE id = ?1').bind(m.id, stopped.stopped).run();
      const tag = note.needs_person ? approvers.filter((id) => id !== m.author.id) : [];
      await discord(env, `channels/${channel}/messages`, { method: 'POST', body: {
        content: `${note.reply}${note.instruction && !note.needs_person ? `\n📝 จดไว้ใช้กับ${note.kind === 'caption' ? 'แคปชัน' : 'ภาพ'}ถัดไป${scope === 'product' ? ` ของ ${ref.code}` : 'ทุกรุ่น'}: ${note.instruction}` : ''}${stopped.text ? `\n${stopped.text}` : ''}${tag.length ? `\n${tag.map((id) => `<@${id}>`).join(' ')} ช่วยดูข้อนี้หน่อยค่ะ` : ''}`.slice(0, 1990),
        message_reference: { message_id: m.id, fail_if_not_exists: false }, allowed_mentions: { users: tag, replied_user: false },
      } });
      out.answered++;
    }
  }
  return out;
}

/**
 * The real TeamStop for a Worker env: on only with the autopilot switch `teamstop` and no kill switch; pausing goes
 * through Meta (the mock in dev), patches the cached entity and leaves an audit row.
 */
export async function teamStopFor(env: any): Promise<TeamStop> {
  const [{ loadAutopilot }, { loadSettings, audit }, { patchCachedEntity }] = await Promise.all([import('./autopilot.ts'), import('./db.ts'), import('./metadata.ts')]);
  // Can't read the switches → off (the reply only says what it would do); never throws.
  const on = await Promise.all([loadAutopilot(env.DB), loadSettings(env.DB)]).then(([ap, st]) => ap.teamstop && !st.kill_switch).catch(() => false);
  return {
    on,
    pause: async (campaignId) => {
      const meta = env.DEV_MOCK_META === 'true'
        ? new (await import('./mock.ts')).MockMeta(env.DB)
        : new (await import('../../ads-engine/src/meta.ts')).MetaClient(env.META_ACCESS_TOKEN, env.META_AD_ACCOUNT_ID, env.META_API_VERSION);
      await meta.setStatus(campaignId, 'PAUSED');
      await patchCachedEntity(env.DB, campaignId, { status: 'PAUSED' }).catch(() => null);
      await audit(env.DB, 'teamstop', 'entity.status', campaignId, { status: 'PAUSED', why: 'ทีมตอบใน Discord ว่าไม่ผ่าน' });
    },
  };
}

/**
 * Posts the team turned down get a new picture first (Benz 2026-12-10: "ปล่อยวิ่งแต่ก็ทำโพสต์ใหม่ได้เลย"): one task per
 * product with a "ไม่ผ่าน" in the last 7 days and no AI picture of it made since, oldest note first. The task line
 * carries what to fix (the sorted instruction, else the person's words); the product's own notes reach the prompt
 * through teamInstructions. A "no" that was about the caption or its price still gets a new picture (a new post set
 * needs one), but its words stay out of the picture's task: 10 Dec "ราคาไม่ผ่าน ตั้งตัวเลขไม่น่าซื้อ" + "ต้องแก้ทุกข้อ"
 * made the image AI invent "750 บาท" on 301/3.
 */
export async function redoTasks(db: D1Database): Promise<{ code: string; key: string; text: string }[]> {
  type Row = { code: string; text: string; instruction: string | null; kind: string; set_id: number | null; at: string };
  const { results } = await db.prepare(
    `SELECT n.code, n.text, n.instruction, n.kind, n.set_id, n.at FROM team_notes n
     WHERE n.verdict = 'reject' AND n.code != '' AND n.active = 1 AND n.at >= datetime('now', '-7 days')
       AND NOT EXISTS (SELECT 1 FROM creative_candidates c WHERE c.created_by = 'ai' AND lower(c.code) = lower(n.code) AND c.created_at > n.at)
     ORDER BY n.at`,
  ).all<Row>().catch(() => ({ results: [] as Row[] }));
  // One task per product: every picture note of it together; caption-only when nobody faulted the picture.
  const by = new Map<string, Row[]>();
  for (const r of results) by.set(r.code.toLowerCase(), [...(by.get(r.code.toLowerCase()) ?? []), r]);
  return [...by.values()].map((rows) => {
    const first = rows[0], set = first.set_id ? ` ชุด#${first.set_id}` : '';
    const img = rows.filter((r) => r.kind !== 'caption');
    if (!img.length) return { code: first.code, key: 'team', text: `ทำภาพใหม่แทนภาพ${set} ที่ทีมตีกลับ — ทีมติเรื่องแคปชัน/ราคาในแคปชัน ไม่ได้ติตัวภาพ ทำภาพตามกฎปกติ ราคาบนภาพใช้ตามที่ prompt ให้ไว้เท่านั้น ห้ามแต่งราคาหรือโปรเอง` };
    const said = [...new Set(img.map((r) => r.text.slice(0, 300)))].map((t) => `"${t}"`).join(' · ');
    const todo = [...new Set(img.map((r) => (r.instruction ?? '').trim()).filter((t, n) => t && t !== img[n].text.trim()))].join(' · ').slice(0, 900);
    return { code: first.code, key: 'team', text: `ทำใหม่แทนภาพ${set} ที่ทีมตีกลับ — ทีมบอกว่า: ${said}${todo ? ` สิ่งที่ต้องทำ: ${todo}` : ''} ภาพนี้ต้องแก้ทุกข้อที่ทีมติ (ภาพเดิมไม่ได้แนบมา ให้ทำภาพใหม่ทั้งภาพจากรูปจริงที่แนบ)` };
  });
}

// ---- ❌ on a proposal asks what to fix (Benz + Max 2026-12-10: Max approves every "(Grok)" post himself, and a "no"
// has to say what to change so the next picture is made from it) ----

/** The form Discord opens on ❌: one required box. */
export function rejectModal(setId: number | string, prefix: 'grokno' | 'grokrevno' = 'grokno') {
  return { custom_id: `${prefix}:${setId}`, title: `${prefix === 'grokno' ? 'ไม่ลง' : 'หยุด'} ชุด#${setId} — ต้องแก้อะไร`.slice(0, 45), components: [{ type: 1, components: [
    { type: 4, custom_id: 'fix', style: 2, label: 'ต้องแก้อะไร (ระบบจะทำภาพใหม่ตามนี้)', required: true, min_length: 3, max_length: 600, placeholder: 'เช่น สีกรมในภาพอ่อนไป ของจริงเข้มกว่า · ตัวหนังสือราคาเล็ก · ขอนายแบบยืนเต็มตัว' },
  ] }] };
}

/**
 * Stores the "no" with its reason as a team note (verdict reject → redoTasks makes that product's next picture first,
 * teamInstructions puts the text into its prompts) and closes the proposal. False = somebody decided already.
 */
export async function saveReject(db: D1Database, x: { id: string; channel: string; set_id: number; who: string; text: string; at: string }): Promise<{ ok: boolean; code: string }> {
  const g = await db.prepare('SELECT code FROM grok_ads WHERE set_id = ?1').bind(x.set_id).first<{ code: string }>();
  const r = await db.prepare(`UPDATE grok_ads SET status = 'declined', decided_by = ?2 WHERE set_id = ?1 AND status IN ('proposed', 'failed')`).bind(x.set_id, x.who).run();
  if (!g || !r.meta.changes) return { ok: false, code: g?.code ?? '' };
  await db.prepare(`INSERT INTO team_notes (id, channel, author, text, kind, instruction, reply, needs_person, at, active, code, set_id, scope, verdict) VALUES (?1, ?2, ?3, ?4, 'image', ?4, '', 0, ?5, 1, ?6, ?7, 'product', 'reject') ON CONFLICT (id) DO NOTHING`)
    .bind(x.id, x.channel, x.who, x.text.slice(0, 2000), x.at, g.code, x.set_id).run();
  return { ok: true, code: g.code };
}

/** After the answer is sent: Claude sorts the reason (picture or caption, this model or every model) like a reply. */
export async function refineReject(db: D1Database, ask: (system: string, content: unknown) => Promise<{ text: string }>, id: string, who: string, text: string, post: string): Promise<void> {
  const n = await readNote(ask, { id, content: text, author: { id: '', username: who }, referenced_message: { id: '', author: { id: '' }, content: post }, timestamp: '' });
  if (!n.instruction) return;
  await db.prepare('UPDATE team_notes SET kind = ?2, instruction = ?3, scope = ?4 WHERE id = ?1').bind(id, n.kind === 'caption' ? 'caption' : 'image', n.instruction, n.scope).run();
}

/**
 * The look back at posts the system launched before Max approved each one (Benz 2026-12-10): a "ไม่ผ่าน" on a running
 * post keeps the reason like saveReject and returns the campaign to pause. Null = the post is no longer running.
 */
export async function saveStopNote(db: D1Database, x: { id: string; channel: string; set_id: number; who: string; text: string; at: string }): Promise<{ code: string; campaign_id: string } | null> {
  const g = await db.prepare(`SELECT code, campaign_id FROM grok_ads WHERE set_id = ?1 AND status = 'running' AND campaign_id IS NOT NULL`).bind(x.set_id).first<{ code: string; campaign_id: string }>();
  if (!g) return null;
  await db.prepare(`INSERT INTO team_notes (id, channel, author, text, kind, instruction, reply, needs_person, at, active, code, set_id, scope, verdict) VALUES (?1, ?2, ?3, ?4, 'image', ?4, '', 0, ?5, 1, ?6, ?7, 'product', 'reject') ON CONFLICT (id) DO NOTHING`)
    .bind(x.id, x.channel, x.who, x.text.slice(0, 2000), x.at, g.code, x.set_id).run();
  return g;
}
