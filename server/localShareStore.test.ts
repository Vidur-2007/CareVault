// @vitest-environment node
// The local file share store (SHARE_STORE=local): its behaviour, what its file holds, the store
// the server chooses, and the real share routes running on it.
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, shareStoreFromEnv } from './index.ts';
import { envSetting } from './share.ts';
import { createLocalShareStore, DEFAULT_LOCAL_SHARE_PATH } from './localShareStore.ts';

let dir: string;
let path: string;
let clock: Date;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'carevault-shares-'));
  path = join(dir, 'nested', 'shares.json');
  clock = new Date('2026-11-30T10:00:00.000Z');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const row = (expires: string) => ({ ciphertext: 'c1pher', iv: 'iv', expires_at: expires, revoke_token_hash: 'ab'.repeat(32) });

describe('the local share store', () => {
  it('creates, reads and revokes, and keeps links across restarts', async () => {
    const store = createLocalShareStore(path, () => clock);
    const id = await store.create(row('2026-12-01T10:00:00.000Z'));
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await store.get(id)).toMatchObject({ id, ciphertext: 'c1pher', revoked: false });
    // A new process reading the same file sees the same link.
    const restarted = createLocalShareStore(path, () => clock);
    await restarted.revoke(id);
    // Revoked: the whole link is gone from the file at once, not only when it expires.
    expect(await store.get(id)).toBeNull();
    expect(readFileSync(path, 'utf8')).not.toContain('c1pher');
    expect(await store.get('missing')).toBeNull();
    const once = await store.create({ ...row('2026-12-01T10:00:00.000Z'), once: true });
    expect(await store.markOpened!(once, '2026-11-30T10:05:00.000Z', true)).toBe('marked');
    expect(await store.get(once)).toMatchObject({ ciphertext: '', iv: '', opened_at: '2026-11-30T10:05:00.000Z' });
    await store.revoke('missing');
    expect(await store.ping()).toBe(true);
  });

  it('holds only ciphertext, in a file only its owner can read', async () => {
    const store = createLocalShareStore(path, () => clock);
    await store.create(row('2026-12-01T10:00:00.000Z'));
    expect(Object.keys(JSON.parse(readFileSync(path, 'utf8'))[0]).sort()).toEqual(['ciphertext', 'expires_at', 'id', 'iv', 'once', 'opened_at', 'revoke_token_hash', 'revoked']);
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('drops expired links when a new one is made', async () => {
    const store = createLocalShareStore(path, () => clock);
    const old = await store.create(row('2026-11-30T11:00:00.000Z'));
    clock = new Date('2026-11-30T12:00:00.000Z');
    await store.create(row('2026-12-01T10:00:00.000Z'));
    expect(await store.get(old)).toBeNull();
  });

  it('deletes expired links when asked, and at each health check', async () => {
    const store = createLocalShareStore(path, () => clock);
    const ended = await store.create(row('2026-11-30T10:30:00.000Z'));
    const endsLater = await store.create(row('2026-11-30T11:00:00.000Z'));
    const open = await store.create(row('2026-12-01T10:00:00.000Z'));
    // As in Supabase: where expires_at < before.
    await store.prune!('2026-11-30T10:30:00.000Z');
    expect(await store.get(ended)).not.toBeNull();
    await store.prune!('2026-11-30T10:30:00.001Z');
    expect(await store.get(ended)).toBeNull();
    expect(await store.get(endsLater)).not.toBeNull();
    clock = new Date('2026-11-30T11:00:01.000Z');
    expect(await store.ping()).toBe(true);
    expect(await store.get(endsLater)).toBeNull();
    expect(JSON.parse(readFileSync(path, 'utf8')).map((r: { id: string }) => r.id)).toEqual([open]);
  });

  it('an unreadable file starts empty; an unwritable place fails ping', async () => {
    writeFileSync(join(dir, 'bad.json'), 'not json');
    expect(await createLocalShareStore(join(dir, 'bad.json')).get('x')).toBeNull();
    writeFileSync(join(dir, 'object.json'), '{"a":1}');
    expect(await createLocalShareStore(join(dir, 'object.json')).get('x')).toBeNull();
    // A path below a file cannot be created.
    expect(await createLocalShareStore(join(dir, 'bad.json', 'shares.json')).ping()).toBe(false);
  });
});

describe('which store the server uses', () => {
  it('Supabase when set up, else the local store when asked, else none', () => {
    expect(shareStoreFromEnv({}).kind).toBeNull();
    expect(shareStoreFromEnv({ SHARE_STORE: 'local', SHARE_STORE_PATH: path }).kind).toBe('local');
    expect(shareStoreFromEnv({ SHARE_STORE: 'local' }).store).not.toBeNull();
    expect(DEFAULT_LOCAL_SHARE_PATH).toBe('.carevault-local/shares.json');
    const both = shareStoreFromEnv({ SHARE_STORE: 'local', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' });
    expect(both.kind).toBe('supabase');
  });

  it('reads Supabase settings pasted with a stray space or quotes, and ignores blank ones', () => {
    expect(envSetting(' https://x.supabase.co ')).toBe('https://x.supabase.co');
    expect(envSetting('"k"')).toBe('k');
    expect(envSetting("'k'")).toBe('k');
    expect(shareStoreFromEnv({ SUPABASE_URL: ' https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: '"k"' }).kind).toBe('supabase');
    expect(shareStoreFromEnv({ SUPABASE_URL: '  ', SUPABASE_SERVICE_ROLE_KEY: 'k', SHARE_STORE: 'local' }).kind).toBe('local');
  });
});

describe('the share routes on the local store', () => {
  it('create, open, revoke, and the health check', async () => {
    const app = createApp({ extractor: null, shareStore: createLocalShareStore(path, () => clock), now: () => clock, rateLimit: 1000, staticRoot: null });
    const health = await (await app.request('/api/health')).json();
    expect(health).toMatchObject({ ok: true, shareStore: true });

    const created = await app.request('/api/share', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ciphertext: 'c1pher', iv: 'c29tZS1pdi0xMjM0', expiresAt: '2026-12-01T10:00:00.000Z' }),
    });
    expect(created.status).toBe(201);
    const { id, revokeToken } = (await created.json()) as { id: string; revokeToken: string };
    expect(await (await app.request(`/api/share/${id}`)).json()).toEqual({ ciphertext: 'c1pher', iv: 'c29tZS1pdi0xMjM0' });
    // The revoke token is stored only as a hash.
    expect(readFileSync(path, 'utf8')).not.toContain(revokeToken);

    expect((await app.request(`/api/share/${id}`, { method: 'DELETE', headers: { 'x-revoke-token': 'wrong' } })).status).toBe(403);
    expect((await app.request(`/api/share/${id}`, { method: 'DELETE', headers: { 'x-revoke-token': revokeToken } })).status).toBe(204);
    expect((await app.request(`/api/share/${id}`)).status).toBe(404);
  });

  it('an open-once link waits for View passport, and an expired link is deleted from the file', async () => {
    const app = createApp({ extractor: null, shareStore: createLocalShareStore(path, () => clock), now: () => clock, rateLimit: 1000, staticRoot: null });
    const created = await app.request('/api/share', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ciphertext: 'c1pher', iv: 'c29tZS1pdi0xMjM0', expiresAt: '2026-11-30T11:00:00.000Z', once: true }),
    });
    const { id } = (await created.json()) as { id: string };
    expect(await (await app.request(`/api/share/${id}`)).json()).toEqual({ once: true, expiresAt: '2026-11-30T11:00:00.000Z' });
    expect(await (await app.request(`/api/share/${id}`)).json()).toEqual({ once: true, expiresAt: '2026-11-30T11:00:00.000Z' });
    expect(await (await app.request(`/api/share/${id}/open`, { method: 'POST' })).json()).toEqual({ ciphertext: 'c1pher', iv: 'c29tZS1pdi0xMjM0' });
    expect(await (await app.request(`/api/share/${id}/open`, { method: 'POST' })).json()).toMatchObject({ reason: 'used' });
    clock = new Date('2026-11-30T11:30:00.000Z');
    expect((await app.request(`/api/share/${id}`)).status).toBe(404);
    expect(readFileSync(path, 'utf8')).not.toContain(id);
  });

  it('ten people pressing View passport at the same moment: one gets the passport, nine are told it was used', async () => {
    const app = createApp({ extractor: null, shareStore: createLocalShareStore(path, () => clock), now: () => clock, rateLimit: 1000, staticRoot: null });
    const created = await app.request('/api/share', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ciphertext: 'c1pher', iv: 'c29tZS1pdi0xMjM0', expiresAt: '2026-11-30T11:00:00.000Z', once: true }),
    });
    const { id } = (await created.json()) as { id: string };
    const opens = await Promise.all(Array.from({ length: 10 }, () => app.request(`/api/share/${id}/open`, { method: 'POST' })));
    expect(opens.map((r) => r.status).sort()).toEqual([200, ...Array(9).fill(410)]);
    expect(await opens.find((r) => r.status === 200)!.json()).toEqual({ ciphertext: 'c1pher', iv: 'c29tZS1pdi0xMjM0' });
    // The passport is gone from the file; only the empty row is left until it expires.
    expect(readFileSync(path, 'utf8')).not.toContain('c1pher');
  });
});
