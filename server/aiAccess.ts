// Paid requests are authorized by a trusted gateway, a visitor who signed in with the AI access
// code, or a browser on this computer. The model keys and the gateway secret never reach the browser.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';

export interface AiAccess {
  accessCode: string | null;
  localAi?: boolean;
  /** Visitors may sign in with a shared code (AI_ACCESS_CODE), for a site with no gateway. */
  signIn?: AiSignIn | null;
  /** AI for every visitor of this site (AI_PUBLIC=true): the owner accepts the model's cost. */
  open?: boolean;
  now?: () => Date;
}

/** The sign-in cookie: HttpOnly, sent only to /api, for this site only. */
export const AI_SESSION_COOKIE = 'cv_ai';
export const AI_SESSION_HOURS = 12;

export interface AiSignIn {
  /** Whether the typed code is the access code. */
  check(code: string): boolean;
  /** A new cookie value, good for AI_SESSION_HOURS. */
  issue(now: Date): string;
  /** Whether a cookie value was issued by this server with this code and has not expired. */
  valid(value: string | undefined, now: Date): boolean;
}

/**
 * A sign-in signed with a key derived from the code itself: a restart keeps visitors signed in, and
 * changing the code signs everyone out.
 */
export function createAiSignIn(code: string): AiSignIn {
  const key = createHash('sha256').update(`carevault-ai-session\0${code}`).digest();
  const mac = (expires: string) => createHmac('sha256', key).update(expires).digest('base64url');
  return {
    check: (typed) => timingSafeEqual(digest(typed), digest(code)),
    issue: (now) => {
      const expires = String(now.getTime() + AI_SESSION_HOURS * 3_600_000);
      return `${expires}.${mac(expires)}`;
    },
    valid: (value, now) => {
      const [expires, signature, extra] = (value ?? '').split('.');
      if (!expires || !signature || extra !== undefined || !/^\d{1,15}$/.test(expires)) return false;
      const given = Buffer.from(signature);
      const wanted = Buffer.from(mac(expires));
      return given.length === wanted.length && timingSafeEqual(given, wanted) && Number(expires) > now.getTime();
    },
  };
}

/** The visitor's own browser, on this site, sending JSON: what a signed-in request must look like. */
export function sameSiteJson(c: Context): boolean {
  return c.req.header('sec-fetch-site') === 'same-origin'
    && c.req.header('content-type')?.split(';')[0] === 'application/json';
}

export function signedIn(c: Context, access: AiAccess): boolean {
  return Boolean(access.signIn?.valid(getCookie(c, AI_SESSION_COOKIE), (access.now ?? (() => new Date()))()));
}

const digest = (value: string) => createHash('sha256').update(value).digest();
const localHost = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);

// Check the actual socket, not a client-supplied address. Vite proxies from a different
// loopback port, so both the browser origin and the API host must be local.
function localConnection(c: Context) {
  try {
    const peer = getConnInfo(c).remote.address;
    return (peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1')
      && localHost(new URL(c.req.url).hostname)
      && !c.req.header('forwarded') && !c.req.header('x-forwarded-for') && !c.req.header('x-forwarded-host');
  } catch {
    return false;
  }
}

export function aiAvailable(c: Context, access: AiAccess) {
  return Boolean(access.accessCode || access.open || access.signIn || (access.localAi && localConnection(c)));
}

export function requireAiAccess(access: AiAccess, enabled: boolean): MiddlewareHandler {
  return async (c, next) => {
    if (!enabled || !aiAvailable(c, access)) return c.json({ error: 'This service is unavailable.' }, 503);
    const gateway = Boolean(access.accessCode)
      && timingSafeEqual(digest(c.req.header('x-access-code') ?? ''), digest(access.accessCode ?? ''));
    if (gateway) {
      // The gateway signed the visitor in and added the secret.
    } else if (access.open) {
      // Anyone may ask, but only from this site's own pages: another site cannot use it as a free model.
      if (!sameSiteJson(c)) return c.json({ error: 'Access denied.' }, 401);
    } else if (access.signIn) {
      if (!signedIn(c, access) || !sameSiteJson(c)) {
        return c.json({ error: 'Enter the AI access code to use AI.', reason: 'sign_in' }, 401);
      }
    } else if (access.accessCode) {
      return c.json({ error: 'Access denied.' }, 401);
    } else {
      const origin = c.req.header('origin') ?? '';
      if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)
        || c.req.header('sec-fetch-site') !== 'same-origin'
        || c.req.header('content-type')?.split(';')[0] !== 'application/json') {
        return c.json({ error: 'Access denied.' }, 401);
      }
    }
    await next();
  };
}
