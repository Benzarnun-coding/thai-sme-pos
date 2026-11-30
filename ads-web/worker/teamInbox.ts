// The bot reads the team's replies (Benz 2026-11-30: Max replied to "ระบบเปิดโพสต์ใหม่เอง" asking for 3 colours and
// nothing answered — "อยากให้ตอบกลับว่ารับทราบแล้ว ไม่ใช่หายไปเลย"). Every few minutes (webhook deliveries, at most
// every 5 min, + the hourly studio run) the bot reads new messages in the ads and studio channels that reply to one
// of its own posts or mention it, asks Claude what the person wants, answers in the thread ("รับทราบค่ะ …") and stores
// an instruction for the image / caption writers (`team_notes`, migration 0078). They go into every next picture
// prompt and caption prompt as "คำสั่งจากทีม" until replaced. What the system can't do itself tags Benz.
// Needs Discord's "Message Content Intent" switched on for the bot (Developer Portal › Bot), else texts arrive empty.

export interface InboxEnv { DB: D1Database; DISCORD_BOT_TOKEN?: string; DISCORD_CHANNEL_ID?: string; DISCORD_STUDIO_CHANNEL_ID?: string; DISCORD_APPROVER_IDS?: string; ANTHROPIC_API_KEY?: string; ANTHROPIC_WORKSPACE_ID?: string }

export interface DiscordMsg { id: string; content: string; author: { id: string; username: string; global_name?: string | null; bot?: boolean }; mentions?: { id: string }[]; referenced_message?: { id: string; author: { id: string }; content: string; attachments?: unknown[] } | null; timestamp: string }

export interface Note { kind: 'image' | 'caption' | 'ads' | 'other'; instruction: string; reply: string; needs_person: boolean }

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
  return { kind, instruction: String(x.instruction ?? '').trim().slice(0, 400), reply, needs_person: !own && (x.needs_person === true || kind === 'other') };
}

const SYSTEM = `คุณคือ "น้องอูนิ" บอทของร้านยีนส์ PK Jeans ใน Discord ทีมตอบกลับโพสต์ของคุณ (เช่น ภาพโฆษณาที่ระบบทำเอง แอดที่เปิดเอง สรุปรายวัน)
ระบบทำเองได้: ภาพโฆษณา (OpenAI จากรูปสินค้าจริง: สี ท่าทาง ฉาก ข้อความบนภาพ ราคาตามโปร), แคปชัน, เปิดแอดทดสอบ, ปรับงบตามกฎ
ระบบรู้เอง: รูปจริงของทุกสีในแคตตาล็อก (ถ้าสีไหนไม่มีรูป ระบบข้ามสีนั้นเอง) — ห้ามถามทีมเรื่องรูปหรือข้อมูลที่ระบบมีอยู่แล้ว
ระบบทำเองไม่ได้: เปลี่ยนโปร/ราคา (ทีมต้องใส่ที่หน้าวัตถุดิบ), เปลี่ยนกฎ/เพดานงบ, ลบแอด — ข้อพวกนี้ needs_person = true
คำตอบสั้น ห้ามถามกลับถ้าไม่จำเป็นจริง
ตอบ JSON เท่านั้น: {"kind": "image|caption|ads|other", "instruction": "<คำสั่งสั้น ๆ ที่ระบบจะใช้กับงานถัดไป เขียนให้ตัวเขียน prompt ภาพ/แคปชันทำตามได้ทันที หรือ '' ถ้าไม่มี>", "reply": "<ตอบกลับคนนั้นภาษาไทยสุภาพ ลงท้ายค่ะ 1-2 ประโยค: รับทราบ + จะทำอะไรต่อ ห้ามสัญญาสิ่งที่ระบบทำไม่ได้>", "needs_person": true/false}`;

/** One message → what to do. `ask` is the Claude call (studio.askClaude), passed in so tests need no network. */
export async function readNote(ask: (system: string, content: unknown) => Promise<{ text: string }>, m: DiscordMsg): Promise<Note> {
  const context = m.referenced_message?.content ? `โพสต์ของบอทที่เขาตอบ:\n${m.referenced_message.content.slice(0, 1200)}\n\n` : '';
  const out = await ask(SYSTEM, [{ type: 'text', text: `${context}ข้อความจาก ${m.author.global_name || m.author.username}:\n${m.content.slice(0, 2000)}` }]);
  return parseNote(out.text);
}

/** The instructions the writers get: newest first, one per line, the last 30 days. */
export async function teamInstructions(db: D1Database, kind: 'image' | 'caption', limit = 8): Promise<string> {
  const { results } = await db.prepare(
    `SELECT instruction, author, at FROM team_notes WHERE kind IN (?1, 'ads') AND instruction != '' AND active = 1 AND at >= datetime('now', '-30 days') ORDER BY at DESC LIMIT ?2`,
  ).bind(kind, limit).all<{ instruction: string; author: string; at: string }>().catch(() => ({ results: [] as { instruction: string; author: string; at: string }[] }));
  if (!results.length) return '';
  return `## คำสั่งจากทีม (ใน Discord ล่าสุดก่อน — ทำตามนี้ ถ้าขัดกับข้ออื่นให้ใช้ข้อนี้ ยกเว้นห้ามเปลี่ยนตัวสินค้าและห้ามแต่งราคา)\n${results.map((r) => `- ${r.instruction} (${r.author} ${r.at.slice(5, 10)})`).join('\n')}`;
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
export async function inboxStep(env: InboxEnv, ask: (system: string, content: unknown) => Promise<{ text: string }>, opts: { force?: boolean; now?: Date } = {}): Promise<{ read: number; answered: number; empty: number }> {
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
      await env.DB.prepare(`INSERT INTO team_notes (id, channel, author, text, kind, instruction, reply, needs_person, at, active) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1)`)
        .bind(m.id, channel, name, m.content.slice(0, 2000), note.kind, note.instruction, note.reply, note.needs_person ? 1 : 0, m.timestamp).run();
      const tag = note.needs_person ? approvers.filter((id) => id !== m.author.id) : [];
      await discord(env, `channels/${channel}/messages`, { method: 'POST', body: {
        content: `${note.reply}${note.instruction && !note.needs_person ? `\n📝 จดไว้ใช้กับ${note.kind === 'caption' ? 'แคปชัน' : 'ภาพ'}ถัดไป: ${note.instruction}` : ''}${tag.length ? `\n${tag.map((id) => `<@${id}>`).join(' ')} ช่วยดูข้อนี้หน่อยค่ะ` : ''}`.slice(0, 1990),
        message_reference: { message_id: m.id, fail_if_not_exists: false }, allowed_mentions: { users: tag, replied_user: false },
      } });
      out.answered++;
    }
  }
  return out;
}
