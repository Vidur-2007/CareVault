// Offline use: the service worker that keeps the app on this device. Installing it downloads every
// file of the app at once; if one of them fails (a free server still waking up answers 502 or 503,
// a connection drops), the browser gives up and never tries again on that visit. Here a failed
// install is tried again on its own, a little later each time and as soon as the connection is back,
// and Settings says where it stands, with a button to try now.

export type OfflineStatus = 'unsupported' | 'installing' | 'ready' | 'failed';

/** What Settings says for each status. */
export const OFFLINE_TEXT: Record<OfflineStatus, string> = {
  ready: 'Ready: CareVault opens on this device without a connection. Reading a photo the first time, Ask with AI and share links still need one.',
  installing: 'Getting ready: CareVault is saving its files on this device so it opens without a connection.',
  failed: 'Not ready yet: some files could not be saved on this device. CareVault tries again by itself, and when the connection is back.',
  unsupported: 'Not available in this browser or window (a private window, for example). CareVault works online only here.',
};

/** Seconds before each new try after a failed install; then only when back online or asked. */
export const RETRY_DELAYS_S = [10, 30, 60, 120, 300] as const;

type Listener = () => void;

export interface OfflineControl {
  status(): OfflineStatus;
  subscribe(listener: Listener): () => void;
  /** Tries the install again now (Settings: "Try again"). */
  retry(): void;
}

interface Deps {
  /** navigator.serviceWorker, or undefined when the browser has none (some private windows). */
  container: Pick<ServiceWorkerContainer, 'register'> | undefined;
  swUrl: string;
  setTimer(fn: () => void, ms: number): unknown;
  onOnline(fn: () => void): void;
}

export interface Offline extends OfflineControl {
  /** The registration registerSW made, or undefined when registering failed. */
  adopt(registration: ServiceWorkerRegistration | undefined): void;
}

export function createOffline(deps: Deps): Offline {
  let status: OfflineStatus = deps.container ? 'installing' : 'unsupported';
  const listeners = new Set<Listener>();
  const set = (next: OfflineStatus) => {
    if (next === status) return;
    status = next;
    listeners.forEach((l) => l());
  };
  let registration: ServiceWorkerRegistration | null = null;
  let tries = 0;
  let timer = false;
  if (deps.container) deps.onOnline(() => { if (status === 'failed') void attempt(); });

  const watch = (worker: ServiceWorker | null) => {
    if (!worker) return;
    const check = () => {
      if (worker.state === 'activated' || registration?.active) set('ready');
      else if (worker.state === 'redundant' && !registration?.active) failed();
    };
    worker.addEventListener('statechange', check);
    check();
  };

  const adopt = (reg: ServiceWorkerRegistration | undefined) => {
    if (!reg) return failed();
    registration = reg;
    if (reg.active) {
      tries = 0;
      return set('ready');
    }
    watch(reg.installing ?? reg.waiting);
    reg.addEventListener('updatefound', () => watch(reg.installing));
  };

  // A failed first install leaves no registration behind, so it is registered again.
  async function attempt() {
    if (!deps.container) return;
    timer = false;
    set('installing');
    try {
      adopt(await deps.container.register(deps.swUrl, { scope: '/' }));
    } catch {
      failed();
    }
  }

  function failed() {
    set('failed');
    const delay = RETRY_DELAYS_S[tries];
    tries += 1;
    if (delay !== undefined && !timer) {
      timer = true;
      deps.setTimer(() => void attempt(), delay * 1000);
    }
  }

  return {
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    retry: () => void attempt(),
    adopt,
  };
}

const NONE: OfflineControl = { status: () => 'unsupported', subscribe: () => () => {}, retry: () => {} };
let current: OfflineControl = NONE;

/** Called once from main.tsx in the built app, before registerSW; registerSW hands over its registration. */
export function startOffline(swUrl = '/sw.js'): Offline {
  const offline = createOffline({
    container: typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
    swUrl,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    onOnline: (fn) => window.addEventListener('online', fn),
  });
  current = offline;
  return offline;
}

/** The status for Settings; "unsupported" in tests and in the development server. */
export const offline = (): OfflineControl => current;
