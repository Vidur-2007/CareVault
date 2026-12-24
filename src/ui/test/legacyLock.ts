// Tests only: a lock as an earlier version of CareVault stored it (lib/appLock.ts LegacyLock).
import type { LockOptions } from '../lib/appLock';

/** A lock as an earlier version stored it: a salted PBKDF2 hash of the passphrase. */
export async function legacyLock(passphrase: string, options: Partial<LockOptions> = {}, iterations = 1000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const hash = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, 256));
  const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
  return { v: 1, salt: b64(salt), hash: b64(hash), iterations, idleMinutes: 5, hiddenMinutes: 1, showEmergency: true, ...options };
}
