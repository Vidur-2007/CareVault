// Lock and encrypt: the records on this device are encrypted with a key that the passphrase, or the
// recovery code, opens (services.vault). This file keeps what the lock screen needs before that
// key is open, in this browser's localStorage: when to lock, the count of wrong tries, and, only if
// the owner turned it on, a readable emergency card. No passphrase, hash or key is kept here.
//
// An app lock of an earlier version (v1, below) only hid the screen and kept a PBKDF2 hash of its
// passphrase. It is still read, so that its owner can open the app with that passphrase, then
// choose to encrypt the records or to have no lock. It can no longer be reset without the
// passphrase.

export const LOCK_KEY = 'cv.lock';
export const LOCK_STATE_KEY = 'cv.lockState';
export const LOCK_CARD_KEY = 'cv.lockCard';
/** As VAULT_PASSPHRASE_MIN in src/core/v2/vault/keys.ts, which checks it again. */
export const MIN_PASSPHRASE = 12;

export const IDLE_CHOICES = [1, 5, 15, 30] as const;
export const HIDDEN_CHOICES = [0.5, 1, 5] as const;
export type IdleMinutes = (typeof IDLE_CHOICES)[number];
export type HiddenMinutes = (typeof HIDDEN_CHOICES)[number];

export interface LockOptions {
  /** Lock after this many minutes without a tap, key or scroll. */
  idleMinutes: IdleMinutes;
  /** Lock when the app has been in the background (another tab or app) this long. */
  hiddenMinutes: HiddenMinutes;
  /** Keep a readable emergency card for the lock screen (name, age, blood group, allergies, contact). */
  showEmergency: boolean;
}

/** The app lock of an earlier version: it hid the screen only. */
export interface LegacyLock extends LockOptions {
  v: 1;
  salt: string;
  hash: string;
  iterations: number;
}

export interface LockState {
  /** Wrong passphrases in a row. */
  failures: number;
  lastFailureAt: number | null;
}

/** What the lock screen shows in an emergency, when the owner chose to keep it readable. */
export interface LockCard {
  name: string;
  age: number | null;
  bloodGroup: string;
  allergies: string;
  contact: string;
}

// The emergency card is off by default: when it is on, it is stored readable.
export const DEFAULT_OPTIONS: LockOptions = { idleMinutes: 5, hiddenMinutes: 1, showEmergency: false };
const EMPTY_STATE: LockState = { failures: 0, lastFailureAt: null };

export const LOCK_TEXT = {
  what: 'The app asks for the passphrase when it opens, and again after it has been idle or in the background for a while.',
  on: 'The records on this device are encrypted. Only the passphrase or the recovery code opens them. While the app is locked the key is not in memory, so the records cannot be read, even with the browser’s developer tools or a copy of its files.',
  off: 'Without encryption, anyone who can use this browser, or copy its files, can read every record. Backups and share links are encrypted either way.',
  forgot: 'If the passphrase is forgotten, the recovery code opens the records. Without either, only a backup can bring them back, after erasing what is on this device. Nobody can open them another way, CareVault included.',
  recovery: 'This recovery code is shown once. Write it down or print it, and keep it away from this device. With it, the records can be opened if the passphrase is forgotten.',
  card: 'The name, age, blood group, allergies and emergency contact of the person last opened are then stored readable on this device, so they can be shown while the app is locked.',
  legacy: 'The app lock now encrypts the records. The lock set before only hid the screen, and it could be removed without the passphrase.',
  backupFirst: 'Encrypting changes every record on this device. Save a backup first: if something goes wrong, or the passphrase and the recovery code are both lost, it is the only way back.',
} as const;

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

/** Checks a passphrase against the lock of an earlier version. */
export async function checkLegacyPassphrase(config: LegacyLock, passphrase: string): Promise<boolean> {
  const got = await derive(passphrase, fromB64(config.salt), config.iterations);
  const want = fromB64(config.hash);
  let diff = got.length ^ want.length;
  for (let i = 0; i < Math.min(got.length, want.length); i += 1) diff |= got[i] ^ want[i];
  return diff === 0;
}

const isChoice = <T extends number>(list: readonly T[], value: unknown): value is T => list.includes(value as T);

