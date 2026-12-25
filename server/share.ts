// The share store: encrypted passports, kept until they expire (a day at most) or are revoked. A
// revoked link is deleted at once. An open-once link loses its passport when it is opened; the
// empty row (expiry, hashed revoke token, when it was opened) stays until it expires, so the phone
// that made it can see it was opened. Expired rows are deleted every few minutes.
// The server sees ciphertext only and cannot read a passport.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

export const MAX_CIPHERTEXT_CHARS = 200 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The longest a link lasts: one day. A longer request is cut to this. */
export const MAX_SHARE_MS = DAY_MS;
/** Expired rows are deleted at most this often, as share requests and health checks come in. */
export const SWEEP_EVERY_MS = 10 * 60 * 1000;
/** Links one caller may make per day, by default. */
export const SHARES_PER_CALLER_PER_DAY = 20;

export interface ShareRow {
  id: string;
  ciphertext: string;
  iv: string;
  expires_at: string;
  revoke_token_hash: string;
  revoked: boolean;
  /** Opens once only. Absent on a table made before open-once links (server/schema.sql). */
  once?: boolean;
  /** When the link was first opened; absent or null when never, or not recorded. */
  opened_at?: string | null;
}

export type MarkOpened = 'marked' | 'already_opened' | 'unsupported';

export interface ShareStore {
  create(row: Omit<ShareRow, 'id' | 'revoked' | 'opened_at'>): Promise<string>;
  get(id: string): Promise<ShareRow | null>;
  /** Deletes the link: its passport and its row. */
  revoke(id: string): Promise<void>;
  /**
   * Whether the server may delete rows (server/schema.sql grants it to the service role). Without
   * it a link turned off is emptied instead, and expired rows stay. Absent: it may.
   */
  canDelete?(): Promise<boolean>;
  /** Whether the table has the once and opened_at columns (server/schema.sql). Absent: it has not. */
  openTracking?(): Promise<boolean>;
  /**
   * Records the first opening. 'already_opened' when it was opened before: for an open-once link
   * this is decided in one conditional update, so two people opening at once cannot both get in.
   * With forget, the same update deletes the passport (an open-once link, now used up).
   */
  markOpened?(id: string, at: string, forget?: boolean): Promise<MarkOpened>;
  /** Deletes the rows that expired before this time. */
  prune?(before: string): Promise<void>;
  /**
   * One cheap query, for /api/health. It also deletes expired rows, at most every ten minutes. (The
   * reminder sender, server/pushRun.ts, deletes them every minute and keeps Supabase active.)
   */
  ping(): Promise<boolean>;
}

/** The minimum of the Supabase client this file uses, so tests can pass a fake. */
export type SupabaseLike = Pick<SupabaseClient, 'from'>;

/** What a row holds once its passport is deleted: the columns stay (not null), empty. */
export const FORGOTTEN = { ciphertext: '', iv: '' } as const;

/** Postgres's undefined_column, or the same said in words. */
const missingColumn = (error: { code?: string; message?: string }) =>
  error.code === '42703' || /column .* does not exist/i.test(error.message ?? '');

/** Postgres's insufficient_privilege: the role lost a right on the table. */
const refusedRight = (error: { code?: string }) => error.code === '42501';

/** Only a database error's code is ever logged, and only one that looks like a code: never a message, which may quote a value. */
export const errorCode = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? code : 'no code';
};

/** An error from the store that carries the database's code. */
const storeError = (message: string, error: { code?: string }) => Object.assign(new Error(message), { code: errorCode(error) });

/** No row has this id: gen_random_uuid() makes version 4 ids only. Deleting it asks only whether deleting is allowed. */
const NO_ROW = '00000000-0000-0000-0000-000000000000';

/** How long "the table has no open tracking yet" is believed, so the update is noticed without a restart. */
const RECHECK_TRACKING_MS = 10 * 60 * 1000;

