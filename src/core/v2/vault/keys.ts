// The records keys: one random 256-bit secret, from which HKDF-SHA-256 makes the AES-GCM key that
// encrypts every record and file on this device, and the HMAC-SHA-256 key that hides the ids
// IndexedDB looks rows up by. The secret is never stored as it is: it is kept encrypted twice,
// once with a key made from the passphrase (PBKDF2-HMAC-SHA-256) and once with a key made from the
// recovery code (HKDF-SHA-256, the code being 160 random bits). Opened, it becomes two CryptoKeys
// that cannot be exported, held in memory only, and its bytes are overwritten.
//
// Each sealed value has a fresh random 12-byte IV, and is bound to where it is stored (its table
// and key) as AES-GCM additional data, so a sealed row cannot be moved to another row.

export const VAULT_FORMAT = 1;
// OWASP Password Storage Cheat Sheet: PBKDF2-HMAC-SHA256, 600,000 iterations (as for backups).
export const VAULT_ITERATIONS = 600_000;
/** As for backups: a key made from a passphrase is only as strong as the passphrase. */
export const VAULT_PASSPHRASE_MIN = 12;

const IV_BYTES = 12;
const SECRET_BYTES = 32;
const RECOVERY_BYTES = 20;
// Crockford's base32: no I, L, O or U, so the code is hard to misread.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The secret, encrypted with a key made from the passphrase or the recovery code. */
export interface WrappedKey {
  salt: string;
  iv: string;
  wrapped: string;
  /** PBKDF2 rounds; absent for the recovery code (HKDF). */
  iterations?: number;
}

/** What an unlocked tab holds: neither key can be exported. */
export interface RecordsKeys {
  /** Seals and opens rows and files. */
  aes: CryptoKey;
  /** Hides ids (blind). */
  hmac: CryptoKey;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export const toB64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** A new secret. Overwrite it (fill(0)) once it is wrapped and turned into keys. */
export const newRecordsSecret = (): Uint8Array => random(SECRET_BYTES);

/** The two keys made from the secret. */
export async function keysFromSecret(secret: Uint8Array): Promise<RecordsKeys> {
  const material = await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveKey']);
  const salt = enc.encode('carevault records v1');
  const aes = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: enc.encode('aes-gcm records') as BufferSource },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
  const hmac = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: enc.encode('hmac ids') as BufferSource },
    material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign'],
  );
  return { aes, hmac };
}

async function passphraseKek(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

async function recoveryKek(code: Uint8Array, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', code as BufferSource, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: enc.encode('carevault recovery code v1') },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

const PASS_AD = enc.encode('carevault records secret v1: passphrase');
const RECOVERY_AD = enc.encode('carevault records secret v1: recovery code');

async function wrapWith(secret: Uint8Array, kek: CryptoKey, ad: Uint8Array, salt: Uint8Array, iterations?: number): Promise<WrappedKey> {
  const iv = random(IV_BYTES);
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: ad as BufferSource }, kek, secret as BufferSource));
  return { salt: toB64(salt), iv: toB64(iv), wrapped: toB64(wrapped), ...(iterations ? { iterations } : {}) };
}

async function unwrapWith(w: WrappedKey, kek: CryptoKey, ad: Uint8Array): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64(w.iv) as BufferSource, additionalData: ad as BufferSource }, kek, fromB64(w.wrapped) as BufferSource,
    ));
  } catch {
    // AES-GCM fails on a wrong passphrase or code: that is the check, nothing else is kept.
    return null;
  }
}

export async function wrapWithPassphrase(secret: Uint8Array, passphrase: string, iterations = VAULT_ITERATIONS): Promise<WrappedKey> {
  const salt = random(16);
  return wrapWith(secret, await passphraseKek(passphrase, salt, iterations), PASS_AD, salt, iterations);
}

/** The secret, or null when the passphrase is wrong. */
export async function unwrapWithPassphrase(w: WrappedKey, passphrase: string): Promise<Uint8Array | null> {
  return unwrapWith(w, await passphraseKek(passphrase, fromB64(w.salt), w.iterations ?? VAULT_ITERATIONS), PASS_AD);
}

