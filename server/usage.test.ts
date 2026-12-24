import { describe, expect, it, vi } from 'vitest';
import { AI_LIMIT_COOKIE, createApp, limitsFromEnv, type AppOptions } from './index.ts';
import { createMemoryUsageStore, createSupabaseUsageStore, createUsage, DAY, HOUR, usageSecretFromEnv, type SupabaseRpcLike } from './usage.ts';

const CODE = 'a-long-test-code';
const image = { imageBase64: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString('base64'), mimeType: 'image/jpeg' };

/** A fake of the usage_hit function and the usage_counts table, as server/schema.sql makes them. */
function fakeSupabase() {
  const rows = new Map<string, number>();
  let failing = false;
  const client = {
    rpc: vi.fn(async (name: string, args: { p_key: string; p_window: string }) => {
      expect(name).toBe('usage_hit');
      if (failing) return { data: null, error: { message: 'down' } };
      const k = `${args.p_key}|${args.p_window}`;
      rows.set(k, (rows.get(k) ?? 0) + 1);
      return { data: rows.get(k)!, error: null };
    }),
    from(table: string) {
      expect(table).toBe('usage_counts');
      return {
        delete: () => ({
          lt: async (column: string, before: string) => {
            expect(column).toBe('window_start');
            for (const k of [...rows.keys()]) if (k.split('|')[1] < before) rows.delete(k);
            return { error: null };
          },
        }),
      };
    },
  };
  return { client: client as unknown as SupabaseRpcLike, rows, rpc: client.rpc, fail: (v: boolean) => (failing = v) };
}

