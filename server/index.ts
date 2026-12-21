// The CareVault server: two small APIs and the built app.
//   POST   /api/extract      one image -> structured fields (Gemini)
//   POST   /api/ask          a question and some of one person's records -> a short answer (Gemini, or Qwen: askModel.ts)
//   POST   /api/share        store an encrypted passport
//   GET    /api/share/:id    fetch it
//   DELETE /api/share/:id    revoke it
//   GET    /api/health       liveness, and one cheap share-store query
//   everything else          the built app from dist/, with index.html as the fallback
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { aiAvailable } from './aiAccess.ts';
import { askRoutes, type Answerer } from './ask.ts';
import { answererFromEnv } from './askModel.ts';
import { extractRoutes, geminiExtractorFromEnv, MIN_ACCESS_CODE, type Extractor } from './extract.ts';
import { createLocalShareStore, DEFAULT_LOCAL_SHARE_PATH } from './localShareStore.ts';
import { shareRoutes, supabaseShareStoreFromEnv, type ShareStore } from './share.ts';

export interface AppOptions {
  extractor: Extractor | null;
  /** Answers questions from records sent by the device. Absent or null: the assistant is off. */
  answerer?: Answerer | null;
  shareStore: ShareStore | null;
  /** Shared secret provided by the authenticated gateway for hosted AI requests. */
  accessCode?: string | null;
  localAi?: boolean;
  /**
   * How many proxies in front of this server add to x-forwarded-for. 0 (the default) ignores the
   * header: anyone can send one, so it says nothing unless our own proxy wrote it.
   */
  trustedProxies?: number;
  now?: () => Date;
  /** Requests per client per minute on /api. */
  rateLimit?: number;
  /** Pages one client may send to the cloud reader per hour, and everyone together per day. Questions to the assistant count too. */
  extractPerHour?: number;
  extractPerDay?: number;
  /** Share links everyone together may make per day. */
  sharesPerDay?: number;
  extractTimeoutMs?: number;
  /** How long a question may wait for the model. Longer for an open model that scales to zero. */
  askTimeoutMs?: number;
  /** Where the built app is. Null serves the API only. */
  staticRoot?: string | null;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The address that reached us, or the one our own proxies saw: the nth from the right. */
function clientAddress(c: Context, trustedProxies: number): string {
  if (trustedProxies > 0) {
    const hops = (c.req.header('x-forwarded-for') ?? '').split(',').map((h) => h.trim()).filter(Boolean);
    const seen = hops[hops.length - trustedProxies];
    if (seen) return seen;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** A fixed window per key, kept in memory. Returns whether one more is allowed. */
function rateLimiter(limit: number, now: () => Date, windowMs = MINUTE) {
  const windows = new Map<string, { start: number; count: number }>();
  return (key: string): boolean => {
    const time = now().getTime();
    if (windows.size > 10_000) {
      for (const [k, w] of windows) if (time - w.start >= windowMs) windows.delete(k);
    }
    const current = windows.get(key);
    if (!current || time - current.start >= windowMs) {
      windows.set(key, { start: time, count: 1 });
      return limit > 0;
    }
    current.count += 1;
    return current.count <= limit;
  };
}

/**
 * The page may run this app's own code and its on-device reader (wasm), and talk to this server and,
 * for Gmail import, to Google. Nothing else: the page holds decrypted records.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob: https://gmail.googleapis.com https://accounts.google.com/gsi/",
  "frame-src https://accounts.google.com/gsi/",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'strict-transport-security': 'max-age=31536000; includeSubDomains', // browsers ignore it over http
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy': 'same-origin-allow-popups', // Google's consent window reports back
};

export function createApp(options: AppOptions): Hono {
  const now = options.now ?? (() => new Date());
  const address = (c: Context) => clientAddress(c, options.trustedProxies ?? 0);
  const allow = rateLimiter(options.rateLimit ?? 60, now);
  const callerPages = rateLimiter(options.extractPerHour ?? 30, now, HOUR);
  const allPages = rateLimiter(options.extractPerDay ?? 300, now, DAY);
  const allShares = rateLimiter(options.sharesPerDay ?? 2000, now, DAY);
  const access = {
    accessCode: options.accessCode ?? null,
    localAi: options.localAi === true && !options.trustedProxies,
  };
  const app = new Hono();

  app.onError((_error, c) => c.json({ error: 'Something went wrong on the server.' }, 500));

  app.use('*', async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(name, value);
  });

  app.use('/api/*', async (c, next) => {
    if (!allow(address(c))) {
      c.header('retry-after', '60');
      return c.json({ error: 'Too many requests. Please wait a minute and try again.' }, 429);
    }
    await next();
  });

  app.get('/api/health', async (c) => {
    const shareStore = options.shareStore ? await options.shareStore.ping().catch(() => false) : false;
    return c.json({
      ok: true, shareStore,
      cloudReading: options.extractor !== null && aiAvailable(c, access),
      assistant: Boolean(options.answerer) && aiAvailable(c, access),
    });
  });

  app.route('/api/extract', extractRoutes({
    extractor: options.extractor,
    ...access,
    timeoutMs: options.extractTimeoutMs,
    // One caller is stopped first, so they cannot use up the day for everyone.
    budget: (c) => (!callerPages(address(c)) ? HOUR / 1000 : !allPages('all') ? DAY / 1000 : null),
  }));
  app.route('/api/ask', askRoutes({
    answerer: options.answerer ?? null,
    ...access,
    timeoutMs: options.askTimeoutMs,
    // The same budget as cloud reading: both cost money, from the same key.
    budget: (c) => (!callerPages(address(c)) ? HOUR / 1000 : !allPages('all') ? DAY / 1000 : null),
  }));
  app.route('/api/share', shareRoutes({ store: options.shareStore, now, allowCreate: () => allShares('all') }));
  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404));

  if (options.staticRoot) {
    app.use('/*', serveStatic({ root: options.staticRoot }));
    // Client-side routes such as /share/<id> are served the app shell.
    app.get('*', serveStatic({ root: options.staticRoot, path: 'index.html' }));
  }
  return app;
}

/** A whole number from the environment, or undefined when it is missing or not one. */
const wholeNumber = (value: string | undefined) => (value && /^\d+$/.test(value.trim()) ? Number(value) : undefined);

/** The access code and limits from the environment. A code that is too short counts as none. */
export function limitsFromEnv(env: NodeJS.ProcessEnv): Pick<AppOptions, 'accessCode' | 'localAi' | 'trustedProxies' | 'extractPerHour' | 'extractPerDay'> {
  const code = env.EXTRACT_ACCESS_CODE?.trim() ?? '';
  return {
    accessCode: code.length >= MIN_ACCESS_CODE ? code : null,
    localAi: !code && (!env.TRUSTED_PROXIES?.trim() || wholeNumber(env.TRUSTED_PROXIES) === 0),
    trustedProxies: wholeNumber(env.TRUSTED_PROXIES) ?? 0,
    extractPerHour: wholeNumber(env.EXTRACT_PER_HOUR),
    extractPerDay: wholeNumber(env.EXTRACT_PER_DAY),
  };
}

/** Supabase when it is set up; otherwise the local file store if SHARE_STORE=local; otherwise none. */
export function shareStoreFromEnv(env: NodeJS.ProcessEnv): { store: ShareStore | null; kind: 'supabase' | 'local' | null } {
  const supabase = supabaseShareStoreFromEnv(env);
  if (supabase) return { store: supabase, kind: 'supabase' };
  if (env.SHARE_STORE === 'local') return { store: createLocalShareStore(env.SHARE_STORE_PATH || DEFAULT_LOCAL_SHARE_PATH), kind: 'local' };
  return { store: null, kind: null };
}

function start() {
  const extractor = geminiExtractorFromEnv(process.env);
  const { answerer, provider, timeoutMs: askTimeoutMs } = answererFromEnv(process.env);
  const { store: shareStore, kind } = shareStoreFromEnv(process.env);
  const limits = limitsFromEnv(process.env);
  const app = createApp({ extractor, answerer, shareStore, ...limits, askTimeoutMs, staticRoot: './dist' });
  const port = Number(process.env.PORT ?? 8787);
  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`CareVault server listening on http://localhost:${info.port}`);
    if (provider === 'qwen') console.log('The assistant uses the open model at ASK_MODEL_URL.');
    if (!extractor) console.log(provider === 'qwen' ? 'Cloud reading is off: set GEMINI_API_KEY and GEMINI_MODEL.' : 'Cloud reading and the assistant are off: set GEMINI_API_KEY and GEMINI_MODEL.');
    else if (limits.localAi) console.log('AI access is limited to local browser requests.');
    else if (!limits.accessCode) console.log(`Hosted AI access requires a gateway secret of at least ${MIN_ACCESS_CODE} characters.`);
    if (!limits.trustedProxies) console.log('Limits count the address that connects here. Behind a proxy, set TRUSTED_PROXIES to the number of proxies (usually 1).');
    if (kind === 'local') console.log(`Sharing uses the local file store (${process.env.SHARE_STORE_PATH || DEFAULT_LOCAL_SHARE_PATH}): for this machine only.`);
    if (!shareStore) console.log('Sharing is off: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or SHARE_STORE=local on your own machine.');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
