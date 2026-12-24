// Usage counters for the limits that cost money or fill storage: AI calls (reading, Ask, warming a
// model) and share links. Render's free service restarts and sleeps, so counters kept only in
// memory start again from zero after each restart. With Supabase set up (the share store), the
// counts are kept in its usage_counts table (server/schema.sql) and survive restarts; without it,
// or while it cannot be reached, they are counted in memory, so a limit still applies.
//
// What is stored: a keyed hash of who is counted (an address or a session id, never the address
// itself), the start of the window and a count. Rows from windows that ended more than a day ago
// are deleted. Nothing about what was asked or read.
import { createHmac, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Context } from 'hono';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** How long one counter call may wait for Supabase before it is counted in memory instead. */
export const USAGE_TIMEOUT_MS = 3000;
/** Old windows are deleted at most this often. */
const PRUNE_EVERY_MS = HOUR;

export interface UsageStore {
  /** Adds one to the window's count and returns the new count. */
  hit(key: string, windowStart: number): Promise<number>;
  /** Deletes windows that started before this time. */
  prune(before: number): Promise<void>;
  /** 'supabase' when the counts survive a restart. */
  kind: 'supabase' | 'memory';
}

export function createMemoryUsageStore(): UsageStore {
  const counts = new Map<string, number>();
  return {
    kind: 'memory',
    async hit(key, windowStart) {
      const k = `${key}@${windowStart}`;
      const n = (counts.get(k) ?? 0) + 1;
      counts.set(k, n);
      return n;
    },
    async prune(before) {
      for (const k of counts.keys()) if (Number(k.slice(k.lastIndexOf('@') + 1)) < before) counts.delete(k);
    },
  };
}

/** The minimum of the Supabase client used here, so tests can pass a fake. */
export type SupabaseRpcLike = Pick<SupabaseClient, 'rpc' | 'from'>;

function withTimeout<T>(work: PromiseLike<T>, ms: number): Promise<T> {
  return Promise.race([
    Promise.resolve(work),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms).unref?.()),
  ]);
}

/**
 * Counts in Supabase: one atomic insert-or-add (the usage_hit function in server/schema.sql), so
 * two requests at once cannot both read the old count.
 */
export function createSupabaseUsageStore(client: SupabaseRpcLike, timeoutMs = USAGE_TIMEOUT_MS): UsageStore {
  return {
    kind: 'supabase',
    async hit(key, windowStart) {
      const { data, error } = await withTimeout(client.rpc('usage_hit', { p_key: key, p_window: new Date(windowStart).toISOString() }), timeoutMs);
      if (error || typeof data !== 'number') throw new Error('The usage count could not be kept.');
      return data;
    },
    async prune(before) {
      const { error } = await withTimeout(client.from('usage_counts').delete().lt('window_start', new Date(before).toISOString()), timeoutMs);
      if (error) throw new Error('Old usage counts could not be deleted.');
    },
  };
}

export type LimitResult = { ok: true } | { ok: false; retryAfter: number };

export interface Counter {
  /** Counts one more for this key; ok is false when the limit is already used up. */
  take(key: string): Promise<LimitResult>;
}

export interface Usage {
  /** A limit: `limit` per `windowMs` for each key, kept under `name`. 0 or less allows nothing. */
  limiter(name: string, limit: number, windowMs: number): Counter;
  kind: UsageStore['kind'];
}

/**
 * Limits over a store, with fixed windows (an hour starts on the hour, a day at midnight UTC).
 * Keys are hashed with the secret before they are stored. When the store fails or is slow, the
 * count goes to memory for that request: limits still apply, they are only less exact.
 */
export function createUsage(store: UsageStore, options: { secret?: string; now?: () => Date } = {}): Usage {
  const now = options.now ?? (() => new Date());
  const secret = options.secret || randomBytes(32).toString('hex');
  const memory = createMemoryUsageStore();
  let prunedAt = Number.NEGATIVE_INFINITY;
  const hashed = (name: string, key: string) => `${name}:${createHmac('sha256', secret).update(`${name}\u0000${key}`).digest('base64url').slice(0, 32)}`;

  const prune = (time: number) => {
    if (time - prunedAt < PRUNE_EVERY_MS) return;
    prunedAt = time;
    const before = time - 2 * DAY;
    void store.prune(before).catch(() => {});
    void memory.prune(before);
  };

  return {
    kind: store.kind,
    limiter(name, limit, windowMs) {
      return {
        async take(key) {
          const time = now().getTime();
          const windowStart = Math.floor(time / windowMs) * windowMs;
          const retryAfter = Math.max(1, Math.ceil((windowStart + windowMs - time) / 1000));
          if (limit <= 0) return { ok: false, retryAfter };
          prune(time);
          const k = hashed(name, key);
          const count = await store.hit(k, windowStart).catch(() => memory.hit(k, windowStart));
          return count <= limit ? { ok: true } : { ok: false, retryAfter };
        },
      };
    },
  };
}

/** The secret keys are hashed with: USAGE_SECRET, else one derived from the Supabase key, else random (counts per caller then restart with the server). */
export function usageSecretFromEnv(env: NodeJS.ProcessEnv): string | undefined {
  const own = env.USAGE_SECRET?.trim();
  if (own && own.length >= 16) return own;
  const supabase = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return supabase ? createHmac('sha256', supabase).update('carevault usage keys').digest('hex') : undefined;
}

/** Which AI limit was reached: this caller's for the hour or day, this browser session's, or the whole server's for the day. */
export type AiLimitReason = 'ai_caller' | 'ai_session' | 'ai_day';
export type AiLimited = { retryAfter: number; reason: AiLimitReason };
/** Null when one more AI call is allowed. */
export type AiBudget = (c: Context) => Promise<AiLimited | null>;

export const AI_LIMIT_TEXT: Record<AiLimitReason, string> = {
  ai_caller: 'This connection has used its AI allowance for now.',
  ai_session: 'This browser has used its AI allowance for now.',
  ai_day: 'The AI allowance for today on this server is used up. It starts again at midnight UTC.',
};

/** The 429 for a reached AI limit: the reason, so the app can say which, and when to try again. */
export function aiLimitReply(c: Context, limited: AiLimited) {
  c.header('retry-after', String(limited.retryAfter));
  return c.json({ error: AI_LIMIT_TEXT[limited.reason], reason: limited.reason }, 429);
}
