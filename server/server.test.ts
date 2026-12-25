// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE_BYTES, SYSTEM_INSTRUCTION, userPrompt } from './extract.ts';
import { createApp, isPageAddress, limitsFromEnv, type AppOptions } from './index.ts';
import { createSupabaseShareStore, hashToken, MAX_CIPHERTEXT_CHARS, SHARES_PER_CALLER_PER_DAY, type ShareRow, type ShareStore, type SupabaseLike } from './share.ts';

/** A stand-in for the Supabase client: just the query shapes share.ts uses, over an array. */
function fakeSupabase(rows: ShareRow[] = [], { tracking = true, deletable = true } = {}) {
  let failing = false;
  // A table whose rights were taken from the service role, as on the live site: Postgres's 42501.
  const refused = () => (deletable ? null : { code: '42501', message: 'permission denied for table shares' });
  // A table made before open-once links has no once or opened_at column.
  const missing = (columns = '') => (!tracking && /\b(once|opened_at)\b/.test(columns) ? { code: '42703', message: 'column shares.once does not exist' } : null);
  let nextId = 0;
  const uuid = () => `00000000-0000-4000-8000-${String((nextId += 1)).padStart(12, '0')}`;
  const error = () => (failing ? { message: 'database is down' } : null);

  const client = {
    from(table: string) {
      expect(table).toBe('shares');
      return {
        insert(row: Omit<ShareRow, 'id' | 'revoked'>) {
          return {
            select: () => ({
              single: async () => {
                if (failing) return { data: null, error: error() };
                if (missing(Object.keys(row).join(' '))) return { data: null, error: missing(Object.keys(row).join(' ')) };
                const stored = { ...row, id: uuid(), revoked: false, ...(tracking ? { once: row.once ?? false, opened_at: null } : {}) };
                rows.push(stored);
                return { data: { id: stored.id }, error: null };
              },
            }),
          };
        },
        select(columns = '') {
          return {
            eq: (_column: string, id: string) => ({
              maybeSingle: async () => {
                const row = failing || missing(columns) ? null : (rows.find((r) => r.id === id) ?? null);
                // Only the columns asked for, as Supabase answers.
                const picked = row && Object.fromEntries(columns.split(',').map((c) => c.trim()).filter((c) => c in row).map((c) => [c, row[c as keyof ShareRow]]));
                return { data: picked, error: error() ?? missing(columns) };
              },
            }),
            limit: async () => ({ data: failing || missing(columns) ? null : rows.slice(0, 1), error: error() ?? missing(columns) }),
          };
        },
        delete() {
          return {
            lt: async (column: string, before: string) => {
              expect(column).toBe('expires_at');
              if (refused()) return { error: refused() };
              if (!failing) for (let i = rows.length - 1; i >= 0; i -= 1) if (rows[i].expires_at < before) rows.splice(i, 1);
              return { error: error() };
            },
            // Revoking deletes the row.
            eq: async (column: string, id: string) => {
              expect(column).toBe('id');
              if (refused()) return { error: refused() };
              if (!failing) for (let i = rows.length - 1; i >= 0; i -= 1) if (rows[i].id === id) rows.splice(i, 1);
              return { error: error() };
            },
          };
        },
        update(patch: Partial<ShareRow>) {
          return {
            // Awaited directly (revoke), or narrowed with .is(column, null).select() (the first opening).
            eq: (_column: string, id: string) => {
              const apply = (when: (row: ShareRow) => boolean) => {
                const row = rows.find((r) => r.id === id);
                if (failing || !row || !when(row)) return [];
                Object.assign(row, patch);
                return [{ id }];
              };
              return {
                then: (resolve: (v: { error: unknown }) => void) => { apply(() => true); resolve({ error: error() }); },
                is: (column: keyof ShareRow, value: null) => ({
                  select: async () => ({ data: apply((row) => (row[column] ?? null) === value), error: error() }),
                }),
              };
            },
          };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseLike, rows, fail: (value: boolean) => (failing = value) };
}

const CODE = 'a-long-test-code';

function setup(over: Partial<AppOptions> = {}, tracking = true, wrap: (store: ShareStore) => ShareStore = (s) => s, deletable = true) {
  const db = fakeSupabase([], { tracking, deletable });
  let time = new Date('2026-11-14T10:00:00.000Z');
  const app = createApp({
    extractor: null,
    accessCode: CODE,
    shareStore: wrap(createSupabaseShareStore(db.client, () => time.getTime())),
    now: () => time,
    rateLimit: 1000,
    staticRoot: null,
    ...over,
  });
  const json = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json', 'x-access-code': CODE, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { app, db, json, setTime: (iso: string) => (time = new Date(iso)) };
}

const share = (expiresAt = '2026-11-14T18:00:00.000Z') => ({ ciphertext: 'Y2lwaGVydGV4dA', iv: 'aXZpdml2aXZpdml2', expiresAt });

describe('share routes', () => {
  it('each visitor can make at most the daily number of links, counted by the address the trusted proxy saw', async () => {
    const { json } = setup({ trustedProxies: 1 });
    const make = (ip: string) => json('POST', '/api/share', share(), { 'x-forwarded-for': ip });
    for (let i = 0; i < SHARES_PER_CALLER_PER_DAY; i += 1) expect((await make('1.1.1.1')).status).toBe(201);
    const over = await make('1.1.1.1');
    expect(over.status).toBe(429);
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await make('2.2.2.2')).status).toBe(201);
  });

  it('create stores ciphertext and a hash of the revoke token, never the token', async () => {
    const { json, db } = setup();
    const response = await json('POST', '/api/share', share());
    expect(response.status).toBe(201);
    const body = (await response.json()) as { id: string; revokeToken: string; expiresAt: string };
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.revokeToken.length).toBeGreaterThanOrEqual(40);
    expect(body.expiresAt).toBe('2026-11-14T18:00:00.000Z');
    expect(db.rows).toEqual([
      { id: body.id, ciphertext: 'Y2lwaGVydGV4dA', iv: 'aXZpdml2aXZpdml2', expires_at: '2026-11-14T18:00:00.000Z', revoke_token_hash: hashToken(body.revokeToken), revoked: false, once: false, opened_at: null },
    ]);
    expect(JSON.stringify(db.rows)).not.toContain(body.revokeToken);
  });

  it('records when a link is first opened; only the phone with the revoke token can see it', async () => {
    const { json, db, setTime } = setup();
    const { id, revokeToken } = (await (await json('POST', '/api/share', share())).json()) as { id: string; revokeToken: string };
    const status = async (token = revokeToken) => json('GET', `/api/share/${id}/status`, undefined, { 'x-revoke-token': token });
    expect(await (await status()).json()).toEqual({ openedAt: null, once: false, tracked: true });
    setTime('2026-11-14T11:15:00.000Z');
    expect((await json('GET', `/api/share/${id}`)).status).toBe(200);
    setTime('2026-11-14T12:00:00.000Z');
    expect((await json('GET', `/api/share/${id}`)).status).toBe(200); // opens again; the first time is kept
    expect(await (await status()).json()).toEqual({ openedAt: '2026-11-14T11:15:00.000Z', once: false, tracked: true });
    expect((await status('wrong')).status).toBe(403);
    expect((await json('GET', `/api/share/${id}/status`)).status).toBe(403);
    // Only the time: no address, no browser.
    expect(Object.keys(db.rows[0]).sort()).toEqual(['ciphertext', 'expires_at', 'id', 'iv', 'once', 'opened_at', 'revoke_token_hash', 'revoked']);
  });

  it('an open-once link opens for the first person who presses View passport only', async () => {
    const { json, setTime } = setup();
    const created = await json('POST', '/api/share', { ...share(), once: true });
    expect(created.status).toBe(201);
    const { id, revokeToken, once } = (await created.json()) as { id: string; revokeToken: string; once: boolean };
    expect(once).toBe(true);
    const status = async () => (await json('GET', `/api/share/${id}/status`, undefined, { 'x-revoke-token': revokeToken })).json();
    // Link previews (chat apps fetch the link) and loading the page only GET: they get no passport and use nothing up.
    for (let i = 0; i < 3; i += 1) {
      const looked = await json('GET', `/api/share/${id}`);
      expect(looked.status).toBe(200);
      expect(looked.headers.get('cache-control')).toBe('no-store');
      expect(await looked.json()).toEqual({ once: true, expiresAt: '2026-11-14T18:00:00.000Z' });
    }
    expect(await status()).toMatchObject({ once: true, openedAt: null });
    // Two people pressing View passport at once: one gets in.
    setTime('2026-11-14T10:20:00.000Z');
    const [first, second] = await Promise.all([json('POST', `/api/share/${id}/open`), json('POST', `/api/share/${id}/open`)]);
    expect([first.status, second.status].sort()).toEqual([200, 410]);
    const opened = first.status === 200 ? first : second;
    expect(opened.headers.get('cache-control')).toBe('no-store');
    expect(await opened.json()).toEqual({ ciphertext: 'Y2lwaGVydGV4dA', iv: 'aXZpdml2aXZpdml2' });
    for (const method of ['POST', 'GET']) {
      const again = await json(method, method === 'POST' ? `/api/share/${id}/open` : `/api/share/${id}`);
      expect(again.status).toBe(410);
      expect(await again.json()).toEqual({ error: 'This link could be opened only once, and it has been opened.', reason: 'used' });
    }
    expect(await status()).toMatchObject({ once: true, openedAt: '2026-11-14T10:20:00.000Z' });
  });

  it('ten people pressing View passport at the same moment on an open-once link: exactly one gets in', async () => {
    const { json, db } = setup();
    const { id } = (await (await json('POST', '/api/share', { ...share(), once: true })).json()) as { id: string };
    const opens = await Promise.all(Array.from({ length: 10 }, () => json('POST', `/api/share/${id}/open`)));
    expect(opens.map((r) => r.status).sort()).toEqual([200, ...Array(9).fill(410)]);
    // The one update that found opened_at empty deleted the passport from the row.
    expect(db.rows.find((r) => r.id === id)).toMatchObject({ ciphertext: '', iv: '' });
  });

  it('View passport on an ordinary link opens it as often as needed and records the first time', async () => {
    const { json, setTime } = setup();
    const { id, revokeToken } = (await (await json('POST', '/api/share', share())).json()) as { id: string; revokeToken: string };
    setTime('2026-11-14T10:05:00.000Z');
    for (let i = 0; i < 2; i += 1) {
      const opened = await json('POST', `/api/share/${id}/open`);
      expect(opened.status).toBe(200);
      expect(await opened.json()).toEqual({ ciphertext: 'Y2lwaGVydGV4dA', iv: 'aXZpdml2aXZpdml2' });
      setTime('2026-11-14T10:07:00.000Z');
    }
    expect(await (await json('GET', `/api/share/${id}/status`, undefined, { 'x-revoke-token': revokeToken })).json()).toMatchObject({ openedAt: '2026-11-14T10:05:00.000Z' });
  });

  it('View passport says why a link no longer opens: unknown, revoked (deleted) or expired', async () => {
    const { json, setTime } = setup();
    expect((await json('POST', '/api/share/00000000-0000-4000-8000-999999999999/open')).status).toBe(404);
    expect((await json('POST', '/api/share/not-a-uuid/open')).status).toBe(404);
    const { id, revokeToken } = (await (await json('POST', '/api/share', { ...share(), once: true })).json()) as { id: string; revokeToken: string };
    const later = (await (await json('POST', '/api/share', { ...share(), once: true })).json()) as { id: string };
    await json('DELETE', `/api/share/${id}`, undefined, { 'x-revoke-token': revokeToken });
    // A revoked link is deleted from the store: it is not found, and the message says it may have been revoked.
    const revoked = await json('POST', `/api/share/${id}/open`);
    expect(revoked.status).toBe(404);
    expect(await revoked.json()).toEqual({ error: 'This link does not exist, was revoked, or has expired.' });
    expect((await json('GET', `/api/share/${id}`)).status).toBe(404);
    setTime('2026-11-14T18:00:00.000Z');
    const expired = await json('POST', `/api/share/${later.id}/open`);
    expect(expired.status).toBe(410);
    expect(await expired.json()).toMatchObject({ reason: 'expired' });
  });

  it('a table the server may not delete from (the live 500): turning a link off empties it instead, health says so, and only the code is logged', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { app, db, json } = setup({}, true, (s) => s, false);
    expect(await (await app.request('/api/health')).json()).toMatchObject({ shareStore: true, shareRevoke: false });
    const { id, revokeToken } = (await (await json('POST', '/api/share', share())).json()) as { id: string; revokeToken: string };
    const off = await json('DELETE', `/api/share/${id}`, undefined, { 'x-revoke-token': revokeToken });
    expect(off.status).toBe(204);
    // The passport is gone and the link no longer opens, even though the row could not be deleted.
    expect(db.rows[0]).toMatchObject({ id, ciphertext: '', iv: '', revoked: true });
    expect((await json('GET', `/api/share/${id}`)).status).toBe(410);
    expect(errors.mock.calls.map((c) => c.join(' '))).toEqual(['Share store: a link could not be deleted (42501); it was emptied instead.']);
    errors.mockRestore();
  });

  it('a link the store can neither delete nor empty: the server says the store refused, not a generic failure', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { json } = setup({}, true, (s) => ({ ...s, revoke: async () => { throw Object.assign(new Error('x'), { code: '42501' }); } }));
    const { id, revokeToken } = (await (await json('POST', '/api/share', share())).json()) as { id: string; revokeToken: string };
    const off = await json('DELETE', `/api/share/${id}`, undefined, { 'x-revoke-token': revokeToken });
    expect(off.status).toBe(500);
    expect(await off.json()).toEqual({ error: 'The share store refused to turn this link off.', reason: 'store_refused' });
    expect(errors.mock.calls.map((c) => c.join(' '))).toEqual(['Share store: a link could not be turned off (42501).']);
    errors.mockRestore();
  });

  it('a table made before open-once links: ordinary links still work, open-once is refused and health says so', async () => {
    const { json, app } = setup({}, false);
    expect(await (await app.request('/api/health')).json()).toMatchObject({ shareOpenOnce: false });
    const refused = await json('POST', '/api/share', { ...share(), once: true });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: 'once_unavailable' });
    const { id, revokeToken } = (await (await json('POST', '/api/share', share())).json()) as { id: string; revokeToken: string };
    expect((await json('GET', `/api/share/${id}`)).status).toBe(200);
    expect((await json('GET', `/api/share/${id}`)).status).toBe(200);
    expect(await (await json('GET', `/api/share/${id}/status`, undefined, { 'x-revoke-token': revokeToken })).json()).toEqual({ openedAt: null, once: false, tracked: false });
  });

  it('an open-once link stays open-once when the database was briefly unreachable at start', async () => {
    const db = fakeSupabase();
    const time = new Date('2026-11-14T10:00:00.000Z');
    const app = (store = createSupabaseShareStore(db.client, () => time.getTime())) =>
      createApp({ extractor: null, shareStore: store, now: () => time, rateLimit: 1000, staticRoot: null });
    const made = await app().request('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...share(), once: true }) });
    const { id } = (await made.json()) as { id: string };
    // A restart, and the first request finds the database waking up.
    const restarted = app();
    db.fail(true);
    expect((await restarted.request(`/api/share/${id}`)).status).toBe(500);
    db.fail(false);
    // Once it answers again, the link is still one that opens once: no passport until View passport, then never again.
    expect(await (await restarted.request(`/api/share/${id}`)).json()).toEqual({ once: true, expiresAt: '2026-11-14T18:00:00.000Z' });
    expect((await restarted.request(`/api/share/${id}/open`, { method: 'POST' })).status).toBe(200);
    expect((await restarted.request(`/api/share/${id}/open`, { method: 'POST' })).status).toBe(410);
    expect((await restarted.request(`/api/share/${id}`)).status).toBe(410);
  });

  it('a link lasts at least ten minutes', async () => {
    const { json } = setup();
    expect((await json('POST', '/api/share', share('2026-11-14T10:05:00.000Z'))).status).toBe(400);
    expect((await json('POST', '/api/share', share('2026-11-14T10:10:00.000Z'))).status).toBe(201);
  });

  it('fetch returns the ciphertext and iv', async () => {
    const { json } = setup();
    const { id } = (await (await json('POST', '/api/share', share())).json()) as { id: string };
    const response = await json('GET', `/api/share/${id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ ciphertext: 'Y2lwaGVydGV4dA', iv: 'aXZpdml2aXZpdml2' });
  });

  it('an expired share gives 410', async () => {
    const { json, setTime } = setup();
    const { id } = (await (await json('POST', '/api/share', share())).json()) as { id: string };
    setTime('2026-11-14T18:00:00.000Z');
    const response = await json('GET', `/api/share/${id}`);
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ reason: 'expired' });
  });

  it('a revoked share is deleted at once, and revoking twice is harmless (the app takes 404 as done)', async () => {
    const { json, db } = setup();
    const { id, revokeToken } = (await (await json('POST', '/api/share', share())).json()) as { id: string; revokeToken: string };
    expect((await json('DELETE', `/api/share/${id}`, undefined, { 'x-revoke-token': revokeToken })).status).toBe(204);
    expect(db.rows.find((r) => r.id === id)).toBeUndefined();
    expect((await json('GET', `/api/share/${id}`)).status).toBe(404);
    expect((await json('DELETE', `/api/share/${id}`, undefined, { 'x-revoke-token': revokeToken })).status).toBe(404);
  });

  it('a revoked link, and an open-once link once opened, keep no passport on the server', async () => {
    const { json, db } = setup();
    const revoked = (await (await json('POST', '/api/share', share())).json()) as { id: string; revokeToken: string };
    const once = (await (await json('POST', '/api/share', { ...share(), once: true })).json()) as { id: string };
    const ordinary = (await (await json('POST', '/api/share', share())).json()) as { id: string };
    await json('DELETE', `/api/share/${revoked.id}`, undefined, { 'x-revoke-token': revoked.revokeToken });
    expect(await (await json('POST', `/api/share/${once.id}/open`)).json()).toEqual({ ciphertext: 'Y2lwaGVydGV4dA', iv: 'aXZpdml2aXZpdml2' });
    expect((await json('POST', `/api/share/${ordinary.id}/open`)).status).toBe(200);
    const row = (id: string) => db.rows.find((r) => r.id === id)!;
    expect(db.rows.find((r) => r.id === revoked.id)).toBeUndefined();
    expect(row(once.id)).toMatchObject({ ciphertext: '', iv: '', opened_at: '2026-11-14T10:00:00.000Z' });
    // An ordinary link opens as often as needed until it expires.
    expect(row(ordinary.id)).toMatchObject({ ciphertext: 'Y2lwaGVydGV4dA' });
    expect((await json('POST', `/api/share/${ordinary.id}/open`)).status).toBe(200);
  });

  it('a wrong or missing revoke token gives 403 and revokes nothing', async () => {
    const { json, db } = setup();
    const { id } = (await (await json('POST', '/api/share', share())).json()) as { id: string };
    expect((await json('DELETE', `/api/share/${id}`, undefined, { 'x-revoke-token': 'wrong' })).status).toBe(403);
    expect((await json('DELETE', `/api/share/${id}`)).status).toBe(403);
    expect(db.rows[0].revoked).toBe(false);
    expect((await json('GET', `/api/share/${id}`)).status).toBe(200);
  });

  it('unknown or malformed ids give 404', async () => {
    const { json } = setup();
    expect((await json('GET', '/api/share/00000000-0000-4000-8000-999999999999')).status).toBe(404);
    expect((await json('GET', "/api/share/1' or '1'='1")).status).toBe(404);
    expect((await json('DELETE', '/api/share/not-a-uuid', undefined, { 'x-revoke-token': 'x' })).status).toBe(404);
    expect((await json('DELETE', '/api/share/00000000-0000-4000-8000-999999999999', undefined, { 'x-revoke-token': 'x' })).status).toBe(404);
  });

  it('caps the expiry at one day and rejects one in the past', async () => {
    const { json, db } = setup();
    // An app from before the one-day limit may still ask for three or seven days: it gets one.
    for (const asked of ['2026-11-21T10:00:00.000Z', '2026-11-17T10:00:00.000Z', '2027-01-01T00:00:00.000Z']) {
      const response = await json('POST', '/api/share', share(asked));
      expect(response.status).toBe(201);
      expect(((await response.json()) as { expiresAt: string }).expiresAt).toBe('2026-11-15T10:00:00.000Z');
    }
    expect(db.rows.map((r) => r.expires_at)).toEqual(Array(3).fill('2026-11-15T10:00:00.000Z'));
    expect(((await (await json('POST', '/api/share', share('2026-11-15T10:00:00.000Z'))).json()) as { expiresAt: string }).expiresAt).toBe('2026-11-15T10:00:00.000Z');
    expect((await json('POST', '/api/share', share('2026-11-14T09:59:59.000Z'))).status).toBe(400);
  });

  it('rejects invalid bodies and ciphertext over 200 KB', async () => {
    const { json, app, db } = setup();
    expect((await json('POST', '/api/share', { ciphertext: 'abc' })).status).toBe(400);
    expect((await json('POST', '/api/share', { ...share(), ciphertext: 'not base64url!' })).status).toBe(400);
    expect((await json('POST', '/api/share', { ...share(), expiresAt: 'tomorrow' })).status).toBe(400);
    expect((await app.request('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'not json' })).status).toBe(400);
    expect((await json('POST', '/api/share', { ...share(), ciphertext: 'A'.repeat(MAX_CIPHERTEXT_CHARS + 1) })).status).toBe(413);
    expect((await json('POST', '/api/share', { ...share(), ciphertext: 'A'.repeat(MAX_CIPHERTEXT_CHARS) })).status).toBe(201);
    expect(db.rows).toHaveLength(1);
  });

  it('deletes passports once they expired when a new link is made', async () => {
    const { json, db, setTime } = setup();
    const { id } = (await (await json('POST', '/api/share', share())).json()) as { id: string };
    setTime('2026-11-14T18:00:00.000Z');
    await json('POST', '/api/share', share('2026-11-14T20:00:00.000Z'));
    expect(db.rows.map((r) => r.id)).toContain(id); // expires_at < now only: this one ends exactly now
    setTime('2026-11-14T18:00:01.000Z');
    await json('POST', '/api/share', share('2026-11-14T20:00:00.000Z'));
    expect(db.rows.map((r) => r.id)).not.toContain(id);
    expect(db.rows).toHaveLength(2);
  });

  it('deletes expired passports on its own, at most every ten minutes, with nobody making links', async () => {
    const { json, db, app, setTime } = setup();
    const { id } = (await (await json('POST', '/api/share', share('2026-11-14T10:30:00.000Z'))).json()) as { id: string };
    // Someone opens a link after it ended: the row is deleted then and there, and the link is not found.
    setTime('2026-11-14T10:31:00.000Z');
    const response = await json('GET', `/api/share/${id}`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'This link does not exist, was revoked, or has expired.' });
    expect(db.rows).toHaveLength(0);

    // A health check sweeps too, with no share request at all.
    const second = (await (await json('POST', '/api/share', share('2026-11-14T10:45:00.000Z'))).json()) as { id: string };
    await json('POST', '/api/share', share('2026-11-14T10:50:00.000Z'));
    setTime('2026-11-14T10:46:00.000Z');
    expect((await app.request('/api/health')).status).toBe(200);
    expect(db.rows.map((r) => r.id)).not.toContain(second.id);
    expect(db.rows).toHaveLength(1);
    // Not more often than every ten minutes.
    setTime('2026-11-14T10:51:00.000Z');
    await app.request('/api/health');
    expect(db.rows).toHaveLength(1);
    setTime('2026-11-14T10:57:00.000Z');
    await app.request('/api/health');
    expect(db.rows).toHaveLength(0);
  });

  it('a failed sweep never fails a new link', async () => {
    const { json } = setup({}, true, (store) => ({ ...store, prune: async () => { throw new Error('database is down'); } }));
    expect((await json('POST', '/api/share', share())).status).toBe(201);
  });

  it('stops making links at the daily limit', async () => {
    const { json } = setup({ sharesPerDay: 1 });
    expect((await json('POST', '/api/share', share())).status).toBe(201);
    expect((await json('POST', '/api/share', share())).status).toBe(429);
  });

  it('limits the links one caller makes in a day, with a plain message and when to try again', async () => {
    const { app, db, setTime } = setup({ sharesPerCallerPerDay: 2, trustedProxies: 1 });
    const make = (caller: string, body: unknown = share()) =>
      app.request('/api/share', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': caller }, body: JSON.stringify(body) });
    expect((await make('203.0.113.1')).status).toBe(201);
    // A refused request does not count.
    expect((await make('203.0.113.1', { ciphertext: 'abc' })).status).toBe(400);
    setTime('2026-11-14T13:00:00.000Z');
    expect((await make('203.0.113.1', share('2026-11-14T18:00:00.000Z'))).status).toBe(201);
    const refused = await make('203.0.113.1', share('2026-11-14T18:00:00.000Z'));
    expect(refused.status).toBe(429);
    // A day is a calendar day in UTC: 11 hours to midnight.
    expect(refused.headers.get('retry-after')).toBe(String(11 * 3600));
    expect(await refused.json()).toEqual({
      error: 'You have made a lot of links today. You can make more in 11 hours. Links you already made still work.', reason: 'caller_limit',
    });
    expect(db.rows).toHaveLength(2);
    // Someone else is not held back, and links already made still open.
    expect((await make('203.0.113.2', share('2026-11-14T18:00:00.000Z'))).status).toBe(201);
    expect((await app.request(`/api/share/${db.rows[0].id}`)).status).toBe(200);
    setTime('2026-11-14T23:59:30.000Z');
    const soon = await make('203.0.113.1', share('2026-11-15T12:00:00.000Z'));
    expect(soon.headers.get('retry-after')).toBe('30');
    expect(((await soon.json()) as { error: string }).error).toContain('in 1 minute.');
    setTime('2026-11-15T00:00:00.000Z');
    expect((await make('203.0.113.1', share('2026-11-15T12:00:00.000Z'))).status).toBe(201);
  });

  it('a caller may make 20 links a day by default', async () => {
    expect(SHARES_PER_CALLER_PER_DAY).toBe(20);
    const { json } = setup();
    for (let i = 0; i < 20; i += 1) expect((await json('POST', '/api/share', share())).status).toBe(201);
    expect((await json('POST', '/api/share', share())).status).toBe(429);
  });

  it('limits how many links one caller opens or checks in an hour', async () => {
    const { json } = setup({ shareOpensPerHour: 2 });
    const { id } = (await (await json('POST', '/api/share', share())).json()) as { id: string };
    expect((await json('GET', `/api/share/${id}`)).status).toBe(200);
    expect((await json('POST', `/api/share/${id}/open`)).status).toBe(200);
    const limited = await json('GET', `/api/share/${id}`);
    expect(limited.status).toBe(429);
    expect((await json('GET', `/api/share/${id}/status`, undefined, { 'x-revoke-token': 'guess' })).status).toBe(429);
  });

  it('answers 500 without detail when the database fails, and 503 when sharing is not set up', async () => {
    const { json, db } = setup();
    db.fail(true);
    const response = await json('POST', '/api/share', share());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('database is down');
    const none = createApp({ extractor: null, shareStore: null, staticRoot: null });
    expect((await none.request('/api/share/00000000-0000-4000-8000-000000000001')).status).toBe(503);
  });
});

describe('extract route', () => {
  it('the page goes into the user turn only; the system instruction is unchanged', () => {
    expect(userPrompt()).toBe('Transcribe this image into the fields.');
    expect(userPrompt(2)).toBe('Transcribe this image into the fields. It is page 2 of the document.');
    expect(SYSTEM_INSTRUCTION).toContain('Transcribe only what is printed or written in the image.');
    expect(SYSTEM_INSTRUCTION).not.toMatch(/page/i);
  });


  const image = { imageBase64: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString('base64'), mimeType: 'image/jpeg' };
  const answer = { documentType: 'other', documentDate: null, prescriberName: null, rawText: 'DOLO 650', lines: [] };

  it('passes the image to the extractor and returns its fields as a cloud candidate', async () => {
    const extractor = vi.fn(async () => answer);
    const { json } = setup({ extractor });
    const response = await json('POST', '/api/extract', image);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...answer, engine: 'cloud', needsCloud: false });
    expect(extractor).toHaveBeenCalledWith(image.imageBase64, 'image/jpeg');
    // The page of the document, when the image is one, goes with it.
    await json('POST', '/api/extract', { ...image, page: 3 });
    expect(extractor).toHaveBeenLastCalledWith(image.imageBase64, 'image/jpeg', 3);
  });

  it('validates the body and rejects images over 6 MB', async () => {
    const extractor = vi.fn(async () => answer);
    const { json } = setup({ extractor });
    expect((await json('POST', '/api/extract', { imageBase64: image.imageBase64 })).status).toBe(400);
    expect((await json('POST', '/api/extract', { ...image, mimeType: 'application/pdf' })).status).toBe(400);
    for (const page of [0, -1, 1.5, 501, '2']) expect((await json('POST', '/api/extract', { ...image, page })).status, String(page)).toBe(400);
    expect((await json('POST', '/api/extract', { ...image, imageBase64: '<script>' })).status).toBe(400);
    const tooBig = 'A'.repeat(Math.ceil(((MAX_IMAGE_BYTES + 3000) * 4) / 3));
    expect((await json('POST', '/api/extract', { ...image, imageBase64: tooBig })).status).toBe(413);
    expect((await json('POST', '/api/extract', { ...image, imageBase64: 'A'.repeat(MAX_IMAGE_BYTES * 2) })).status).toBe(413);
    expect(extractor).not.toHaveBeenCalled();
  });

  it('answers 502 without detail when the model fails or returns the wrong shape', async () => {
    const failing = setup({ extractor: async () => { throw new Error('quota exceeded for key AIza-secret'); } });
    const response = await failing.json('POST', '/api/extract', image);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('AIza');
    const wrong = setup({ extractor: async () => ({ lines: 'none' }) });
    expect((await wrong.json('POST', '/api/extract', image)).status).toBe(502);
  });

  it('answers 503 when no key is configured', async () => {
    const { json } = setup({ extractor: null });
    expect((await json('POST', '/api/extract', image)).status).toBe(503);
  });

  it('refuses a request without the access code, before anything is read', async () => {
    const extractor = vi.fn(async () => answer);
    const { json } = setup({ extractor });
    expect((await json('POST', '/api/extract', image, { 'x-access-code': '' })).status).toBe(401);
    expect((await json('POST', '/api/extract', image, { 'x-access-code': 'wrong' })).status).toBe(401);
    const noCode = setup({ extractor, accessCode: null });
    expect((await noCode.json('POST', '/api/extract', image)).status).toBe(503);
    expect(extractor).not.toHaveBeenCalled();
  });

  it('stops at the hourly budget of a caller and the daily budget of everyone', async () => {
    const extractor = vi.fn(async () => answer);
    const caller = setup({ extractor, extractPerHour: 2 });
    for (const status of [200, 200, 429]) expect((await caller.json('POST', '/api/extract', image)).status).toBe(status);
    caller.setTime('2026-11-14T11:00:00.000Z');
    expect((await caller.json('POST', '/api/extract', image)).status).toBe(200);

    const everyone = setup({ extractor, extractPerDay: 2, trustedProxies: 1 });
    const statuses = [];
    for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) statuses.push((await everyone.json('POST', '/api/extract', image, { 'x-forwarded-for': ip })).status);
    expect(statuses).toEqual([200, 200, 429]);
  });

  it('gives up on a reader that does not answer', async () => {
    const { json } = setup({ extractor: () => new Promise(() => {}), extractTimeoutMs: 10 });
    expect((await json('POST', '/api/extract', image)).status).toBe(504);
  });

  it('logs nothing about a request', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { json } = setup({ extractor: async () => { throw new Error('boom'); } });
    await json('POST', '/api/extract', image);
    await json('POST', '/api/share', share());
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    log.mockRestore();
    error.mockRestore();
  });
});

describe('health, rate limit and unknown routes', () => {
  it('health returns 200 and queries the share store once', async () => {
    const { app, db } = setup();
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, shareStore: true, cloudReading: false, cloudReader: null, assistant: false, assistantModel: null, assistantBackup: false, general: false, aiSignIn: false, aiSignedIn: false, shareOpenOnce: true, shareRevoke: true, push: false });
    db.fail(true);
    const down = await app.request('/api/health');
    expect(down.status).toBe(200);
    expect(await down.json()).toMatchObject({ ok: true, shareStore: false });
    const bare = createApp({ extractor: async () => ({}), shareStore: null, accessCode: CODE, staticRoot: null });
    expect(await (await bare.request('/api/health')).json()).toEqual({ ok: true, shareStore: false, cloudReading: true, cloudReader: 'gemini', assistant: false, assistantModel: null, assistantBackup: false, general: false, aiSignIn: false, aiSignedIn: false, shareOpenOnce: false, shareRevoke: false, push: false });
    const noCode = createApp({ extractor: async () => ({}), shareStore: null, staticRoot: null });
    expect(await (await noCode.request('/api/health')).json()).toMatchObject({ cloudReading: false });
  });

  const from = (app: ReturnType<typeof createApp>, forwarded: string) => app.request('/api/health', { headers: { 'x-forwarded-for': forwarded } });

  it('limits each client per minute on every /api route, and a made-up forwarding header changes nothing', async () => {
    const { app, setTime } = setup({ rateLimit: 3 });
    for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) expect((await from(app, ip)).status).toBe(200);
    const blocked = await from(app, '4.4.4.4');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('60');
    setTime('2026-11-14T10:01:00.000Z');
    expect((await from(app, '1.1.1.1')).status).toBe(200);
  });

  it('behind one trusted proxy, counts the address that proxy saw, whatever the client wrote before it', async () => {
    const { app } = setup({ rateLimit: 2, trustedProxies: 1 });
    expect((await from(app, 'made-up-1, 1.1.1.1')).status).toBe(200);
    expect((await from(app, 'made-up-2, 1.1.1.1')).status).toBe(200);
    expect((await from(app, 'made-up-3, 1.1.1.1')).status).toBe(429);
    expect((await from(app, '2.2.2.2')).status).toBe(200);
  });

  it('every answer carries the security headers', async () => {
    const { app } = setup();
    for (const path of ['/api/health', '/api/nothing', '/api/share/x']) {
      const { headers } = await app.request(path);
      const policy = headers.get('content-security-policy') ?? '';
      expect(policy).toContain("default-src 'self'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).not.toMatch(/'unsafe-eval'|script-src[^;]*'unsafe-inline'/);
      // No source may be a bare wildcard; subdomain wildcards only for model downloads.
      const sources = policy.split(';').flatMap((d) => d.trim().split(/\s+/).slice(1));
      expect(sources.filter((s) => s.includes('*')).sort()).toEqual(['https://*.hf.co', 'https://*.huggingface.co']);
      for (const directive of policy.split(';').map((d) => d.trim()).filter((d) => !d.startsWith('connect-src'))) expect(directive).not.toContain('*');
      // No frames, no Google sign-in; WebLLM may download its public model files and wasm.
      expect(policy).toContain("frame-src 'none'");
      expect(policy).not.toMatch(/google/);
      // Hugging Face and GitHub by the paths WebLLM uses only, not the whole site.
      expect(policy).toContain("connect-src 'self' data: blob: https://huggingface.co/mlc-ai/ https://*.huggingface.co https://*.hf.co https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/;");
      expect(policy).toContain("worker-src 'self' blob:");
      expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval';");
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('referrer-policy')).toBe('no-referrer');
      expect(headers.get('strict-transport-security')).toContain('max-age=');
    }
  });

  it('reads the limits from the environment, and refuses a short access code', () => {
    expect(limitsFromEnv({})).toMatchObject({ accessCode: null, trustedProxies: 0 });
    expect(limitsFromEnv({ EXTRACT_ACCESS_CODE: 'short' }).accessCode).toBeNull();
    expect(limitsFromEnv({ EXTRACT_ACCESS_CODE: ` ${CODE} `, TRUSTED_PROXIES: '1', EXTRACT_PER_DAY: '50' })).toMatchObject({ accessCode: CODE, trustedProxies: 1, extractPerDay: 50 });
    expect(limitsFromEnv({ TRUSTED_PROXIES: 'yes' }).trustedProxies).toBe(0);
  });

  it('unknown API routes give a JSON 404', async () => {
    const { app } = setup();
    const response = await app.request('/api/nothing');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found.' });
  });
});

describe('static files', () => {
  it('the service worker and app shell are checked on every load; hashed assets are kept', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { join, relative } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'cv-static-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>CareVault</title>');
    writeFileSync(join(dir, 'sw.js'), 'self.x = 1;');
    writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'console.log(1);');
    // serveStatic takes a root relative to the working directory.
    const app = createApp({ extractor: null, shareStore: null, staticRoot: relative(process.cwd(), dir) });
    const header = async (path: string) => {
      const res = await app.request(path);
      return [res.status, res.headers.get('cache-control')];
    };
    expect(await header('/sw.js')).toEqual([200, 'no-cache']);
    expect(await header('/index.html')).toEqual([200, 'no-cache']);
    expect(await header('/passport')).toEqual([200, 'no-cache']); // a client route gets the shell
    expect(await header('/assets/index-abc123.js')).toEqual([200, 'public, max-age=31536000, immutable']);
    expect((await app.request('/api/health')).headers.get('cache-control')).not.toBe('public, max-age=31536000, immutable');
  });
  it('a missing file is a 404, never the app shell; only page addresses fall back to index.html', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const { join, relative } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'cv-static-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>CareVault</title>');
    writeFileSync(join(dir, 'manifest.webmanifest'), '{}');
    writeFileSync(join(dir, 'assets', 'index-new456.js'), 'console.log(2);');
    const app = createApp({ extractor: null, shareStore: null, staticRoot: relative(process.cwd(), dir) });
    const get = async (path: string) => {
      const res = await app.request(path);
      return { status: res.status, cache: res.headers.get('cache-control'), type: res.headers.get('content-type') ?? '', text: await res.text() };
    };
    // A page still open from the last deploy asks for a hashed file that is gone.
    for (const path of ['/assets/index-old123.js', '/assets/index-old123.css', '/assets/nested/x', '/missing.png', '/ocr/eng.traineddata']) {
      const res = await get(path);
      expect(res.status, path).toBe(404);
      expect(res.cache, path).toBe('no-store');
      expect(res.text, path).not.toContain('<title>CareVault');
    }
    for (const path of ['/', '/passport', '/share/0b7c1d2e-aaaa-4bbb-8ccc-123456789abc', '/ask/']) {
      const res = await get(path);
      expect([res.status, res.cache], path).toEqual([200, 'no-cache']);
      expect(res.type, path).toContain('text/html');
      expect(res.text, path).toContain('<title>CareVault');
    }
    expect((await get('/manifest.webmanifest')).cache).toBe('no-cache');
    expect((await get('/assets/index-new456.js')).cache).toBe('public, max-age=31536000, immutable');
    // The API keeps its own JSON 404.
    expect(await (await app.request('/api/missing.js')).json()).toEqual({ error: 'Not found.' });
  });

  it('the app’s page itself asks for no referrer, also where it is served without these headers', () => {
    const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(page).toMatch(/<meta name="referrer" content="no-referrer" \/>/);
  });

  it('tells page addresses from files', () => {
    for (const page of ['/', '/passport', '/share/abc', '/ask/']) expect(isPageAddress(page), page).toBe(true);
    for (const file of ['/assets/x', '/assets/a.js', '/sw.js', '/favicon.ico', '/icons/a.png']) expect(isPageAddress(file), file).toBe(false);
  });
});
