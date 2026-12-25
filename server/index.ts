// The CareVault server: two small APIs and the built app.
//   POST   /api/extract      one image -> structured fields (Gemini)
//   POST   /api/ask          a question and some of one person's records -> a short answer (Gemini, or Qwen: askModel.ts,
//                             with an optional backup copy tried when the first fails)
//   POST   /api/ask/general  a general health question, no records -> a short answer (Gemini only)
//   POST   /api/share        store an encrypted passport
//   GET    /api/share/:id    fetch it (an open-once link: only that it opens once)
//   POST   /api/share/:id/open  View passport (uses up an open-once link)
//   DELETE /api/share/:id    revoke it
//   GET    /api/health       liveness, one cheap share-store query, and what AI this server offers
//   POST   /api/ask/warm     start the open model if it is asleep (sends no records)
//   POST   /api/ai-session   sign in with the AI access code (AI_ACCESS_CODE); DELETE signs out
//   /api/push/*              dose reminders by Web Push: a device's subscription, time zone and times (push.ts)
//   everything else          the built app from dist/; a page address gets index.html, a missing file 404
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { AI_SESSION_COOKIE, AI_SESSION_HOURS, aiAvailable, createAiSignIn, sameSiteJson, signedIn } from './aiAccess.ts';
import { askEndpoints, askRoutes, generalAnswererFromEnv, type Answerer, type AskEndpoint, type GeneralModel } from './ask.ts';
import { answererFromEnv, type AskProvider } from './askModel.ts';
import { extractRoutes, geminiExtractorFromEnv, MIN_ACCESS_CODE, type Extractor } from './extract.ts';
import { modalReaderFromEnv } from './readHandwriting.ts';
import { createLocalShareStore, DEFAULT_LOCAL_SHARE_PATH } from './localShareStore.ts';
import { pushRoutes, senderRunning, type PushStore } from './push.ts';
import { pushStoreFromEnv } from './pushRun.ts';
import { validPublicKey } from './pushSend.ts';
import { createSupabaseShareStore, deletesLinks, envSetting, SHARES_PER_CALLER_PER_DAY, shareRoutes, supabaseClientFromEnv, tracksOpening, type ShareStore } from './share.ts';
import {
  createMemoryUsageStore, createSupabaseUsageStore, createUsage, DAY, HOUR, MINUTE, usageSecretFromEnv, type AiBudget, type Usage,
} from './usage.ts';

/** The cloud reader behind /api/extract. */
export type CloudReader = 'gemini' | 'modal';

export interface AppOptions {
  extractor: Extractor | null;
  /** Which reader the extractor is: Gemini, or the open handwriting reader on Modal. */
  cloudReader?: CloudReader;
  /** Wakes the Modal reader while the person prepares a photo. */
  warmReader?: (() => void) | null;
  /**
   * Answers questions from records sent by the device: one model, or several tried in turn (the
   * open model, then its backup). Absent or null: the assistant is off.
   */
  answerer?: Answerer | readonly AskEndpoint[] | null;
  /** Which model answers, so the app can say where the question goes. */
  askProvider?: AskProvider;
  /** The model's name, for a single answerer's route metadata. */
  askModelName?: string | null;
  /** General health questions with no records (Gemini). Absent or null: off. */
  general?: GeneralModel | null;
  /** Starts the open model if it scaled to zero. */
  warmAsk?: (() => void) | null;
  /** AI for every visitor (AI_PUBLIC=true), with no code: the owner accepts the model's cost. */
  aiPublic?: boolean;
  shareStore: ShareStore | null;
  /** Dose reminders by push: where devices are kept, and the VAPID public key. Either null: off. */
  pushStore?: PushStore | null;
  pushPublicKey?: string | null;
  /** New reminder devices one caller may add per day, and everyone together. */
  pushDevicesPerCallerPerDay?: number;
  pushDevicesPerDay?: number;
  /** Shared secret provided by the authenticated gateway for hosted AI requests. */
  accessCode?: string | null;
  /** A code visitors type to use AI, for a site with no gateway in front. */
  aiSignInCode?: string | null;
  localAi?: boolean;
  /**
   * How many proxies in front of this server add to x-forwarded-for. 0 (the default) ignores the
   * header: anyone can send one, so it says nothing unless our own proxy wrote it.
   */
  trustedProxies?: number;
  now?: () => Date;
  /** Requests per client per minute on /api. */
  rateLimit?: number;
  /**
   * AI calls (pages to the cloud reader, record and general questions): per caller per hour, and
   * for the whole server per day (AI_PER_DAY, or EXTRACT_PER_DAY as before).
   */
  extractPerHour?: number;
  extractPerDay?: number;
  /** AI calls one caller may make per day. */
  aiPerCallerPerDay?: number;
  /** AI calls one browser session may make per hour and per day. */
  aiPerSessionPerHour?: number;
  aiPerSessionPerDay?: number;
  /** Times one caller may wake a model per hour (each may start a GPU). */
  warmPerHour?: number;
  /** Share links everyone together may make per day, and one caller. */
  sharesPerDay?: number;
  sharesPerCallerPerDay?: number;
  /** Links one caller may open or check per hour. */
  shareOpensPerHour?: number;
  /** Where the counts are kept. Default: in memory (they start again after a restart). */
  usage?: Usage;
  extractTimeoutMs?: number;
  /** How long a question may wait for the model. Longer for an open model that scales to zero. */
  askTimeoutMs?: number;
  /** Where the built app is. Null serves the API only. */
  staticRoot?: string | null;
}

