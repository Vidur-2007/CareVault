// Paid requests are authorized by a trusted gateway or a browser on this computer.
// The Gemini key and the gateway secret never belong in the patient UI.
import { createHash, timingSafeEqual } from 'node:crypto';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';

export interface AiAccess {
  accessCode: string | null;
  localAi?: boolean;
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
  return Boolean(access.accessCode || (access.localAi && localConnection(c)));
}

export function requireAiAccess(access: AiAccess, enabled: boolean): MiddlewareHandler {
  return async (c, next) => {
    if (!enabled || !aiAvailable(c, access)) return c.json({ error: 'This service is unavailable.' }, 503);
    if (access.accessCode) {
      if (!timingSafeEqual(digest(c.req.header('x-access-code') ?? ''), digest(access.accessCode))) {
        return c.json({ error: 'Access denied.' }, 401);
      }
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
