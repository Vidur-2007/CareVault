import { describe, expect, it } from 'vitest';
import {
  newRecordsKey, newRecoveryCode, openBytes, openFile, openJson, parseRecoveryCode, placeOf, sealBytes, sealFile, sealJson,
  unwrapWithPassphrase, unwrapWithRecoveryCode, wrapWithPassphrase, wrapWithRecoveryCode,
} from './keys';

const FAST = 1000;

describe('the records key', () => {
  it('opens with the right passphrase only, and cannot be exported once opened', async () => {
    const key = await newRecordsKey();
    const w = await wrapWithPassphrase(key, 'a sentence to remember', FAST);
    expect(await unwrapWithPassphrase(w, 'a sentence to remembe')).toBeNull();
    expect(await unwrapWithPassphrase(w, 'A sentence to remember')).toBeNull();
    const opened = await unwrapWithPassphrase(w, 'a sentence to remember');
    expect(opened).not.toBeNull();
    expect(opened!.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', opened!)).rejects.toThrow();
    // The same key: what one seals, the other opens.
    const place = placeOf('routine', 'm1');
    expect(await openJson(opened!, place, await sealJson(key, place, { a: 1 }))).toEqual({ a: 1 });
  });

  it('opens with the recovery code, typed loosely, and not with another code', async () => {
    const key = await newRecordsKey();
    const code = newRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    const w = await wrapWithRecoveryCode(key, code);
    expect(await unwrapWithRecoveryCode(w, newRecoveryCode())).toBeNull();
    expect(await unwrapWithRecoveryCode(w, 'not a code')).toBeNull();
    expect(await unwrapWithRecoveryCode(w, ` ${code.toLowerCase().replace(/-/g, ' ')} `)).not.toBeNull();
  });

  it('reads O as 0 and I or L as 1 in a recovery code', () => {
    const code = newRecoveryCode();
    const misread = code.replace(/0/g, 'O').replace(/1/g, 'l');
    expect(parseRecoveryCode(misread)).toEqual(parseRecoveryCode(code));
    expect(parseRecoveryCode(code)!.length).toBe(20);
  });

  it('wrapping twice gives different salts and IVs', async () => {
    const key = await newRecordsKey();
    const a = await wrapWithPassphrase(key, 'a sentence to remember', FAST);
    const b = await wrapWithPassphrase(key, 'a sentence to remember', FAST);
    expect(a.salt).not.toBe(b.salt);
    expect(a.wrapped).not.toBe(b.wrapped);
  });
});

describe('sealed values', () => {
  it('use a fresh IV every time', async () => {
    const key = await newRecordsKey();
    const place = placeOf('profiles', 'p1');
    const a = await sealJson(key, place, { name: 'Ramesh Iyer' });
    const b = await sealJson(key, place, { name: 'Ramesh Iyer' });
    expect(Buffer.from(a.subarray(0, 12)).equals(Buffer.from(b.subarray(0, 12)))).toBe(false);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    expect(Buffer.from(a).toString('latin1')).not.toMatch(/Ramesh/);
  });

  it('do not open in another row or table, or when changed', async () => {
    const key = await newRecordsKey();
    const sealed = await sealJson(key, placeOf('routine', 'm1'), { productName: 'Amlodipine 5 mg' });
    await expect(openJson(key, placeOf('routine', 'm2'), sealed)).rejects.toThrow();
    await expect(openJson(key, placeOf('healthEntries', 'm1'), sealed)).rejects.toThrow();
    const changed = new Uint8Array(sealed);
    changed[changed.length - 1] ^= 1;
    await expect(openJson(key, placeOf('routine', 'm1'), changed)).rejects.toThrow();
    await expect(openBytes(await newRecordsKey(), placeOf('routine', 'm1'), sealed)).rejects.toThrow();
  });

  it('keep a file’s bytes and type', async () => {
    const key = await newRecordsKey();
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: 'image/jpeg' });
    const place = placeOf('files', 'd1');
    const back = await openFile(key, place, await sealFile(key, place, blob));
    expect(back.type).toBe('image/jpeg');
    expect([...new Uint8Array(await back.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 1, 2, 3]);
    expect([...await openBytes(key, place, await sealBytes(key, place, new Uint8Array([9])))]).toEqual([9]);
  });
});