/**
 * The most any API route reads, above a share (200 KB), except two with their own limits: a page
 * sent to the cloud reader (extract.ts) and a question with its records (MAX_ASK_BODY in ask.ts).
 */
export const MAX_API_BODY = 256 * 1024;
/** The cookie that counts one browser session's AI calls (a random id, nothing else). */
export const AI_LIMIT_COOKIE = 'cv_ai_limit';
const signInBody = z.object({ code: z.string().max(200) }).strict();

/**
 * Who a limit counts: an IPv4 address, or an IPv6 network's first 64 bits. One home, phone or
 * server gets a whole /64 and can pick any address in it, so counting addresses would let one
 * caller make a new one for every request.
 */
export function callerKey(address: string): string {
  const bare = address.trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '').toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(bare);
  if (mapped) return mapped[1];
  if (isIP(bare) !== 6) return bare;
  // Written out in full: "::" stands for as many zero groups as are missing (an IPv4 tail counts as two).
  const [head, tail = ''] = bare.split('::');
  const groups = (part: string) => (part ? part.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g])) : []);
  const left = groups(head);
  const right = bare.includes('::') ? groups(tail) : [];
  const full = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return `${full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** The address that reached us, or the one our own proxies saw: the nth from the right. */
function clientAddress(c: Context, trustedProxies: number): string {
  if (trustedProxies > 0) {
    const hops = (c.req.header('x-forwarded-for') ?? '').split(',').map((h) => h.trim()).filter(Boolean);
    const seen = hops[hops.length - trustedProxies];
    if (seen) return callerKey(seen);
  }
  try {
    return callerKey(getConnInfo(c).remote.address ?? 'unknown');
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
 * The page may run this app's own code and its on-device reader (wasm), and talk to this server.
 * The on-device assistant (WebLLM on WebGPU) also downloads public
 * model files; it sends nothing there. Nothing else: the page holds decrypted records.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // 'wasm-unsafe-eval': the on-device reader and WebLLM's model library are WebAssembly.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  [
    "connect-src 'self' data: blob:",
    // WebLLM's model weights, tokenizer and config: https://huggingface.co/mlc-ai/<model>/resolve/main/...
    // Only that path: the rest of huggingface.co (its upload API) is not a way out for page data.
    'https://huggingface.co/mlc-ai/',
    // Hugging Face answers those with a redirect to its file CDN (cdn-lfs.huggingface.co,
    // cdn-lfs-us-1.huggingface.co, and the Xet store at cas-bridge.xethub.hf.co). A redirect is
    // checked by host only, so these stay whole hosts.
    'https://*.huggingface.co https://*.hf.co',
    // WebLLM's prebuilt model libraries (model_lib, .wasm): its default appConfig fetches them
    // from https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/.
    'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/',
  ].join(' '),
  // No frames at all. Kept explicit: without it frames would fall back to default-src 'self'.
  "frame-src 'none'",
  // The app's own workers (on-device reading, WebLLM's engine), including blob: workers made by libraries.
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
  // Another site cannot load an API answer or a file of this app into its page (as an image or a script).
  'cross-origin-resource-policy': 'same-origin',
};

export function createApp(options: AppOptions): Hono {
  const now = options.now ?? (() => new Date());
  const address = (c: Context) => clientAddress(c, options.trustedProxies ?? 0);
  const allow = rateLimiter(options.rateLimit ?? 60, now);
  // The limits that cost money or fill storage, kept where they survive a restart when they can.
  const usage = options.usage ?? createUsage(createMemoryUsageStore(), { now });
  const aiCallerHour = usage.limiter('ai-caller-hour', options.extractPerHour ?? 30, HOUR);
  const aiCallerDay = usage.limiter('ai-caller-day', options.aiPerCallerPerDay ?? 100, DAY);
  const aiSessionHour = usage.limiter('ai-session-hour', options.aiPerSessionPerHour ?? 20, HOUR);
  const aiSessionDay = usage.limiter('ai-session-day', options.aiPerSessionPerDay ?? 60, DAY);
  const aiDay = usage.limiter('ai-day', options.extractPerDay ?? 300, DAY);
  const warmHour = usage.limiter('warm-caller-hour', options.warmPerHour ?? 20, HOUR);
  const sharesCaller = usage.limiter('share-caller-day', options.sharesPerCallerPerDay ?? SHARES_PER_CALLER_PER_DAY, DAY);
  const sharesAll = usage.limiter('share-day', options.sharesPerDay ?? 2000, DAY);
  const shareOpens = usage.limiter('share-open-hour', options.shareOpensPerHour ?? 120, HOUR);
  const pushCaller = usage.limiter('push-caller-day', options.pushDevicesPerCallerPerDay ?? 10, DAY);
  const pushAll = usage.limiter('push-day', options.pushDevicesPerDay ?? 1000, DAY);
  const access = {
    accessCode: options.accessCode ?? null,
    localAi: options.localAi === true && !options.trustedProxies,
    open: options.aiPublic === true,
    signIn: options.aiPublic ? null : options.aiSignInCode ? createAiSignIn(options.aiSignInCode) : null,
    now,
  };
  // Guessing the code: a few tries per caller, and a cap for everyone together.
  const callerTries = rateLimiter(5, now, 15 * MINUTE);
  const allTries = rateLimiter(200, now, HOUR);
  const https = (c: Context) => new URL(c.req.url).protocol === 'https:'
    || ((options.trustedProxies ?? 0) > 0 && c.req.header('x-forwarded-proto') === 'https');
  const app = new Hono();

  app.onError((_error, c) => c.json({ error: 'Something went wrong on the server.' }, 500));

  app.use('*', async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(name, value);
  });

  // API answers hold answers about records, encrypted passports and revoke tokens: never kept by a
  // browser, a proxy or a shared computer's cache, errors included.
  app.use('/api/*', async (c, next) => {
    await next();
    c.res.headers.set('cache-control', 'no-store');
  });

  app.use('/api/*', async (c, next) => {
    if (!allow(address(c))) {
      c.header('retry-after', '60');
      return c.json({ error: 'Too many requests. Please wait a minute and try again.' }, 429);
    }
    await next();
  });

  // A backstop for every route without a limit of its own: no request may make the server hold a
  // large body in memory. Reading a page (extract.ts) and a record question (ask.ts) have their
  // own, larger limits.
  const tooLarge = (c: Context) => c.json({ error: 'Too much was sent at once.' }, 413);
  const backstop = bodyLimit({ maxSize: MAX_API_BODY, onError: tooLarge });
  const ownLimit = new Set(['/api/extract', '/api/ask']);
  app.use('/api/*', (c, next) => (ownLimit.has(c.req.path) ? next() : backstop(c, next)));

  app.get('/api/health', async (c) => {
    const shareStore = options.shareStore ? await options.shareStore.ping().catch(() => false) : false;
    return c.json({
      ok: true, shareStore,
      cloudReading: options.extractor !== null && aiAvailable(c, access),
      // Which reader it is, so the device names it and prepares the photo for it.
      cloudReader: options.extractor !== null && aiAvailable(c, access) ? options.cloudReader ?? 'gemini' : null,
      assistant: Boolean(options.answerer) && aiAvailable(c, access),
      assistantModel: options.answerer ? options.askProvider ?? null : null,
      // A second copy of the open model answers when the first fails.
      assistantBackup: askEndpoints(options.answerer ?? null).some((e) => e.endpoint === 'backup') && aiAvailable(c, access),
      // General health questions, with no records (POST /api/ask/general).
      general: Boolean(options.general) && aiAvailable(c, access),
      // Whether visitors type the AI access code, and whether this browser already has.
      aiSignIn: Boolean(access.signIn),
      aiSignedIn: signedIn(c, access),
      // Links that open only once, and the time a link was opened (server/schema.sql).
      shareOpenOnce: options.shareStore ? await tracksOpening(options.shareStore) : false,
      // Whether the store may delete links (the service role's rights in server/schema.sql). Without
      // it a link turned off is emptied instead, and /status shows a failure.
      shareRevoke: shareStore ? await deletesLinks(options.shareStore!) : false,
      // Dose reminders by push, while the app is closed (/api/push).
      // Offered only while the sender on Modal is running: without it nothing would be sent.
      push: Boolean(options.pushStore && options.pushPublicKey) && await senderRunning(options.pushStore!, now()),
    });
  });

  // A browser session for the AI limits: a random id in an HttpOnly cookie, nothing else. Clearing
  // it starts a new session, but the limits per address and for the whole server still apply.
  const sessionOf = (c: Context): string => {
    const known = getCookie(c, AI_LIMIT_COOKIE);
    if (known && /^[A-Za-z0-9_-]{22}$/.test(known)) return known;
    const id = randomBytes(16).toString('base64url');
    setCookie(c, AI_LIMIT_COOKIE, id, { httpOnly: true, secure: https(c), sameSite: 'Strict', path: '/api', maxAge: 2 * 24 * 3600 });
    return id;
  };
  // One caller is stopped first, then one browser, so neither can use up the day for everyone.
  const aiBudget: AiBudget = async (c) => {
    const caller = address(c);
    const session = sessionOf(c);
    for (const [counter, key, reason] of [
      [aiCallerHour, caller, 'ai_caller'], [aiCallerDay, caller, 'ai_caller'],
      [aiSessionHour, session, 'ai_session'], [aiSessionDay, session, 'ai_session'],
      [aiDay, 'all', 'ai_day'],
    ] as const) {
      const result = await counter.take(key);
      if (!result.ok) return { reason, retryAfter: result.retryAfter };
    }
    return null;
  };
  const warmBudget = async (c: Context) => (await warmHour.take(address(c))).ok;

  app.post('/api/ai-session', bodyLimit({ maxSize: 1024, onError: tooLarge }), async (c) => {
    if (!access.signIn) return c.json({ error: 'This server has no AI access code.' }, 404);
    if (!sameSiteJson(c)) return c.json({ error: 'Access denied.' }, 401);
    if (!callerTries(address(c)) || !allTries('all')) {
      c.header('retry-after', '900');
      return c.json({ error: 'Too many tries. Please wait 15 minutes and try again.' }, 429);
    }
    const body = signInBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Send only the access code.' }, 400);
    const code = body.data.code.trim();
    if (!code || !access.signIn.check(code)) return c.json({ error: 'That access code is not right.' }, 401);
    setCookie(c, AI_SESSION_COOKIE, access.signIn.issue(now()), {
      httpOnly: true, secure: https(c), sameSite: 'Strict', path: '/api', maxAge: AI_SESSION_HOURS * 3600,
    });
    return c.json({ signedIn: true });
  });
  app.delete('/api/ai-session', (c) => {
    deleteCookie(c, AI_SESSION_COOKIE, { path: '/api', secure: https(c) });
    return c.json({ signedIn: false });
  });

  app.route('/api/extract', extractRoutes({
    extractor: options.extractor,
    warm: options.warmReader ?? null,
    ...access,
    timeoutMs: options.extractTimeoutMs,
    budget: aiBudget,
    warmBudget,
  }));
  app.route('/api/ask', askRoutes({
    answerer: options.answerer ?? null,
    provider: options.askProvider ?? null,
    model: options.askModelName ?? null,
    general: options.general ?? null,
    warm: options.warmAsk ?? null,
    ...access,
    timeoutMs: options.askTimeoutMs,
    // The same budget as cloud reading, for record and general questions: they all cost money.
    budget: aiBudget,
    warmBudget,
  }));
  app.route('/api/share', shareRoutes({
    store: options.shareStore,
    now,
    createBudget: async (c) => {
      const caller = await sharesCaller.take(address(c));
      if (!caller.ok) return { reason: 'caller', retryAfter: caller.retryAfter };
      const all = await sharesAll.take('all');
      return all.ok ? null : { reason: 'all', retryAfter: all.retryAfter };
    },
    openBudget: async (c) => {
      const result = await shareOpens.take(address(c));
      return result.ok ? null : result.retryAfter;
    },
  }));
  app.route('/api/push', pushRoutes({
    store: options.pushStore ?? null,
    publicKey: options.pushPublicKey ?? null,
    now,
    newDeviceBudget: async (c) => {
      const caller = await pushCaller.take(address(c));
      if (!caller.ok) return caller.retryAfter;
      const all = await pushAll.take('all');
      return all.ok ? null : all.retryAfter;
    },
  }));
  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404));

  if (options.staticRoot) {
    // Hashed files never change; the service worker, the app shell and the manifest are checked
    // on every load, so a new deploy is picked up and never points at files that are gone.
    app.use('/*', async (c, next) => {
      await next();
      if (c.res.status !== 200 || c.res.headers.has('cache-control')) return;
      c.res.headers.set('cache-control', staticCacheControl(new URL(c.req.url).pathname));
    });
    app.use('/*', serveStatic({ root: options.staticRoot }));
    // A file that is not there is a 404, never the app shell: an old page asking for a hashed file
    // from a previous deploy must fail loudly, not get HTML (and keep it for a year).
    app.get('*', async (c, next) => {
      if (!isPageAddress(new URL(c.req.url).pathname)) {
        c.header('cache-control', 'no-store');
        return c.text('Not found.', 404);
      }
      await next();
    });
    // Client-side routes such as /share/<id> are served the app shell.
    app.get('*', serveStatic({ root: options.staticRoot, path: 'index.html' }));
  }
  return app;
}

/** A page of the app (/, /passport, /share/<id>), not a file: no /assets/ and no file extension. */
export function isPageAddress(pathname: string): boolean {
  if (pathname.startsWith('/assets/')) return false;
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  return !last.includes('.');
}

/** How long a browser may keep a static file without asking again. */
export function staticCacheControl(pathname: string): string {
  if (pathname.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (pathname.startsWith('/ocr/') || pathname.startsWith('/sample-docs/')) return 'public, max-age=86400';
  return 'no-cache';
}

/** A whole number from the environment, or undefined when it is missing or not one. */
const wholeNumber = (value: string | undefined) => (value && /^\d+$/.test(value.trim()) ? Number(value) : undefined);

/** The access code and limits from the environment. A code that is too short counts as none. */
export function limitsFromEnv(env: NodeJS.ProcessEnv): Pick<AppOptions, 'accessCode' | 'aiSignInCode' | 'aiPublic' | 'localAi' | 'trustedProxies' | 'extractPerHour' | 'extractPerDay' | 'aiPerCallerPerDay' | 'aiPerSessionPerHour' | 'aiPerSessionPerDay'> {
  const code = env.EXTRACT_ACCESS_CODE?.trim() ?? '';
  const signInCode = env.AI_ACCESS_CODE?.trim() ?? '';
  return {
    accessCode: code.length >= MIN_ACCESS_CODE ? code : null,
    aiSignInCode: signInCode.length >= MIN_ACCESS_CODE ? signInCode : null,
    aiPublic: env.AI_PUBLIC?.trim().toLowerCase() === 'true',
    localAi: !code && !signInCode && (!env.TRUSTED_PROXIES?.trim() || wholeNumber(env.TRUSTED_PROXIES) === 0),
    trustedProxies: wholeNumber(env.TRUSTED_PROXIES) ?? 0,
    extractPerHour: wholeNumber(env.EXTRACT_PER_HOUR),
    extractPerDay: wholeNumber(env.AI_PER_DAY) ?? wholeNumber(env.EXTRACT_PER_DAY),
    aiPerCallerPerDay: wholeNumber(env.AI_PER_CALLER_PER_DAY),
    aiPerSessionPerHour: wholeNumber(env.AI_PER_SESSION_PER_HOUR),
    aiPerSessionPerDay: wholeNumber(env.AI_PER_SESSION_PER_DAY),
  };
}

/**
 * Cloud reading (POST /api/extract) sends a photo of a record off the device, so it needs its own
 * yes: CLOUD_READING=modal turns on the open handwriting reader on our Modal account
 * (READ_MODEL_*), CLOUD_READING=gemini turns on Gemini, CLOUD_READING=off keeps it off. Unset, it
 * follows the record assistant: Gemini when Gemini already answers record questions (ASK_PROVIDER
 * unset or gemini, as in local development), off with ASK_PROVIDER=qwen, where GEMINI_* is meant
 * for general questions only.
 */
export function cloudReaderFromEnv(env: NodeJS.ProcessEnv): CloudReader | null {
  const set = env.CLOUD_READING?.trim().toLowerCase();
  if (set) return set === 'gemini' || set === 'modal' ? set : null;
  const provider = env.ASK_PROVIDER?.trim().toLowerCase();
  return !provider || provider === 'gemini' ? 'gemini' : null;
}

/** Whether CLOUD_READING turns on Gemini (kept for callers that only ask about Gemini). */
export function cloudReadingFromEnv(env: NodeJS.ProcessEnv): boolean {
  return cloudReaderFromEnv(env) === 'gemini';
}

/** Supabase when it is set up; otherwise the local file store if SHARE_STORE=local; otherwise none. */
export function shareStoreFromEnv(env: NodeJS.ProcessEnv, client = supabaseClientFromEnv(env)): { store: ShareStore | null; kind: 'supabase' | 'local' | null } {
  if (client) return { store: createSupabaseShareStore(client), kind: 'supabase' };
  if (env.SHARE_STORE === 'local') return { store: createLocalShareStore(env.SHARE_STORE_PATH || DEFAULT_LOCAL_SHARE_PATH), kind: 'local' };
  return { store: null, kind: null };
}

function start() {
  const cloudReader = cloudReaderFromEnv(process.env);
  const modal = cloudReader === 'modal' ? modalReaderFromEnv(process.env) : null;
  const extractor = cloudReader === 'gemini' ? geminiExtractorFromEnv(process.env) : modal?.extractor ?? null;
  const { answerer, provider, timeoutMs: askTimeoutMs, warm: warmAsk, backup, backupIgnored } = answererFromEnv(process.env);
  const general = generalAnswererFromEnv(process.env);
  const supabase = supabaseClientFromEnv(process.env);
  const { store: shareStore, kind } = shareStoreFromEnv(process.env, supabase);
  const limits = limitsFromEnv(process.env);
  // The limits' counts survive a restart in Supabase's usage_counts table (server/schema.sql).
  const usage = createUsage(supabase ? createSupabaseUsageStore(supabase) : createMemoryUsageStore(), { secret: usageSecretFromEnv(process.env) });
  // Only the public key: the private one is the sender's, on Modal (pushRun.ts).
  const pushPublicKey = validPublicKey(envSetting(process.env.VAPID_PUBLIC_KEY)) ? envSetting(process.env.VAPID_PUBLIC_KEY) : null;
  const pushStore = pushPublicKey ? pushStoreFromEnv(process.env, supabase) : null;
  const app = createApp({
    pushStore, pushPublicKey,
    extractor, cloudReader: cloudReader ?? undefined, warmReader: modal?.warm ?? null, extractTimeoutMs: modal?.timeoutMs,
    answerer, askProvider: provider, warmAsk, general, shareStore, ...limits, usage, askTimeoutMs, staticRoot: './dist',
  });
  const port = Number(process.env.PORT ?? 8787);
  serve({ fetch: app.fetch, port }, (info) => {
    console.log(`CareVault server listening on http://localhost:${info.port}`);
    if (provider === 'qwen') console.log(backup ? 'The assistant uses the open model at ASK_MODEL_URL, and ASK_MODEL_BACKUP_URL when it fails.' : 'The assistant uses the open model at ASK_MODEL_URL.');
    if (backupIgnored) console.log('The backup model is off: ASK_MODEL_BACKUP_URL needs ASK_MODEL_BACKUP_KEY and an https address.');
    if (!answerer) console.log(provider === null && process.env.ASK_PROVIDER?.trim() ? 'The assistant is off: ASK_PROVIDER needs ASK_MODEL_URL, ASK_MODEL_KEY and ASK_MODEL_NAME.' : 'The assistant is off: set GEMINI_API_KEY and GEMINI_MODEL, or ASK_PROVIDER=qwen with ASK_MODEL_*.');
    if (modal) console.log('Cloud reading uses the open handwriting reader at READ_MODEL_URL.');
    if (!extractor) {
      console.log(cloudReader === 'gemini' ? 'Cloud reading is off: set GEMINI_API_KEY and GEMINI_MODEL.'
        : cloudReader === 'modal' ? 'Cloud reading is off: CLOUD_READING=modal needs READ_MODEL_URL (https) and READ_MODEL_KEY.'
          : 'Cloud reading is off (set CLOUD_READING=modal for the handwriting reader on Modal).');
    }
    console.log(general ? 'General questions go to Gemini, with no records.' : 'General questions are off: set GEMINI_API_KEY and GEMINI_MODEL.');
    if (extractor || answerer || general) {
      if (limits.aiPublic) console.log('AI is on for every visitor (AI_PUBLIC=true). The limits below bound its cost.');
      else if (limits.aiSignInCode) console.log('AI is for visitors who sign in with AI_ACCESS_CODE.');
      else if (limits.localAi) console.log('AI access is limited to local browser requests.');
      else if (!limits.accessCode) console.log(`Hosted AI is off: set AI_ACCESS_CODE, or a gateway secret in EXTRACT_ACCESS_CODE (at least ${MIN_ACCESS_CODE} characters each).`);
    }
    if (!limits.trustedProxies) console.log('Limits count the address that connects here. Behind a proxy, set TRUSTED_PROXIES to the number of proxies (usually 1).');
    if (kind === 'local') console.log(`Sharing uses the local file store (${process.env.SHARE_STORE_PATH || DEFAULT_LOCAL_SHARE_PATH}): for this machine only.`);
    console.log(pushStore ? 'Dose reminders by push are on; the sender runs on its own (server/pushRun.ts).' : 'Dose reminders by push are off: set VAPID_PUBLIC_KEY and Supabase (or SHARE_STORE=local).');
    if (!shareStore) console.log('Sharing is off: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or SHARE_STORE=local on your own machine.');
    console.log(usage.kind === 'supabase'
      ? 'AI and share limits are counted in Supabase (usage_counts), so they survive a restart.'
      : 'AI and share limits are counted in memory: they start again after a restart. Set up Supabase to keep them.');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
