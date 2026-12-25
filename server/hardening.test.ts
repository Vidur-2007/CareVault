// @vitest-environment node
// Security hardening of the server: what every API answer carries, how much it reads, whom it
// counts, and what the share store keeps. See docs/SECURITY.md.
import { describe, expect, it } from 'vitest';
import { createApp, type AppOptions } from './index.ts';
import { createLocalShareStore } from './localShareStore.ts';

const CODE = 'a-long-test-code';
const later = '2026-12-23T18:00:00.000Z';
const share = () => ({ ciphertext: 'Y2lwaGVydGV4dA', iv: 'aXZpdml2aXZpdml2', expiresAt: later });

async function setup(over: Partial<AppOptions> = {}) {
  const { mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const time = new Date('2026-12-23T10:00:00.000Z');
  const store = createLocalShareStore(join(mkdtempSync(join(tmpdir(), 'cv-hardening-')), 'shares.json'), () => time);
  const app = createApp({
    extractor: null, accessCode: CODE, shareStore: store, now: () => time, rateLimit: 1000, staticRoot: null, ...over,
  });
  const json = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json', 'x-access-code': CODE, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { app, store, json };
}

describe('every API answer', () => {
  it('is never kept by a browser or a proxy: answers, errors, and the new revoke token', async () => {
    const { app, json } = await setup();
    const made = await json('POST', '/api/share', share());
    expect(made.status).toBe(201);
    const { id, revokeToken } = (await made.json()) as { id: string; revokeToken: string };
    const answers = [
      made,
      await app.request('/api/health'),
      await app.request('/api/nothing'),
      await app.request('/api/share/not-an-id'),
      await json('POST', '/api/share', { nope: true }),
      await json('GET', `/api/share/${id}/status`, undefined, { 'x-revoke-token': 'wrong' }),
      await json('DELETE', `/api/share/${id}`, undefined, { 'x-revoke-token': revokeToken }),
      await json('POST', '/api/ask', { question: 'x' }),
      await json('POST', '/api/ai-session', { code: 'x' }),
    ];
    for (const answer of answers) expect(answer.headers.get('cache-control'), answer.url).toBe('no-store');
  });
});

describe('how much the server reads', () => {
  it('reads at most a small body for the AI access code, before checking it', async () => {
    const { app } = await setup({ aiSignInCode: 'family-demo-code-2026' });
    const signIn = (code: string) => app.request('/api/ai-session', {
      method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ code }),
    });
    expect((await signIn('x'.repeat(4096))).status).toBe(413);
    expect((await signIn('family-demo-code-2026')).status).toBe(200);
  });

  it('refuses a large body on any API route that has no limit of its own; reading a page keeps its 6 MB', async () => {
    const { app, json } = await setup();
    const big = 'x'.repeat(300 * 1024);
    for (const path of ['/api/share/00000000-0000-4000-8000-000000000001/open', '/api/ask/warm', '/api/nothing']) {
      const response = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: big });
      expect(response.status, path).toBe(413);
    }
    // Without a content-length header too: the stream is counted as it comes.
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } });
    const streamed = await app.request('/api/nothing', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    expect(streamed.status).toBe(413);
    const page = await json('POST', '/api/extract', { imageBase64: 'A'.repeat(1024 * 1024), mimeType: 'image/png' });
    expect(page.status).toBe(503); // no reader here, but not refused as too large
  });
});

describe('whom the limits count', () => {
  it('one IPv6 network (a /64, what one home or phone gets) counts as one caller', async () => {
    const { json } = await setup({ trustedProxies: 1 });
    const make = (ip: string) => json('POST', '/api/share', share(), { 'x-forwarded-for': ip });
    // Twenty links a day per caller; a new address in the same /64 for each is still the same caller.
    for (let i = 1; i <= 20; i += 1) expect((await make(`2001:db8:1:2:${i.toString(16)}::1`)).status).toBe(201);
    expect((await make('2001:db8:1:2:ffff:ffff:ffff:ffff')).status).toBe(429);
    expect((await make('2001:0db8:0001:0002::abcd')).status).toBe(429);
    expect((await make('2001:db8:1:3::1')).status).toBe(201);
  });

  it('an IPv4 address written as IPv6 is the same caller', async () => {
    const { app } = await setup({ trustedProxies: 1, rateLimit: 2 });
    const from = (ip: string) => app.request('/api/health', { headers: { 'x-forwarded-for': ip } });
    expect((await from('203.0.113.7')).status).toBe(200);
    expect((await from('::ffff:203.0.113.7')).status).toBe(200);
    expect((await from('203.0.113.7')).status).toBe(429);
  });
});