function readRaw(storage: Storage): Record<string, unknown> | null {
  try {
    const raw: unknown = JSON.parse(storage.getItem(LOCK_KEY) ?? 'null');
    return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function optionsOf(raw: Record<string, unknown> | null, legacy: boolean): LockOptions {
  return {
    idleMinutes: isChoice(IDLE_CHOICES, raw?.idleMinutes) ? raw.idleMinutes : DEFAULT_OPTIONS.idleMinutes,
    hiddenMinutes: isChoice(HIDDEN_CHOICES, raw?.hiddenMinutes) ? raw.hiddenMinutes : DEFAULT_OPTIONS.hiddenMinutes,
    // The old lock showed the card unless it was turned off; it read the records, which were readable.
    showEmergency: legacy ? raw?.showEmergency !== false : raw?.showEmergency === true,
  };
}

/** The lock of an earlier version, if this device still has one. */
export function readLegacyLock(storage: Storage = localStorage): LegacyLock | null {
  const raw = readRaw(storage);
  if (!raw || raw.v !== 1 || typeof raw.salt !== 'string' || typeof raw.hash !== 'string' || !Number.isInteger(raw.iterations)) return null;
  return { v: 1, salt: raw.salt, hash: raw.hash, iterations: raw.iterations as number, ...optionsOf(raw, true) };
}

export function readLockOptions(storage: Storage = localStorage): LockOptions {
  const raw = readRaw(storage);
  return optionsOf(raw, raw?.v === 1);
}

/** Saves when to lock; the hash of a lock of an earlier version goes. */
export function writeLockOptions(options: LockOptions, storage: Storage = localStorage) {
  try {
    storage.setItem(LOCK_KEY, JSON.stringify({ v: 2, ...options }));
  } catch {
    // Kept for this visit only.
  }
}

export function clearLock(storage: Storage = localStorage) {
  try {
    storage.removeItem(LOCK_KEY);
    storage.removeItem(LOCK_STATE_KEY);
    storage.removeItem(LOCK_CARD_KEY);
  } catch {
    // Not available.
  }
}

export function readLockState(storage: Storage = localStorage): LockState {
  try {
    const raw = JSON.parse(storage.getItem(LOCK_STATE_KEY) ?? 'null') as Partial<LockState> | null;
    if (!raw) return EMPTY_STATE;
    return {
      failures: Number.isInteger(raw.failures) && raw.failures! > 0 ? raw.failures! : 0,
      lastFailureAt: typeof raw.lastFailureAt === 'number' ? raw.lastFailureAt : null,
    };
  } catch {
    return EMPTY_STATE;
  }
}

export function writeLockState(state: LockState, storage: Storage = localStorage) {
  try {
    storage.setItem(LOCK_STATE_KEY, JSON.stringify(state));
  } catch {
    // Not available: the wait is not kept.
  }
}

export function readLockCard(storage: Storage = localStorage): LockCard | null {
  try {
    const raw = JSON.parse(storage.getItem(LOCK_CARD_KEY) ?? 'null') as Partial<LockCard> | null;
    if (!raw || typeof raw.name !== 'string') return null;
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    return { name: raw.name, age: typeof raw.age === 'number' ? raw.age : null, bloodGroup: text(raw.bloodGroup), allergies: text(raw.allergies), contact: text(raw.contact) };
  } catch {
    return null;
  }
}

export function writeLockCard(card: LockCard | null, storage: Storage = localStorage) {
  try {
    if (!card) storage.removeItem(LOCK_CARD_KEY);
    else if (storage.getItem(LOCK_CARD_KEY) !== JSON.stringify(card)) storage.setItem(LOCK_CARD_KEY, JSON.stringify(card));
  } catch {
    // Not available: the lock screen shows no card.
  }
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

const RESTORE_NEXT_KEY = 'cv.restoreNext';

/** After erasing from the lock screen to restore a backup: Welcome opens its restore form, once. */
export function askToRestore() {
  try {
    sessionStorage.setItem(RESTORE_NEXT_KEY, '1');
  } catch {
    // Welcome still offers "Restore it here".
  }
}

export function restoreAsked(): boolean {
  try {
    const asked = sessionStorage.getItem(RESTORE_NEXT_KEY) === '1';
    sessionStorage.removeItem(RESTORE_NEXT_KEY);
    return asked;
  } catch {
    return false;
  }
}

/** A recovery code as typed: spaces, dashes and letter case do not matter, and O, I and L are read as 0 and 1 (as in core/v2/vault/keys.ts). */
export const recoveryCodeText = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

/** The allergies line of the emergency card. */
export type AllergiesShown = { state: 'listed'; items: string[] } | { state: 'none_known' } | { state: string } | undefined;

export function allergyText(a: AllergiesShown, loading = false): string {
  if (!a) return loading ? 'Loading…' : 'Not recorded';
  if (a.state === 'listed' && 'items' in a) return a.items.join('; ');
  return a.state === 'none_known' ? 'No known allergies' : 'Not recorded';
}
