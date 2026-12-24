// The one request this page makes: GET /api/health, the same question the app already asks its
// server when it starts (src/ui/components/serverWake.ts). Only the yes-or-no answers and the
// model's family name are read from the reply; anything else in it is dropped, so nothing secret
// can reach the screen. The last few checks are kept in memory for this tab only.

import { readFeatures, type ServerFeatures } from '../../lib/serverFeatures';

export { readFeatures, type ServerFeatures };

export type ServerCheck =
  /** The server answered with what it can do. */
  | { kind: 'up'; at: number; ms: number; features: ServerFeatures }
  /** Something answered, but not the server yet: a sleeping free host answers 502 or 503, or a page. */
  | { kind: 'waking'; at: number; ms: number }
  /** Nothing answered, with a connection. */
  | { kind: 'unreachable'; at: number; ms: number }
  /** Nothing answered, and the browser says it has no connection. */
  | { kind: 'offline'; at: number; ms: number };

/** An answer slower than this means the server was asleep and had to start. */
export const SLOW_MS = 5000;
/** A server still silent after this long is treated as still waking up. */
export const GIVE_UP_MS = 60_000;
/** Checks kept in this tab's memory. */
export const HISTORY_SIZE = 5;

/** The clocks, replaceable in tests. */
export const clock = {
  elapsed: (): number => performance.now(),
  wall: (): number => Date.now(),
};

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

let history: ServerCheck[] = [];

/** Newest first, this tab only. */
export const recentChecks = (): readonly ServerCheck[] => history;

export function forgetChecksForTests() {
  history = [];
}

/** Asks the server once, times it, and keeps the result in this tab's history. Never rejects. */
export async function checkServer(): Promise<ServerCheck> {
  const at = clock.wall();
  const start = clock.elapsed();
  const took = () => Math.max(0, Math.round(clock.elapsed() - start));
  let result: ServerCheck;
  try {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(GIVE_UP_MS) : undefined;
    const response = await fetch('/api/health', { cache: 'no-store', headers: { accept: 'application/json' }, signal });
    const json = response.ok && (response.headers.get('content-type') ?? '').includes('application/json');
    const features = json ? readFeatures(await response.json().catch(() => null)) : null;
    result = features ? { kind: 'up', at, ms: took(), features } : { kind: 'waking', at, ms: took() };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    result = { kind: timedOut ? 'waking' : offline() ? 'offline' : 'unreachable', at, ms: took() };
  }
  history = [result, ...history].slice(0, HISTORY_SIZE);
  return result;
}

/** 240 -> '240 ms', 12345 -> '12.3 s'. */
export function formatMs(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The wall-clock time of a check, e.g. '10:42:05 am'. */
export function formatClock(at: number): string {
  const d = new Date(at);
  const h = d.getHours();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${two(d.getMinutes())}:${two(d.getSeconds())} ${h < 12 ? 'am' : 'pm'}`;
}