describe('callerKey', () => {
  it('keeps IPv4, and reduces IPv6 to its /64', async () => {
    const { callerKey } = await import('./index.ts');
    expect(callerKey('203.0.113.7')).toBe('203.0.113.7');
    expect(callerKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(callerKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(callerKey('[2001:DB8:0:0:1::1]')).toBe('2001:db8:0:0::/64');
    expect(callerKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    expect(callerKey('::1')).toBe('0:0:0:0::/64');
    expect(callerKey('::')).toBe('0:0:0:0::/64');
    expect(callerKey('64:ff9b::192.0.2.1')).toBe('64:ff9b:0:0::/64');
    expect(callerKey('2001:db8:aaaa:bbbb:cccc:dddd:eeee:ffff')).toBe('2001:db8:aaaa:bbbb::/64');
    expect(callerKey('unknown')).toBe('unknown');
  });
});

describe('making a link', () => {
  it('needs a JSON request, which another site cannot make a visitor\'s browser send without asking first', async () => {
    const { app, store } = await setup();
    const body = JSON.stringify(share());
    // A form or a plain fetch from another site can send text/plain with no CORS preflight.
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', '']) {
      const headers: Record<string, string> = type ? { 'content-type': type } : {};
      const response = await app.request('/api/share', { method: 'POST', headers, body });
      expect(response.status, type).toBe(415);
    }
    const ok = await app.request('/api/share', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body });
    expect(ok.status).toBe(201);
    expect(await store.ping()).toBe(true);
  });
});

describe('response headers', () => {
  it('no other site may load this server\'s answers or files into its own page', async () => {
    const { app } = await setup();
    for (const path of ['/api/health', '/api/nothing']) {
      expect((await app.request(path)).headers.get('cross-origin-resource-policy'), path).toBe('same-origin');
    }
  });
});

describe('the Supabase table (server/schema.sql)', () => {
  it('is closed to the public keys: row level security on, no policy, and no table rights for anon or authenticated', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '').toLowerCase();
    expect(sql).toMatch(/alter table shares enable row level security;/);
    expect(sql).not.toMatch(/create policy/);
    expect(sql).not.toMatch(/disable row level security/);
    expect(sql).toMatch(/revoke all on table shares from anon, authenticated;/);
    // No column for who made or opened a link.
    expect(sql).not.toMatch(/\b(ip|user_agent|email|name)\b/);
  });

  it('the usage counts are closed to the public keys too, and keep no address', async () => {
    const { readFileSync } = await import('node:fs');
    const sql = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '').toLowerCase();
    // The service role keeps the rights the server uses: without delete, turning a link off failed
    // with a 500 on the live site (permission denied for table shares).
    expect(sql).toMatch(/grant select, insert, update, delete on table shares to service_role;/);
    expect(sql).toMatch(/grant select, insert, update, delete on table usage_counts to service_role;/);
    expect(sql).toMatch(/grant select, insert, update, delete on table push_devices, push_marks, push_sender to service_role;/);
    expect(sql).toMatch(/alter table usage_counts enable row level security;/);
    expect(sql).toMatch(/revoke all on table usage_counts from anon, authenticated;/);
    expect(sql).toMatch(/revoke all on function usage_hit\(text, timestamptz\) from public, anon, authenticated;/);
  });
});

describe('every API route', () => {
  const ROUTES: [string, string][] = [
    ['POST', '/api/extract'], ['POST', '/api/ask'], ['POST', '/api/ask/general'], ['POST', '/api/share'], ['POST', '/api/ai-session'],
  ];
  const ai = {
    extractor: async () => ({ documentType: 'other', documentDate: null, prescriberName: null, rawText: 'x', lines: [] }),
    answerer: async () => ({ answer: 'x', usedRecordIds: [] }),
    general: { model: 'gemini', answer: async () => ({ answer: 'x', sources: ['NHS'] }) },
    aiSignInCode: 'another-long-code',
  } satisfies Partial<AppOptions>;

  it('refuses a body that is not JSON, or not in its schema, with a short message and nothing else', async () => {
    const { app } = await setup(ai);
    for (const [method, path] of ROUTES) {
      for (const body of ['not json', JSON.stringify({ unexpected: true }), JSON.stringify([1, 2, 3])]) {
        const response = await app.request(path, { method, headers: { 'content-type': 'application/json', 'x-access-code': CODE, origin: 'http://localhost' }, body });
        expect([400, 401, 415]).toContain(response.status);
        const answer = (await response.json()) as Record<string, unknown>;
        expect(Object.keys(answer).every((k) => ['error', 'reason', 'code'].includes(k))).toBe(true);
        expect(JSON.stringify(answer)).not.toMatch(/at \S+:\d+|Error:|stack|zod/i);
      }
    }
  });

  it('refuses a body larger than its limit before reading it', async () => {
    const { app } = await setup(ai);
    const big = 'x'.repeat(10 * 1024 * 1024); // above every limit, reading a page's 6 MB (as base64) included
    for (const [method, path] of ROUTES) {
      const response = await app.request(path, { method, headers: { 'content-type': 'application/json', 'x-access-code': CODE, 'content-length': String(big.length) }, body: big });
      expect([path, response.status]).toEqual([path, 413]);
    }
  });

  it('a failure inside a route answers 500 with one fixed sentence: no stack trace and no message from the error', async () => {
    const { app } = await setup({ ...ai, extractor: async () => { throw new TypeError('secret detail at /srv/app/server/extract.ts:12'); } });
    const response = await app.request('/api/extract', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': CODE },
      body: JSON.stringify({ imageBase64: Buffer.from([0xff, 0xd8, 0xff]).toString('base64'), mimeType: 'image/jpeg' }),
    });
    expect(response.status).toBeGreaterThanOrEqual(500);
    const text = await response.text();
    expect(text).not.toContain('secret detail');
    expect(text).not.toMatch(/extract\.ts|\bat\b \S+:\d+/);

    const broken = await setup({ shareStore: { ...(await setup()).store, create: async () => { throw new Error('connection string postgres://user:pw@db'); } } });
    const failed = await broken.json('POST', '/api/share', share());
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: 'Something went wrong on the server.' });
  });
});

