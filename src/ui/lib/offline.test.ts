import { describe, expect, it, vi } from 'vitest';
import { createOffline, RETRY_DELAYS_S } from './offline';

// A service worker and its registration, as far as offline.ts uses them.
class FakeWorker extends EventTarget {
  constructor(public state: ServiceWorkerState = 'installing') { super(); }
  to(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}
class FakeRegistration extends EventTarget {
  active: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  constructor(public installing: FakeWorker | null) { super(); }
}

function setup() {
  const timers: { fn: () => void; ms: number }[] = [];
  let online: () => void = () => {};
  const registrations: FakeRegistration[] = [];
  const register = vi.fn(async () => {
    const reg = new FakeRegistration(new FakeWorker());
    registrations.push(reg);
    return reg as unknown as ServiceWorkerRegistration;
  });
  const offline = createOffline({
    container: { register } as unknown as ServiceWorkerContainer,
    swUrl: '/sw.js',
    setTimer: (fn, ms) => timers.push({ fn, ms }),
    onOnline: (fn) => { online = fn; },
  });
  return { offline, register, registrations, timers, goOnline: () => online() };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('offline use', () => {
  it('is ready once the worker is activated', () => {
    const { offline } = setup();
    const reg = new FakeRegistration(new FakeWorker());
    const seen: string[] = [];
    offline.subscribe(() => seen.push(offline.status()));
    offline.adopt(reg as unknown as ServiceWorkerRegistration);
    expect(offline.status()).toBe('installing');
    reg.installing!.to('installed');
    reg.installing!.to('activated');
    expect(offline.status()).toBe('ready');
    expect(seen).toEqual(['ready']);
  });

  it('a failed install is tried again later, by registering again, until it works', async () => {
    const { offline, register, registrations, timers } = setup();
    const first = new FakeRegistration(new FakeWorker());
    offline.adopt(first as unknown as ServiceWorkerRegistration);
    first.installing!.to('redundant'); // one file answered 503 while the server woke up
    expect(offline.status()).toBe('failed');
    expect(timers.map((t) => t.ms)).toEqual([RETRY_DELAYS_S[0] * 1000]);

    timers[0].fn();
    await flush();
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
    expect(offline.status()).toBe('installing');
    registrations[0].installing!.to('redundant');
    expect(timers.map((t) => t.ms)).toEqual([10_000, 30_000]);

    timers[1].fn();
    await flush();
    registrations[1].installing!.to('activated');
    expect(offline.status()).toBe('ready');
  });

  it('stops waiting after the last delay, and tries again when back online or when asked', async () => {
    const { offline, register, timers, goOnline } = setup();
    offline.adopt(undefined); // registering itself failed
    for (let i = 0; i < RETRY_DELAYS_S.length; i += 1) {
      timers[i].fn();
      await flush();
      register.mock.results[i].value.then((reg: FakeRegistration) => reg.installing!.to('redundant'));
      await flush();
    }
    expect(timers).toHaveLength(RETRY_DELAYS_S.length);
    expect(offline.status()).toBe('failed');

    goOnline();
    await flush();
    expect(register).toHaveBeenCalledTimes(RETRY_DELAYS_S.length + 1);
    offline.retry();
    await flush();
    expect(register).toHaveBeenCalledTimes(RETRY_DELAYS_S.length + 2);
  });

  it('says so when the browser has no service workers', () => {
    const offline = createOffline({ container: undefined, swUrl: '/sw.js', setTimer: () => {}, onOnline: () => {} });
    expect(offline.status()).toBe('unsupported');
    offline.retry();
    expect(offline.status()).toBe('unsupported');
  });
});