/** A new recovery code: 160 random bits as 8 groups of 4 characters, "7K3Q-…". */
export function newRecoveryCode(): string {
  const bytes = random(RECOVERY_BYTES);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

/** The code's 20 bytes, or null when it is not a recovery code. Spaces, dashes and case do not matter; O reads as 0, I and L as 1. */
export function parseRecoveryCode(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length !== 32 || [...clean].some((c) => !ALPHABET.includes(c))) return null;
  const out = new Uint8Array(RECOVERY_BYTES);
  let bits = 0;
  let value = 0;
  let i = 0;
  for (const c of clean) {
    value = ((value << 5) | ALPHABET.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out[i++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return out;
}

export async function wrapWithRecoveryCode(secret: Uint8Array, code: string): Promise<WrappedKey> {
  const bytes = parseRecoveryCode(code);
  if (!bytes) throw new Error('Not a recovery code.');
  const salt = random(16);
  return wrapWith(secret, await recoveryKek(bytes, salt), RECOVERY_AD, salt);
}

/** The secret, or null when the code is wrong. */
export async function unwrapWithRecoveryCode(w: WrappedKey, code: string): Promise<Uint8Array | null> {
  const bytes = parseRecoveryCode(code);
  if (!bytes) return null;
  return unwrapWith(w, await recoveryKek(bytes, fromB64(w.salt)), RECOVERY_AD);
}

/** An id (or any key value) as stored when encrypted: its HMAC, so equal ids still match. */
export async function blindValue(hmac: CryptoKey, value: unknown): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', hmac, enc.encode(JSON.stringify(value)) as BufferSource));
  return `h:${toB64(mac.subarray(0, 18)).replace(/\+/g, '-').replace(/\//g, '_')}`;
}

/** Where a sealed value is stored, bound into its ciphertext. */
export const placeOf = (table: string, key: unknown) => enc.encode(`${table}\u0000${JSON.stringify(key)}`);

/** IV followed by the AES-GCM ciphertext and tag. */
export async function sealBytes(key: CryptoKey, place: Uint8Array, plain: Uint8Array): Promise<Uint8Array> {
  const iv = random(IV_BYTES);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: place as BufferSource }, key, plain as BufferSource));
  const out = new Uint8Array(IV_BYTES + ct.length);
  out.set(iv);
  out.set(ct, IV_BYTES);
  return out;
}

/** Throws when the key is wrong, or the value was changed or moved. */
export async function openBytes(key: CryptoKey, place: Uint8Array, sealed: Uint8Array): Promise<Uint8Array> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: sealed.subarray(0, IV_BYTES) as BufferSource, additionalData: place as BufferSource },
    key, sealed.subarray(IV_BYTES) as BufferSource,
  );
  return new Uint8Array(plain);
}

export async function sealJson(key: CryptoKey, place: Uint8Array, value: unknown): Promise<Uint8Array> {
  return sealBytes(key, place, enc.encode(JSON.stringify(value)));
}

export async function openJson<T>(key: CryptoKey, place: Uint8Array, sealed: Uint8Array): Promise<T> {
  return JSON.parse(dec.decode(await openBytes(key, place, sealed))) as T;
}

/** A file: its id, type and bytes, sealed together. */
export async function sealFile(key: CryptoKey, place: Uint8Array, id: string, blob: Blob): Promise<Uint8Array> {
  const head = enc.encode(JSON.stringify({ id, type: blob.type }));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const plain = new Uint8Array(4 + head.length + bytes.length);
  new DataView(plain.buffer).setUint32(0, head.length);
  plain.set(head, 4);
  plain.set(bytes, 4 + head.length);
  return sealBytes(key, place, plain);
}

export async function openFile(key: CryptoKey, place: Uint8Array, sealed: Uint8Array): Promise<{ id: string; blob: Blob }> {
  const plain = await openBytes(key, place, sealed);
  const n = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
  const { id, type } = JSON.parse(dec.decode(plain.subarray(4, 4 + n))) as { id: string; type: string };
  return { id, blob: new Blob([plain.subarray(4 + n) as BlobPart], { type }) };
}
