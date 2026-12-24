// The app lock: a passphrase asked for when the app opens, and again after it has been idle or hidden
// for a while. Only a salted PBKDF2 hash of the passphrase is kept, in this browser's localStorage.
// The lock hides the screen on this device; it does not encrypt the records, so a reset can
// always open them again: nobody is locked out of their own records.

export const LOCK_KEY = 'cv.lock';
export const LOCK_STATE_KEY = 'cv.lockState';
export const MIN_PASSPHRASE = 6;
// OWASP Password Storage Cheat Sheet: PBKDF2-HMAC-SHA256, 600,000 iterations (as for backups). A lock
// made with fewer is made again with this many the next time it is opened.
export const PBKDF2_ITERATIONS = 600_000;

export const IDLE_CHOICES = [1, 5, 15, 30] as const;
export const HIDDEN_CHOICES = [0.5, 1, 5] as const;
export type IdleMinutes = (typeof IDLE_CHOICES)[number];
export type HiddenMinutes = (typeof HIDDEN_CHOICES)[number];

export interface LockOptions {
  /** Lock after this many minutes without a tap, key or scroll. */
  idleMinutes: IdleMinutes;
  /** Lock when the app has been in the background (another tab or app) this long. */
  hiddenMinutes: HiddenMinutes;
  /** Show the emergency card (name, blood group, allergies, emergency contact) on the lock screen. */
  showEmergency: boolean;
}

export interface LockConfig extends LockOptions {
  v: 1;
  salt: string;
  hash: string;
  iterations: number;
}

export interface LockState {
  /** Wrong passphrases in a row. */
  failures: number;
  lastFailureAt: number | null;
  /** When the lock was last reset with "Forgot the passphrase?", ISO time. */
  resetAt: string | null;
}

export const DEFAULT_OPTIONS: LockOptions = { idleMinutes: 5, hiddenMinutes: 1, showEmergency: true };
const EMPTY_STATE: LockState = { failures: 0, lastFailureAt: null, resetAt: null };

export const LOCK_TEXT = {
  what: 'The app asks for this passphrase when it opens, and again after it has been idle or in the background for a while.',
  limits: 'The lock hides the screen; it does not encrypt the records. Someone who can use this browser’s developer tools, or copy its files, can still read them. Backups and share links are encrypted separately.',
  forgot: 'If the passphrase is forgotten, the lock can be reset from the lock screen. Resetting removes the lock only: the records stay as they are.',
  reset: 'This is a reset of the app lock. It removes the passphrase from this device so the app opens without one. Your records are not deleted or changed. Anyone holding this device can then open the app, so set a new passphrase in Settings afterwards.',
} as const;

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(passphrase: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, material, 256);
  return new Uint8Array(bits);
}

export function passphraseProblem(passphrase: string, again: string): string | null {
  if (passphrase.trim().length < MIN_PASSPHRASE) return `Use at least ${MIN_PASSPHRASE} characters.`;
  if (passphrase !== again) return 'The two passphrases are not the same.';
  return null;
}

export async function makeLock(passphrase: string, options: LockOptions, iterations = PBKDF2_ITERATIONS): Promise<LockConfig> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { v: 1, salt: toB64(salt), hash: toB64(await derive(passphrase, salt, iterations)), iterations, ...options };
}

export async function checkPassphrase(config: LockConfig, passphrase: string): Promise<boolean> {
  const got = await derive(passphrase, fromB64(config.salt), config.iterations);
  const want = fromB64(config.hash);
  let diff = got.length ^ want.length;
  for (let i = 0; i < Math.min(got.length, want.length); i += 1) diff |= got[i] ^ want[i];
  return diff === 0;
}

/** Whether a lock was made with fewer rounds than `target`, so it should be made again on unlocking. */
export const needsRehash = (config: LockConfig, target = PBKDF2_ITERATIONS) => config.iterations < target;

const isChoice = <T extends number>(list: readonly T[], value: unknown): value is T => list.includes(value as T);

export function readLock(storage: Storage = localStorage): LockConfig | null {
  try {
    const raw = JSON.parse(storage.getItem(LOCK_KEY) ?? 'null') as Partial<LockConfig> | null;
    if (!raw || raw.v !== 1 || typeof raw.salt !== 'string' || typeof raw.hash !== 'string' || !Number.isInteger(raw.iterations)) return null;
    return {
      v: 1, salt: raw.salt, hash: raw.hash, iterations: raw.iterations!,
      idleMinutes: isChoice(IDLE_CHOICES, raw.idleMinutes) ? raw.idleMinutes : DEFAULT_OPTIONS.idleMinutes,
      hiddenMinutes: isChoice(HIDDEN_CHOICES, raw.hiddenMinutes) ? raw.hiddenMinutes : DEFAULT_OPTIONS.hiddenMinutes,
      showEmergency: raw.showEmergency !== false,
    };
  } catch {
    return null;
  }
}

export function writeLock(config: LockConfig | null, storage: Storage = localStorage) {
  if (config) storage.setItem(LOCK_KEY, JSON.stringify(config));
  else storage.removeItem(LOCK_KEY);
}

export function readLockState(storage: Storage = localStorage): LockState {
  try {
    const raw = JSON.parse(storage.getItem(LOCK_STATE_KEY) ?? 'null') as Partial<LockState> | null;
    if (!raw) return EMPTY_STATE;
    return {
      failures: Number.isInteger(raw.failures) && raw.failures! > 0 ? raw.failures! : 0,
      lastFailureAt: typeof raw.lastFailureAt === 'number' ? raw.lastFailureAt : null,
      resetAt: typeof raw.resetAt === 'string' ? raw.resetAt : null,
    };
  } catch {
    return EMPTY_STATE;
  }
}

export function writeLockState(state: LockState, storage: Storage = localStorage) {
  storage.setItem(LOCK_STATE_KEY, JSON.stringify(state));
}

/** Seconds to wait before the next try: none for the first 5 wrong tries, then 30 s doubling to 5 minutes. */
export function waitAfter(failures: number): number {
  if (failures < 5) return 0;
  return Math.min(300, 30 * 2 ** (failures - 5));
}

/** Seconds still to wait at `now`, 0 when a try is allowed. */
export function secondsToWait(state: LockState, now: number): number {
  if (!state.lastFailureAt) return 0;
  return Math.max(0, Math.ceil((state.lastFailureAt + waitAfter(state.failures) * 1000 - now) / 1000));
}

/** Whether the app should lock now, given when it was last used and when it went to the background. */
export function shouldLock(options: Pick<LockOptions, 'idleMinutes' | 'hiddenMinutes'>, now: number, lastActivity: number, hiddenSince: number | null): boolean {
  if (now - lastActivity >= options.idleMinutes * 60_000) return true;
  return hiddenSince !== null && now - hiddenSince >= options.hiddenMinutes * 60_000;
}

export const minutesLabel = (m: number) => (m < 1 ? `${m * 60} seconds` : m === 1 ? '1 minute' : `${m} minutes`);