export function createSupabaseShareStore(client: SupabaseLike, clock: () => number = Date.now): ShareStore {
  const columns = 'id, ciphertext, iv, expires_at, revoke_token_hash, revoked';
  let tracking: { value: boolean; at: number } | null = null;
  let deleting: { value: boolean; at: number } | null = null;
  let sweptAt = Number.NEGATIVE_INFINITY;
  const prune = async (before: string) => {
    const { error } = await client.from('shares').delete().lt('expires_at', before);
    if (error) throw new Error('Expired shares could not be deleted.');
  };
  // Only "the column does not exist" means a table made before open-once links. Any other error
  // (the database waking up, a network blip) says nothing about the table and is not believed: an
  // open-once link read without its once column would open for everyone.
  const openTracking = async () => {
    if (tracking && (tracking.value || clock() - tracking.at < RECHECK_TRACKING_MS)) return tracking.value;
    const { error } = await client.from('shares').select('once, opened_at').limit(1);
    if (error && !missingColumn(error)) throw new Error('The share store could not be reached.');
    tracking = { value: !error, at: clock() };
    return tracking.value;
  };
  return {
    async create(row) {
      // "once" is only sent when asked for, so a table without the column still takes ordinary links.
      const { once, ...rest } = row;
      const { data, error } = await client.from('shares').insert(once ? row : rest).select('id').single();
      if (error || !data) throw new Error('The share could not be stored.');
      return (data as { id: string }).id;
    },
    async get(id) {
      const select = (await openTracking()) ? `${columns}, once, opened_at` : columns;
      const { data, error } = await client.from('shares').select(select).eq('id', id).maybeSingle();
      if (error) throw new Error('The share could not be read.');
      return (data as unknown as ShareRow | null) ?? null;
    },
    openTracking,
    async markOpened(id, at, forget = false) {
      if (!(await openTracking())) return 'unsupported';
      const { data, error } = await client.from('shares').update({ opened_at: at, ...(forget ? FORGOTTEN : {}) }).eq('id', id).is('opened_at', null).select('id');
      if (error) throw new Error('The share could not be updated.');
      return (data as unknown[] | null)?.length ? 'marked' : 'already_opened';
    },
    async revoke(id) {
      const { error } = await client.from('shares').delete().eq('id', id);
      if (!error) return;
      if (!refusedRight(error)) throw storeError('The share could not be revoked.', error);
      // The table lost the delete right (the live site's 500). The link still stops opening at once:
      // its passport is emptied and it is marked revoked, in one update. The row itself stays.
      const emptied = await client.from('shares').update({ revoked: true, ...FORGOTTEN }).eq('id', id);
      if (emptied.error) throw storeError('The share could not be revoked.', emptied.error);
      deleting = { value: false, at: clock() };
      console.error(`Share store: a link could not be deleted (${errorCode(error)}); it was emptied instead.`);
    },
    async canDelete() {
      if (deleting && (deleting.value || clock() - deleting.at < RECHECK_TRACKING_MS)) return deleting.value;
      const { error } = await client.from('shares').delete().eq('id', NO_ROW);
      // Only a refused right is believed; the database being down says nothing about the rights.
      if (error && !refusedRight(error)) return false;
      deleting = { value: !error, at: clock() };
      return deleting.value;
    },
    prune,
    async ping() {
      const { error } = await client.from('shares').select('id').limit(1);
      if (!error && clock() - sweptAt >= SWEEP_EVERY_MS) {
        sweptAt = clock();
        // Best effort: a failed delete is tried again at the next sweep and never fails the ping.
        await prune(new Date(sweptAt).toISOString()).catch(() => {});
      }
      return !error;
    },
  };
}

/** A setting as typed into a dashboard or .env: stray spaces and wrapping quotes removed. */
export function envSetting(value: string | undefined): string {
  return (value ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
}

/** How long one request to Supabase may take before it fails (and the route answers an error). */
export const SUPABASE_TIMEOUT_MS = 8000;

/** The server's Supabase client, or null when it is not set up. Every request has a time limit. */
export function supabaseClientFromEnv(env: NodeJS.ProcessEnv, timeoutMs = SUPABASE_TIMEOUT_MS): SupabaseClient | null {
  const url = envSetting(env.SUPABASE_URL);
  const key = envSetting(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const limit = AbortSignal.timeout(timeoutMs);
        return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
      },
    },
  });
}

