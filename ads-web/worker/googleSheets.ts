// Google Sheets read/write with the same service account as the Business AI Doc (secret GOOGLE_SA_KEY).
// Reading the return sheet can also use the public CSV export; writing columns H–I needs this key, the Sheets API,
// and the sheet shared with the service account as editor.

import { serviceEmail } from './botKbDoc.ts';

export { serviceEmail };

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** OAuth access token for the service account. */
export async function googleToken(keyJson: string, scope: string): Promise<string> {
  const key = JSON.parse(keyJson) as { client_email: string; private_key: string };
  const pem = key.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const signKey = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: key.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }))}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signKey, new TextEncoder().encode(unsigned));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error(`Google token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

async function sheetsFetch(token: string, url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  if (!res.ok) {
    const t = (await res.text()).slice(0, 240);
    throw new Error(res.status === 403 || res.status === 404
      ? `เปิดชีตไม่ได้ (${res.status}) — แชร์ชีตให้ service account เป็นผู้แก้ไข และเปิด Sheets API หรือยัง`
      : `Google Sheets ${res.status}: ${t}`);
  }
  return res.json();
}

export async function sheetsToken(keyJson: string | undefined): Promise<string> {
  if (!keyJson) throw new Error('ยังไม่ได้ตั้ง secret GOOGLE_SA_KEY');
  return googleToken(keyJson, SHEETS_SCOPE);
}

/** Values of one A1 range, rows of strings. */
export async function readSheetValues(token: string, sheetId: string, range: string): Promise<string[][]> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}`;
  const d = await sheetsFetch(token, url);
  return ((d.values ?? []) as unknown[][]).map((row) => row.map((c) => String(c ?? '')));
}

/** Writes cells; does not touch any range that is not listed. */
export async function writeSheetValues(token: string, sheetId: string, data: { range: string; values: string[][] }[]): Promise<void> {
  if (!data.length) return;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchUpdate`;
  await sheetsFetch(token, url, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
}
