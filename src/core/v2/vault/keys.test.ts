import { describe, expect, it } from 'vitest';
import {
  blindValue, keysFromSecret, newRecordsSecret, newRecoveryCode, openBytes, openFile, openJson, parseRecoveryCode, placeOf,
  sealBytes, sealFile, sealJson, unwrapWithPassphrase, unwrapWithRecoveryCode, wrapWithPassphrase, wrapWithRecoveryCode,
} from './keys';

const FAST = 1000;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

describe('the records secret', () => {
  it('opens with the right passphrase only', async () => {
    const secret = newRecordsSecret();
    const w = await wrapWithPassphrase(secret, 'a sentence to remember', FAST);
    expect(await unwrapWithPassphrase(w, 'a sentence to remembe')).toBeNull();
    expect(await unwrapWithPassphrase(w, 'A sentence to remember')).toBeNull();
    expect(same((await unwrapWithPassphrase(w, 'a sentence to remember'))!, secret)).toBe(true);
    expect(w.wrapped).not.toContain(btoa(String.fromCharCode(...secret)));
  });

  it('opens with the recovery code, typed loosely, and not with another code', async () => {
    const secret = newRecordsSecret();
    const code = newRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    const w = await wrapWithRecoveryCode(secret, code);
    expect(await unwrapWithRecoveryCode(w, newRecoveryCode())).toBeNull();
    expect(await unwrapWithRecoveryCode(w, 'not a code')).toBeNull();
    expect(same((await unwrapWithRecoveryCode(w, ` ${code.toLowerCase().replace(/-/g, ' ')} `))!, secret)).toBe(true);
  });

  it('reads O as 0 and I or L as 1 in a recovery code', () => {
    const code = newRecoveryCode();
    const misread = code.replace(/0/g, 'O').replace(/1/g, 'l');
    expect(parseRecoveryCode(misread)).toEqual(parseRecoveryCode(code));
    expect(parseRecoveryCode(code)!.length).toBe(20);
  });

  it('wrapping twice gives different salts and IVs', async () => {
    const secret = newRecordsSecret();
    const a = await wrapWithPassphrase(secret, 'a sentence to remember', FAST);
    const b = await wrapWithPassphrase(secret, 'a sentence to remember', FAST);
    expect(a.salt).not.toBe(b.salt);
    expect(a.wrapped).not.toBe(b.wrapped);
  });

  it('makes keys that cannot be exported, and the same keys every time', async () => {
    const secret = newRecordsSecret();
    const one = await keysFromSecret(secret);
    const two = await keysFromSecret(secret);
    expect(one.aes.extractable).toBe(false);
    expect(one.hmac.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', one.aes)).rejects.toThrow();
    const place = placeOf('routine', 'm1');
    expect(await openJson(two.aes, place, await sealJson(one.aes, place, { a: 1 }))).toEqual({ a: 1 });
    expect(await blindValue(one.hmac, 'sample-profile-ramesh')).toBe(await blindValue(two.hmac, 'sample-profile-ramesh'));
  });
});

describe('blinded ids', () => {
  it('match for equal ids, hide the id, and differ between devices', async () => {
    const keys = await keysFromSecret(newRecordsSecret());
    const other = await keysFromSecret(newRecordsSecret());
    const id = await blindValue(keys.hmac, 'sample-med-amlodipine-10');
    expect(id).toMatch(/^h:[A-Za-z0-9_-]{24}$/);
    expect(id).not.toMatch(/amlodipine/i);
    expect(await blindValue(keys.hmac, 'sample-med-amlodipine-5')).not.toBe(id);
    expect(await blindValue(other.hmac, 'sample-med-amlodipine-10')).not.toBe(id);
  });
});

describe('sealed values', () => {
  it('use a fresh IV every time', async () => {
    const { aes } = await keysFromSecret(newRecordsSecret());
    const place = placeOf('profiles', 'p1');
    const a = await sealJson(aes, place, { name: 'Ramesh Iyer' });
    const b = await sealJson(aes, place, { name: 'Ramesh Iyer' });
    expect(same(a.subarray(0, 12), b.subarray(0, 12))).toBe(false);
    expect(same(a, b)).toBe(false);
    expect(Buffer.from(a).toString('latin1')).not.toMatch(/Ramesh/);
  });

  it('do not open in another row or table, or when changed', async () => {
    const { aes } = await keysFromSecret(newRecordsSecret());
    const sealed = await sealJson(aes, placeOf('routine', 'm1'), { productName: 'Amlodipine 5 mg' });
    await expect(openJson(aes, placeOf('routine', 'm2'), sealed)).rejects.toThrow();
    await expect(openJson(aes, placeOf('healthEntries', 'm1'), sealed)).rejects.toThrow();
    const changed = new Uint8Array(sealed);
    changed[changed.length - 1] ^= 1;
    await expect(openJson(aes, placeOf('routine', 'm1'), changed)).rejects.toThrow();
    const otherKeys = await keysFromSecret(newRecordsSecret());
    await expect(openBytes(otherKeys.aes, placeOf('routine', 'm1'), sealed)).rejects.toThrow();
  });

  it('keep a file’s id, bytes and type', async () => {
    const { aes } = await keysFromSecret(newRecordsSecret());
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: 'image/jpeg' });
    const place = placeOf('files', 'h:x');
    const back = await openFile(aes, place, await sealFile(aes, place, 'doc-1', blob));
    expect(back.id).toBe('doc-1');
    expect(back.blob.type).toBe('image/jpeg');
    expect([...new Uint8Array(await back.blob.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 1, 2, 3]);
    expect([...await openBytes(aes, place, await sealBytes(aes, place, new Uint8Array([9])))]).toEqual([9]);
  });
});