export function supabaseShareStoreFromEnv(env: NodeJS.ProcessEnv): ShareStore | null {
  const client = supabaseClientFromEnv(env);
  return client ? createSupabaseShareStore(client) : null;
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

const base64url = z.string().regex(/^[A-Za-z0-9_-]+$/);
const createBody = z.object({
  ciphertext: base64url.min(1),
  iv: base64url.min(8).max(64),
  expiresAt: z.iso.datetime({ offset: true }),
  once: z.boolean().optional(),
});
/** The shortest link: ten minutes. */
export const MIN_SHARE_MS = 10 * 60 * 1000;
const uuid = z.uuid();

export interface ShareRouteOptions {
  store: ShareStore | null;
  now?: () => Date;
  /**
   * Null when this caller may make one more link; else whether this caller's day ('caller') or
   * everyone's ('all') is used up, and the seconds until it lifts. Absent: no limit.
   */
  createBudget?: (c: Context) => Promise<{ reason: 'caller' | 'all'; retryAfter: number } | null>;
  /** Null when this caller may open (or check) one more link; else the seconds to wait. Absent: no limit. */
  openBudget?: (c: Context) => Promise<number | null>;
}

/** Deletes expired rows: when forced, else at most every SWEEP_EVERY_MS. Never throws. */
function sweeper(store: ShareStore | null, now: () => Date) {
  let sweptAt = Number.NEGATIVE_INFINITY;
  return async (force = false) => {
    const time = now().getTime();
    if (!store?.prune || (!force && time - sweptAt < SWEEP_EVERY_MS)) return;
    sweptAt = time;
    await store.prune(new Date(time).toISOString()).catch(() => {});
  };
}

/** "in 3 hours", "in 12 minutes": how long until a limit lifts. */
function waitText(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `in ${hours} hour${hours === 1 ? '' : 's'}`;
}

/** Whether this store may delete links: a store with no such check (the local one) may. */
export const deletesLinks = async (store: ShareStore) => (store.canDelete ? await store.canDelete().catch(() => false) : true);

/** Whether this store records openings, and so can make open-once links. */
export const tracksOpening = async (store: ShareStore) => Boolean(store.openTracking && store.markOpened && (await store.openTracking().catch(() => false)));

export function shareRoutes({
  store, now = () => new Date(), createBudget = async () => null, openBudget = async () => null,
}: ShareRouteOptions): Hono {
  const app = new Hono();
  const sweep = sweeper(store, now);

  app.use('*', async (c, next) => {
    if (!store) return c.json({ error: 'Sharing is not set up on this server.' }, 503);
    // Expired passports are not kept: every few minutes, the rows past their expiry are deleted.
    await sweep();
    await next();
  });

  app.post(
    '/',
    bodyLimit({ maxSize: MAX_CIPHERTEXT_CHARS + 2048, onError: (c) => c.json({ error: 'The passport is too large to share.' }, 413) }),
    async (c) => {
      // JSON only: a browser asks this server first (CORS) before sending JSON for another site, and
      // this server never says yes, so another site cannot make its visitors' browsers make links.
      if (c.req.header('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return c.json({ error: 'The share request is not valid.' }, 415);
      }
      const parsed = createBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'The share request is not valid.' }, 400);
      const { ciphertext, iv, expiresAt, once = false } = parsed.data;
      if (ciphertext.length > MAX_CIPHERTEXT_CHARS) return c.json({ error: 'The passport is too large to share.' }, 413);

      const current = now().getTime();
      const requested = Date.parse(expiresAt);
      if (requested <= current) return c.json({ error: 'The expiry time has already passed.' }, 400);
      // Clocks differ a little between phone and server: a ten-minute link may arrive with a minute less.
      if (requested - current < MIN_SHARE_MS - 2 * 60 * 1000) return c.json({ error: 'A link lasts at least ten minutes.' }, 400);
      if (once && !(await tracksOpening(store!))) {
        return c.json({ error: 'Links that open only once are not available on this server yet.', reason: 'once_unavailable' }, 409);
      }
      // Never longer than one day, whatever was asked for (an app from before the limit may ask for a week).
      const expires = new Date(Math.min(requested, current + MAX_SHARE_MS));

      // One caller is stopped first, so they cannot use up the day for everyone.
      const limited = await createBudget(c);
      if (limited) {
        c.header('retry-after', String(limited.retryAfter));
        return limited.reason === 'caller'
          ? c.json({ error: `You have made a lot of links today. You can make more ${waitText(limited.retryAfter)}. Links you already made still work.`, reason: 'caller_limit' }, 429)
          : c.json({ error: 'Too many links were made today. Please try again tomorrow.' }, 429);
      }
      const revokeToken = randomBytes(32).toString('base64url');
      const id = await store!.create({
        ciphertext,
        iv,
        expires_at: expires.toISOString(),
        revoke_token_hash: hashToken(revokeToken),
        ...(once ? { once: true } : {}),
      });
      // A new link is a good moment to delete the expired ones too.
      await sweep(true);
      return c.json({ id, revokeToken, expiresAt: expires.toISOString(), once }, 201);
    },
  );

  /** The row behind a link that can still be opened, or the answer saying why it cannot. */
  const openable = async (c: Context): Promise<{ id: string; row: ShareRow } | Response> => {
    const id = c.req.param('id') ?? '';
    const wait = await openBudget(c);
    if (wait !== null) {
      c.header('retry-after', String(wait));
      return c.json({ error: 'Too many links were opened from here just now. Please try again later.' }, 429);
    }
    // Expired and revoked rows are deleted, so such a link is usually not found at all.
    const missing = () => c.json({ error: 'This link does not exist, was revoked, or has expired.' }, 404);
    if (!uuid.safeParse(id).success) return missing();
    const row = await store!.get(id);
    if (!row) return missing();
    if (row.revoked) return c.json({ error: 'This link was revoked.', reason: 'revoked' }, 410);
    if (Date.parse(row.expires_at) <= now().getTime()) return c.json({ error: 'This link has expired.', reason: 'expired' }, 410);
    if (row.once && row.opened_at) return c.json({ error: 'This link could be opened only once, and it has been opened.', reason: 'used' }, 410);
    c.header('cache-control', 'no-store');
    return { id, row };
  };

  /** Records the first opening of an ordinary link. Best effort: it still opens when the time cannot be written. */
  const noteOpened = async (id: string, row: ShareRow) => {
    if (!row.opened_at && store!.markOpened) await store!.markOpened(id, now().toISOString()).catch(() => 'unsupported');
  };

  // Opening the link. An ordinary link answers with the passport (still encrypted) at once. An
  // open-once link answers only that it is one, and when it expires: a link preview (a chat app
  // fetching the page to show a card) must not use it up. The passport comes from POST .../open,
  // sent when the person presses View passport.
  app.get('/:id', async (c) => {
    const found = await openable(c);
    if (found instanceof Response) return found;
    const { id, row } = found;
    if (row.once) return c.json({ once: true, expiresAt: row.expires_at });
    await noteOpened(id, row);
    return c.json({ ciphertext: row.ciphertext, iv: row.iv });
  });

  // View passport. The first opening is recorded, so the family can see when the doctor looked: only
  // the time, never who. An open-once link opens for whoever presses first, and never again: that is
  // decided in one conditional update, so two people pressing at once cannot both get in.
  app.post('/:id/open', async (c) => {
    const found = await openable(c);
    if (found instanceof Response) return found;
    const { id, row } = found;
    if (row.once) {
      // The passport is answered from the row already read, and deleted from the store in the same update.
      if ((await store!.markOpened?.(id, now().toISOString(), true)) !== 'marked') {
        return c.json({ error: 'This link could be opened only once, and it has been opened.', reason: 'used' }, 410);
      }
    } else {
      await noteOpened(id, row);
    }
    return c.json({ ciphertext: row.ciphertext, iv: row.iv });
  });

  // For the phone that made the link (it holds the revoke token): whether and when it was opened.
  /** The same limit as opening, for the routes that check a revoke token: guessing one is limited too. */
  const limitedTokenCheck = async (c: Context) => {
    const wait = await openBudget(c);
    if (wait === null) return null;
    c.header('retry-after', String(wait));
    return c.json({ error: 'Too many requests for links from here just now. Please try again later.' }, 429);
  };

  app.get('/:id/status', async (c) => {
    const limited = await limitedTokenCheck(c);
    if (limited) return limited;
    const id = c.req.param('id');
    if (!uuid.safeParse(id).success) return c.json({ error: 'This link does not exist.' }, 404);
    const row = await store!.get(id);
    if (!row) return c.json({ error: 'This link does not exist.' }, 404);
    const token = c.req.header('x-revoke-token') ?? '';
    if (!token || !sameHash(hashToken(token), row.revoke_token_hash)) return c.json({ error: 'Access denied.' }, 403);
    c.header('cache-control', 'no-store');
    return c.json({ openedAt: row.opened_at ?? null, once: row.once === true, tracked: 'opened_at' in row });
  });

  app.delete('/:id', async (c) => {
    const limited = await limitedTokenCheck(c);
    if (limited) return limited;
    const id = c.req.param('id');
    if (!uuid.safeParse(id).success) return c.json({ error: 'This link does not exist.' }, 404);
    const row = await store!.get(id);
    if (!row) return c.json({ error: 'This link does not exist.' }, 404);
    const token = c.req.header('x-revoke-token') ?? '';
    if (!token || !sameHash(hashToken(token), row.revoke_token_hash)) {
      return c.json({ error: 'This link cannot be revoked from here.' }, 403);
    }
    if (!row.revoked) {
      try {
        await store!.revoke(id);
      } catch (error) {
        console.error(`Share store: a link could not be turned off (${errorCode(error)}).`);
        return c.json({ error: 'The share store refused to turn this link off.', reason: 'store_refused' }, 500);
      }
    }
    return c.body(null, 204);
  });

  return app;
}
