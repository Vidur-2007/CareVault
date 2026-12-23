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
