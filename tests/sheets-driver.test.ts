import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importSPKI, jwtVerify } from 'jose';

vi.mock('@/lib/db/driver', () => ({
  HEADERS: {
    Products: ['id', 'name', 'price', 'sort'],
    Settings: ['key', 'value'],
  },
}));

import { createSheetsDriver, normalizePrivateKey } from '@/lib/db/sheets';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
let calls: Call[];
/** Sheet contents keyed by tab, as Google returns them (header row first). */
let sheet: Record<string, string[][]>;
let tokenRequests: number;

function fakeGoogle(input: string | URL | Request, init?: RequestInit) {
  const url = String(input);
  const method = init?.method ?? 'GET';
  const headers = Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {}));
  const body = typeof init?.body === 'string' ? init.body : init?.body ? String(init.body) : undefined;
  calls.push({ url, method, headers, body });
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

  if (url === 'https://oauth2.googleapis.com/token') {
    tokenRequests++;
    return json(200, { access_token: `tok-${tokenRequests}`, expires_in: 3600 });
  }
  const m = url.match(/\/v4\/spreadsheets\/([^/]+)\/values\/([^?:]+)/);
  if (method === 'GET' && m) return json(200, { values: sheet[decodeURIComponent(m[2])] });
  return json(200, {});
}

beforeEach(() => {
  calls = [];
  tokenRequests = 0;
  sheet = {
    Products: [
      ['id', 'name', 'price', 'sort'],
      ['p1', 'Ellis', '2890', '1'],
      ['p2', 'Soleil', '3990', '0'],
    ],
    Settings: [['key', 'value'], ['helpline', '+91']],
  };
  vi.stubGlobal('fetch', vi.fn(async (i: string | URL | Request, init?: RequestInit) => fakeGoogle(i, init)));
  process.env.GOOGLE_SHEET_ID = 'sheet123';
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = 'robot@proj.iam.gserviceaccount.com';
  // As pasted in Netlify/Cloudflare: one line with literal \n sequences.
  process.env.GOOGLE_PRIVATE_KEY = privateKey.replace(/\n/g, '\\n');
});

afterEach(() => vi.unstubAllGlobals());

const dataCalls = () => calls.filter((c) => c.url.includes('sheets.googleapis.com'));

describe('normalizePrivateKey', () => {
  it('turns literal \\n into newlines and strips wrapping quotes', () => {
    expect(normalizePrivateKey('"-----BEGIN-----\\nabc\\n-----END-----\\n"')).toBe('-----BEGIN-----\nabc\n-----END-----\n');
  });
  it('leaves a key with real newlines alone', () => {
    expect(normalizePrivateKey(privateKey)).toBe(privateKey.trim());
  });
});

describe('Google auth', () => {
  it('exchanges a correctly signed RS256 service-account JWT for an access token', async () => {
    await createSheetsDriver().list('Products');
    const tokenCall = calls.find((c) => c.url.includes('oauth2'))!;
    const form = new URLSearchParams(tokenCall.body);
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');

    const { payload, protectedHeader } = await jwtVerify(form.get('assertion')!, await importSPKI(publicKey, 'RS256'), {
      issuer: 'robot@proj.iam.gserviceaccount.com',
      audience: 'https://oauth2.googleapis.com/token',
    });
    expect(protectedHeader.alg).toBe('RS256');
    expect(payload.scope).toBe('https://www.googleapis.com/auth/spreadsheets');
    expect(payload.exp! - payload.iat!).toBe(3600);
  });

  it('reuses the access token across calls instead of signing in every time', async () => {
    const d = createSheetsDriver();
    await d.list('Products');
    await d.list('Settings');
    await d.update('Products', 'id', 'p1', { name: 'x' });
    expect(tokenRequests).toBe(1);
    for (const c of dataCalls()) expect(c.headers.authorization).toBe('Bearer tok-1');
  });

  it('surfaces a readable error when Google rejects the credentials', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }), { status: 400 })));
    await expect(createSheetsDriver().list('Products')).rejects.toThrow('Google auth failed (400): Invalid JWT Signature.');
  });

  it('surfaces a readable error from the Sheets API (e.g. sheet not shared with the robot)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (i: string | URL | Request) =>
      String(i).includes('oauth2')
        ? new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }), { status: 200 })
        : new Response(JSON.stringify({ error: { message: 'The caller does not have permission' } }), { status: 403 }),
    ));
    await expect(createSheetsDriver().list('Products')).rejects.toThrow('Google Sheets GET failed (403): The caller does not have permission');
  });
});

