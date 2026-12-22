// The share store: encrypted passports, kept until they expire or are revoked.
// The server sees ciphertext only and cannot read a passport.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

export const MAX_CIPHERTEXT_CHARS = 200 * 1024;
export const MAX_SHARE_MS = 7 * 24 * 60 * 60 * 1000;
/** How long an expired row stays, so its link can still say that it expired. */
export const KEEP_EXPIRED_MS = 7 * 24 * 60 * 60 * 1000;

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
  revoke(id: string): Promise<void>;
  /** Whether the table has the once and opened_at columns (server/schema.sql). Absent: it has not. */
  openTracking?(): Promise<boolean>;
  /**
   * Records the first opening. 'already_opened' when it was opened before: for an open-once link
   * this is decided in one conditional update, so two people opening at once cannot both get in.
   */
  markOpened?(id: string, at: string): Promise<MarkOpened>;
  /** Deletes the rows that expired before this time. */
  prune?(before: string): Promise<void>;
  /** One cheap query, so the free Supabase project is not paused for inactivity. */
  ping(): Promise<boolean>;
}

/** The minimum of the Supabase client this file uses, so tests can pass a fake. */
export type SupabaseLike = Pick<SupabaseClient, 'from'>;

/** How long "the table has no open tracking yet" is believed, so the update is noticed without a restart. */
const RECHECK_TRACKING_MS = 10 * 60 * 1000;

export function createSupabaseShareStore(client: SupabaseLike, clock: () => number = Date.now): ShareStore {
  const columns = 'id, ciphertext, iv, expires_at, revoke_token_hash, revoked';
  let tracking: { value: boolean; at: number } | null = null;
  const openTracking = async () => {
    if (tracking && (tracking.value || clock() - tracking.at < RECHECK_TRACKING_MS)) return tracking.value;
    const { error } = await client.from('shares').select('once, opened_at').limit(1);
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
    async markOpened(id, at) {
      if (!(await openTracking())) return 'unsupported';
      const { data, error } = await client.from('shares').update({ opened_at: at }).eq('id', id).is('opened_at', null).select('id');
      if (error) throw new Error('The share could not be updated.');
      return (data as unknown[] | null)?.length ? 'marked' : 'already_opened';
    },
    async revoke(id) {
      const { error } = await client.from('shares').update({ revoked: true }).eq('id', id);
      if (error) throw new Error('The share could not be revoked.');
    },
    async prune(before) {
      const { error } = await client.from('shares').delete().lt('expires_at', before);
      if (error) throw new Error('Expired shares could not be deleted.');
    },
    async ping() {
      const { error } = await client.from('shares').select('id').limit(1);
      return !error;
    },
  };
}

/** A setting as typed into a dashboard or .env: stray spaces and wrapping quotes removed. */
export function envSetting(value: string | undefined): string {
  return (value ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
}

export function supabaseShareStoreFromEnv(env: NodeJS.ProcessEnv): ShareStore | null {
  const url = envSetting(env.SUPABASE_URL);
  const key = envSetting(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !key) return null;
  return createSupabaseShareStore(
    createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  );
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
  /** False when too many links were made lately, by everyone together. */
  allowCreate?: () => boolean;
}

/** Whether this store records openings, and so can make open-once links. */
export const tracksOpening = async (store: ShareStore) => Boolean(store.openTracking && store.markOpened && (await store.openTracking().catch(() => false)));

export function shareRoutes({ store, now = () => new Date(), allowCreate = () => true }: ShareRouteOptions): Hono {
  const app = new Hono();

  app.use('*', async (c, next) => {
    if (!store) return c.json({ error: 'Sharing is not set up on this server.' }, 503);
    await next();
  });

  app.post(
    '/',
    bodyLimit({ maxSize: MAX_CIPHERTEXT_CHARS + 2048, onError: (c) => c.json({ error: 'The passport is too large to share.' }, 413) }),
    async (c) => {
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
      // Never longer than seven days, whatever was asked for.
      const expires = new Date(Math.min(requested, current + MAX_SHARE_MS));

      if (!allowCreate()) return c.json({ error: 'Too many links were made today. Please try again tomorrow.' }, 429);
      const revokeToken = randomBytes(32).toString('base64url');
      const id = await store!.create({
        ciphertext,
        iv,
        expires_at: expires.toISOString(),
        revoke_token_hash: hashToken(revokeToken),
        ...(once ? { once: true } : {}),
      });
      // Expired passports are not kept: for a week the link says it expired, then the row is gone.
      // Best effort, and never a reason to fail the new link.
      await store!.prune?.(new Date(current - KEEP_EXPIRED_MS).toISOString()).catch(() => {});
      return c.json({ id, revokeToken, expiresAt: expires.toISOString(), once }, 201);
    },
  );

  app.get('/:id', async (c) => {
    const id = c.req.param('id');
    if (!uuid.safeParse(id).success) return c.json({ error: 'This link does not exist.' }, 404);
    const row = await store!.get(id);
    if (!row) return c.json({ error: 'This link does not exist.' }, 404);
    if (row.revoked) return c.json({ error: 'This link was revoked.', reason: 'revoked' }, 410);
    if (Date.parse(row.expires_at) <= now().getTime()) return c.json({ error: 'This link has expired.', reason: 'expired' }, 410);
    c.header('cache-control', 'no-store');
    // The first opening is recorded, so the family can see when the doctor looked. An open-once
    // link opens for whoever gets there first, and never again. Only the time is kept, never who.
    if (row.once) {
      if (row.opened_at || (await store!.markOpened?.(id, now().toISOString())) !== 'marked') {
        return c.json({ error: 'This link could be opened only once, and it has been opened.', reason: 'used' }, 410);
      }
    } else if (!row.opened_at && store!.markOpened) {
      // Best effort: a link still opens when the time cannot be written.
      await store!.markOpened(id, now().toISOString()).catch(() => 'unsupported');
    }
    return c.json({ ciphertext: row.ciphertext, iv: row.iv });
  });

  // For the phone that made the link (it holds the revoke token): whether and when it was opened.
  app.get('/:id/status', async (c) => {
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
    const id = c.req.param('id');
    if (!uuid.safeParse(id).success) return c.json({ error: 'This link does not exist.' }, 404);
    const row = await store!.get(id);
    if (!row) return c.json({ error: 'This link does not exist.' }, 404);
    const token = c.req.header('x-revoke-token') ?? '';
    if (!token || !sameHash(hashToken(token), row.revoke_token_hash)) {
      return c.json({ error: 'This link cannot be revoked from here.' }, 403);
    }
    if (!row.revoked) await store!.revoke(id);
    return c.body(null, 204);
  });

  return app;
}
