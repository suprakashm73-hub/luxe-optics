import 'server-only';
import { importPKCS8, SignJWT, type CryptoKey } from 'jose';
import { HEADERS, type Driver, type Row, type TabName } from './driver';

/**
 * Google Sheets driver using the plain REST API over fetch(), with a service-account JWT signed by jose.
 * No Google SDK, so it runs the same on Node (Netlify/local) and on Cloudflare Workers.
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';

const colLetter = (n: number) => {
  let s = '';
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** Env values often hold the key with literal "\n" sequences (and sometimes wrapping quotes). */
export function normalizePrivateKey(raw: string) {
  return raw.trim().replace(/^"|"$/g, '').replace(/\\n/g, '\n');
}

export function createSheetsDriver(): Driver {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const rawKey = process.env.GOOGLE_PRIVATE_KEY;
  const spreadsheetId = process.env.GOOGLE_SHEET_ID!;
  if (!email || !rawKey) throw new Error('GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY are required.');
  const pem = normalizePrivateKey(rawKey);

  let signingKey: Promise<CryptoKey> | undefined;
  let token: { value: string; expiresAt: number } | undefined;

  async function accessToken() {
    if (token && token.expiresAt - Date.now() > 60_000) return token.value;
    signingKey ??= importPKCS8(pem, 'RS256');
    const now = Math.floor(Date.now() / 1000);
    const assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(email!)
      .setAudience(TOKEN_URL)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(await signingKey);
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !data.access_token)
      throw new Error(`Google auth failed (${res.status}): ${data.error_description || data.error || 'no access token'}`);
    token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
    return token.value;
  }

  async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const res = await fetch(`${API}/${encodeURIComponent(spreadsheetId)}${path}`, {
      method: init.method ?? 'GET',
      headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
    if (!res.ok) throw new Error(`Google Sheets ${init.method ?? 'GET'} failed (${res.status}): ${data.error?.message ?? res.statusText}`);
    return data;
  }

  const values = (range: string) => `/values/${encodeURIComponent(range)}`;

  /** Returns header row + data rows (with their 1-based sheet row numbers). */
  async function load(tab: TabName) {
    const res = await call<{ values?: unknown[][] }>(values(tab));
    const [first, ...rest] = res.values ?? [];
    let header = (first ?? HEADERS[tab]).map(String);
    // Sheets made before a column was added to schema.json lack that header; add it at the end
    // so existing columns keep their positions and writes to the new column aren't dropped.
    const missing = HEADERS[tab].filter((h) => !header.includes(h));
    if (first && missing.length) {
      header = [...header, ...missing];
      await call(`${values(`${tab}!A1`)}?valueInputOption=RAW`, { method: 'PUT', body: { values: [header] } });
    }
    const rows = rest.map((cells, i) => ({
      n: i + 2,
      row: Object.fromEntries(header.map((h, c) => [h, String(cells[c] ?? '')])) as Row,
    }));
    return { header, rows };
  }

  const rowRange = (tab: TabName, header: string[], n: number) => `${tab}!A${n}:${colLetter(header.length - 1)}${n}`;
  const toCells = (header: string[], row: Row) => header.map((h) => row[h] ?? '');

  return {
    async list(tab) {
      return (await load(tab)).rows.map((r) => r.row);
    },

    async append(tab, row) {
      const { header } = await load(tab);
      // RAW => user text such as "=1+1" is never evaluated as a formula
      await call(`${values(`${tab}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
        method: 'POST',
        body: { values: [toCells(header, row)] },
      });
    },

    async update(tab, keyCol, key, patch) {
      const { header, rows } = await load(tab);
      const hit = rows.find((r) => r.row[keyCol] === key);
      if (!hit) return false;
      await call(`${values(rowRange(tab, header, hit.n))}?valueInputOption=RAW`, {
        method: 'PUT',
        body: { values: [toCells(header, { ...hit.row, ...patch })] },
      });
      return true;
    },

    async updateMany(tab, keyCol, patches) {
      const { header, rows } = await load(tab);
      const data = rows
        .filter((r) => patches[r.row[keyCol]])
        .map((r) => ({ range: rowRange(tab, header, r.n), values: [toCells(header, { ...r.row, ...patches[r.row[keyCol]] })] }));
      if (data.length) await call('/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'RAW', data } });
      return data.length;
    },
  };
}