describe('reading and writing', () => {
  it('lists rows as objects keyed by the header row', async () => {
    expect(await createSheetsDriver().list('Products')).toEqual([
      { id: 'p1', name: 'Ellis', price: '2890', sort: '1' },
      { id: 'p2', name: 'Soleil', price: '3990', sort: '0' },
    ]);
    expect(dataCalls()[0].url).toBe('https://sheets.googleapis.com/v4/spreadsheets/sheet123/values/Products');
  });

  it('fills missing trailing cells with empty strings', async () => {
    sheet.Products.push(['p3', 'Short']);
    const rows = await createSheetsDriver().list('Products');
    expect(rows[2]).toEqual({ id: 'p3', name: 'Short', price: '', sort: '' });
  });

  it('appends a row in header order with RAW input (no formulas)', async () => {
    await createSheetsDriver().append('Products', { name: '=1+1', id: 'p9', price: '10', sort: '' });
    const c = dataCalls().find((x) => x.method === 'POST')!;
    expect(c.url).toContain('/values/Products!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS');
    expect(JSON.parse(c.body!)).toEqual({ values: [['p9', '=1+1', '10', '']] });
  });

  it('updates the matching row in place, keeping untouched columns', async () => {
    expect(await createSheetsDriver().update('Products', 'id', 'p2', { price: '4200' })).toBe(true);
    const c = dataCalls().find((x) => x.method === 'PUT')!;
    expect(decodeURIComponent(c.url)).toContain('/values/Products!A3:D3?valueInputOption=RAW');
    expect(JSON.parse(c.body!)).toEqual({ values: [['p2', 'Soleil', '4200', '0']] });
  });

  it('returns false and writes nothing when the key is not found', async () => {
    expect(await createSheetsDriver().update('Products', 'id', 'nope', { price: '1' })).toBe(false);
    expect(dataCalls().filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('updateMany sends one batch request for all matched rows', async () => {
    const n = await createSheetsDriver().updateMany('Products', 'id', { p1: { sort: '0' }, p2: { sort: '1' }, ghost: { sort: '9' } });
    expect(n).toBe(2);
    const writes = dataCalls().filter((c) => c.method === 'POST');
    expect(writes).toHaveLength(1);
    expect(writes[0].url).toContain('/values:batchUpdate');
    expect(JSON.parse(writes[0].body!)).toEqual({
      valueInputOption: 'RAW',
      data: [
        { range: 'Products!A2:D2', values: [['p1', 'Ellis', '2890', '0']] },
        { range: 'Products!A3:D3', values: [['p2', 'Soleil', '3990', '1']] },
      ],
    });
  });

  it('adds a missing schema column to the header row once, at the end', async () => {
    sheet.Products = [['id', 'name', 'price'], ['p1', 'Ellis', '2890']];
    const rows = await createSheetsDriver().list('Products');
    const c = dataCalls().find((x) => x.method === 'PUT')!;
    expect(decodeURIComponent(c.url)).toContain('/values/Products!A1?valueInputOption=RAW');
    expect(JSON.parse(c.body!)).toEqual({ values: [['id', 'name', 'price', 'sort']] });
    expect(rows[0]).toEqual({ id: 'p1', name: 'Ellis', price: '2890', sort: '' });
  });
});