describe('usage counters', () => {
  it('fixed windows: a limit per key, and when it lifts', async () => {
    let time = new Date('2026-11-14T10:20:00.000Z');
    const usage = createUsage(createMemoryUsageStore(), { now: () => time, secret: 's'.repeat(32) });
    const hourly = usage.limiter('test', 2, HOUR);
    expect(await hourly.take('a')).toEqual({ ok: true });
    expect(await hourly.take('a')).toEqual({ ok: true });
    expect(await hourly.take('a')).toEqual({ ok: false, retryAfter: 40 * 60 });
    expect(await hourly.take('b')).toEqual({ ok: true });
    time = new Date('2026-11-14T11:00:00.000Z');
    expect(await hourly.take('a')).toEqual({ ok: true });
    expect(await usage.limiter('off', 0, DAY).take('a')).toMatchObject({ ok: false });
  });

  it('counts kept in Supabase survive a restart, and who is counted is stored only as a keyed hash', async () => {
    const db = fakeSupabase();
    const time = new Date('2026-11-14T10:00:00.000Z');
    const secret = usageSecretFromEnv({ SUPABASE_SERVICE_ROLE_KEY: 'service-role-key' });
    const first = createUsage(createSupabaseUsageStore(db.client), { now: () => time, secret });
    expect(await first.limiter('ai-day', 2, DAY).take('203.0.113.7')).toEqual({ ok: true });
    expect(await first.limiter('ai-day', 2, DAY).take('203.0.113.7')).toEqual({ ok: true });
    // A new process (Render restarted) with the same database and secret: the day is still used up.
    const restarted = createUsage(createSupabaseUsageStore(db.client), { now: () => time, secret });
    expect(await restarted.limiter('ai-day', 2, DAY).take('203.0.113.7')).toMatchObject({ ok: false });
    expect(restarted.kind).toBe('supabase');
    const keys = [...db.rows.keys()].join(' ');
    expect(keys).not.toContain('203.0.113.7');
    expect(keys).toContain('2026-11-14T00:00:00.000Z');
  });

  it('when Supabase is down or slow, counts go to memory: the limit still holds', async () => {
    const db = fakeSupabase();
    db.fail(true);
    const usage = createUsage(createSupabaseUsageStore(db.client), { now: () => new Date('2026-11-14T10:00:00.000Z') });
    const limit = usage.limiter('x', 1, HOUR);
    expect(await limit.take('a')).toEqual({ ok: true });
    expect(await limit.take('a')).toMatchObject({ ok: false });

    vi.useFakeTimers();
    try {
      const stuck = createSupabaseUsageStore({ rpc: () => new Promise(() => {}), from: () => ({}) } as unknown as SupabaseRpcLike, 50);
      const pending = stuck.hit('k', 0);
      vi.advanceTimersByTime(60);
      await expect(pending).rejects.toThrow('timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('old windows are deleted', async () => {
    const db = fakeSupabase();
    let time = new Date('2026-11-14T10:00:00.000Z');
    const usage = createUsage(createSupabaseUsageStore(db.client), { now: () => time });
    await usage.limiter('x', 5, HOUR).take('a');
    time = new Date('2026-11-17T10:00:00.000Z');
    await usage.limiter('x', 5, HOUR).take('a');
    await vi.waitFor(() => expect(db.rows.size).toBe(1));
  });

  it('the secret: USAGE_SECRET, else derived from the Supabase key, else none (random per process)', () => {
    expect(usageSecretFromEnv({ USAGE_SECRET: 'a-secret-of-sixteen+' })).toBe('a-secret-of-sixteen+');
    expect(usageSecretFromEnv({ SUPABASE_SERVICE_ROLE_KEY: 'k' })).toMatch(/^[0-9a-f]{64}$/);
    expect(usageSecretFromEnv({ SUPABASE_SERVICE_ROLE_KEY: 'k' })).not.toContain('k');
    expect(usageSecretFromEnv({})).toBeUndefined();
  });
});

describe('the AI limits on the server', () => {
  function setup(over: Partial<AppOptions> = {}) {
    const extractor = vi.fn(async () => ({ documentType: 'other', documentDate: null, prescriberName: null, rawText: 'x', lines: [] }));
    const warm = vi.fn();
    const app = createApp({
      extractor, warmReader: warm, accessCode: CODE, shareStore: null, rateLimit: 1000, staticRoot: null, trustedProxies: 1,
      now: () => new Date('2026-11-14T10:00:00.000Z'), ...over,
    });
    const read = (headers: Record<string, string> = {}) => app.request('/api/extract', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-access-code': CODE, 'x-forwarded-for': '203.0.113.9', ...headers }, body: JSON.stringify(image),
    });
    return { app, read, extractor, warm };
  }
  const cookieOf = (r: Response) => r.headers.get('set-cookie')?.match(new RegExp(`${AI_LIMIT_COOKIE}=([^;]+)`))?.[1] ?? null;

  it('one browser session is limited, by a random id in an HttpOnly cookie; a new session is still bound by the address', async () => {
    const { read } = setup({ aiPerSessionPerHour: 2, extractPerHour: 3 });
    const first = await read();
    expect(first.status).toBe(200);
    const session = cookieOf(first)!;
    expect(session).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(first.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    const cookie = { cookie: `${AI_LIMIT_COOKIE}=${session}` };
    expect((await read(cookie)).status).toBe(200);
    const limited = await read(cookie);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ reason: 'ai_session' });
    // A fresh session: allowed until the address's own limit (3 an hour, the refused one counted too).
    const fresh = await read();
    expect(fresh.status).toBe(429);
    expect(await fresh.json()).toMatchObject({ reason: 'ai_caller' });
  });

  it('the whole server stops at its daily cap, and says so', async () => {
    const { read, extractor } = setup({ extractPerDay: 2 });
    expect((await read({ 'x-forwarded-for': '203.0.113.1' })).status).toBe(200);
    expect((await read({ 'x-forwarded-for': '203.0.113.2' })).status).toBe(200);
    const capped = await read({ 'x-forwarded-for': '203.0.113.3' });
    expect(capped.status).toBe(429);
    expect(await capped.json()).toEqual({ error: 'The AI allowance for today on this server is used up. It starts again at midnight UTC.', reason: 'ai_day' });
    expect(Number(capped.headers.get('retry-after'))).toBe(14 * 3600);
    expect(extractor).toHaveBeenCalledTimes(2);
  });

  it('waking a model is limited per caller; over it, the wake-up is skipped quietly', async () => {
    const { app, warm } = setup({ warmPerHour: 2 });
    const wake = () => app.request('/api/extract/warm', { method: 'POST', headers: { 'x-access-code': CODE, 'x-forwarded-for': '203.0.113.4' } });
    for (let i = 0; i < 4; i += 1) expect((await wake()).status).toBe(204);
    expect(warm).toHaveBeenCalledTimes(2);
  });

  it('the limits from the environment: AI_PER_DAY, else EXTRACT_PER_DAY as before', () => {
    expect(limitsFromEnv({ AI_PER_DAY: '50', EXTRACT_PER_DAY: '300' }).extractPerDay).toBe(50);
    expect(limitsFromEnv({ EXTRACT_PER_DAY: '300' }).extractPerDay).toBe(300);
    expect(limitsFromEnv({ AI_PER_SESSION_PER_HOUR: '5', AI_PER_SESSION_PER_DAY: '9', AI_PER_CALLER_PER_DAY: '40' })).toMatchObject({ aiPerSessionPerHour: 5, aiPerSessionPerDay: 9, aiPerCallerPerDay: 40 });
  });
});
