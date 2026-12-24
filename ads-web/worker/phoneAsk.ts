// A bill whose phone the customer typed wrongly (too long, too short; idea #49, Moss): the draft is filled as usual
// and stays a draft, and the customer is asked in the chat for a new number. The reply is typed into the bill by a
// person — nothing reads it.
//
// Switch: meta_capi `phone_ask` = "on" sends; anything else (default) is a dry run — the message is kept in
// `phone_ask_dry` for Benz to read and nothing is sent. Same send path and 24-hour limit as tambonAsk.ts.

import { audit } from './db.ts';
import { orderLink, postOrderChannel, type AutoEnv } from './autoFill.ts';
import { sendPageMessage, type WebhookEnv } from './webhook.ts';

export const PHONE_ASK = 'เบอร์โทรไม่ถูกต้องรบกวนขอเบอร์โทรใหม่ด้วยนะคะ';

type Env = AutoEnv & WebhookEnv;

/** Ask once per bill. Returns what was done. */
export async function askPhone(env: Env, order: { id: number; no: number }, psid: string): Promise<'sent' | 'dry' | 'skip'> {
  if (!psid) return 'skip';
  const key = `phone_ask:${order.no}`;
  if (await env.DB.prepare('SELECT 1 FROM meta_capi WHERE key = ?').bind(key).first().catch(() => null)) return 'skip';
  const on = (await env.DB.prepare("SELECT value FROM meta_capi WHERE key = 'phone_ask'").first<{ value: string }>().catch(() => null))?.value === 'on';
  const now = new Date().toISOString();
  if (!on) {
    const r = await env.DB.prepare("SELECT value FROM meta_capi WHERE key = 'phone_ask_dry'").first<{ value: string }>().catch(() => null);
    const rows: { no: number; at: string; text: string }[] = r ? JSON.parse(r.value) : [];
    if (!rows.some((x) => x.no === order.no)) rows.push({ no: order.no, at: now, text: PHONE_ASK });
    await env.DB.prepare("INSERT OR REPLACE INTO meta_capi (key, value) VALUES ('phone_ask_dry', ?)").bind(JSON.stringify(rows.slice(-50))).run();
    await audit(env.DB, 'auto', 'phone.ask', String(order.no), { dry: true }).catch(() => null);
    return 'dry';
  }
  try {
    await sendPageMessage(env, psid, PHONE_ASK);
  } catch (err: any) {
    // Outside Meta's 24-hour reply window, or the app not allowed to message customers: a person asks instead.
    const error = String(err?.message ?? err).slice(0, 300);
    await audit(env.DB, 'auto', 'phone.ask', String(order.no), { sent: false, error }).catch(() => null);
    await postOrderChannel(env, (m) => `📞 เบอร์ลูกค้าไม่ถูกต้อง ระบบส่งข้อความขอเบอร์ใหม่ไม่ได้ — ช่วยขอในแชทเอง ${m}\nบิล [#${order.no}](<${orderLink(env, order.id)}>) · ${error.slice(0, 150)}`.trim());
    return 'skip';
  }
  await env.DB.prepare('INSERT OR REPLACE INTO meta_capi (key, value) VALUES (?, ?)').bind(key, now).run();
  await audit(env.DB, 'auto', 'phone.ask', String(order.no), { sent: true }).catch(() => null);
  return 'sent';
}
