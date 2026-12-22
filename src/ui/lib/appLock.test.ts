import { afterEach, describe, expect, it } from 'vitest';
import {
  checkPassphrase, DEFAULT_OPTIONS, LOCK_KEY, LOCK_STATE_KEY, makeLock, passphraseProblem, readLock, readLockState,
  secondsToWait, shouldLock, waitAfter, writeLock,
} from './appLock';

afterEach(() => {
  localStorage.removeItem(LOCK_KEY);
  localStorage.removeItem(LOCK_STATE_KEY);
});

describe('the app lock passphrase', () => {
  it('keeps only a salted hash, and checks the passphrase against it', async () => {
    const lock = await makeLock('blue river stone', DEFAULT_OPTIONS, 1000);
    expect(JSON.stringify(lock)).not.toContain('blue river stone');
    expect(lock.salt).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(await checkPassphrase(lock, 'blue river stone')).toBe(true);
    expect(await checkPassphrase(lock, 'blue river ston')).toBe(false);
    expect(await checkPassphrase(lock, '')).toBe(false);
    // The same passphrase twice gives different salts and hashes.
    const other = await makeLock('blue river stone', DEFAULT_OPTIONS, 1000);
    expect(other.salt).not.toBe(lock.salt);
    expect(other.hash).not.toBe(lock.hash);
  });

  it('is at least 6 characters, typed the same twice', () => {
    expect(passphraseProblem('abc', 'abc')).toMatch(/at least 6/);
    expect(passphraseProblem('      ', '      ')).toMatch(/at least 6/);
    expect(passphraseProblem('abcdef', 'abcdeg')).toMatch(/not the same/);
    expect(passphraseProblem('abcdef', 'abcdef')).toBeNull();
  });

  it('reads back what was stored; anything else is no lock', async () => {
    const lock = await makeLock('blue river stone', { idleMinutes: 15, hiddenMinutes: 5, showEmergency: false }, 1000);
    writeLock(lock);
    expect(readLock()).toEqual(lock);
    localStorage.setItem(LOCK_KEY, '{"v":1}');
    expect(readLock()).toBeNull();
    localStorage.setItem(LOCK_KEY, 'not json');
    expect(readLock()).toBeNull();
    // Unknown timings fall back to the defaults.
    localStorage.setItem(LOCK_KEY, JSON.stringify({ ...lock, idleMinutes: 7, hiddenMinutes: 99 }));
    expect(readLock()).toMatchObject({ idleMinutes: 5, hiddenMinutes: 1 });
    localStorage.setItem(LOCK_STATE_KEY, 'junk');
    expect(readLockState()).toEqual({ failures: 0, lastFailureAt: null, resetAt: null });
  });
});

describe('waiting after wrong tries', () => {
  it('none for 5 tries, then 30 seconds doubling up to 5 minutes', () => {
    expect([0, 4].map(waitAfter)).toEqual([0, 0]);
    expect([5, 6, 7, 8, 9, 20].map(waitAfter)).toEqual([30, 60, 120, 240, 300, 300]);
    expect(secondsToWait({ failures: 5, lastFailureAt: 1_000_000, resetAt: null }, 1_010_000)).toBe(20);
    expect(secondsToWait({ failures: 5, lastFailureAt: 1_000_000, resetAt: null }, 1_031_000)).toBe(0);
    expect(secondsToWait({ failures: 2, lastFailureAt: 1_000_000, resetAt: null }, 1_000_000)).toBe(0);
  });
});

describe('when the app locks itself', () => {
  const options = { idleMinutes: 5, hiddenMinutes: 1 } as const;
  it('after the idle minutes without use, or the minutes in the background', () => {
    const t = 10_000_000;
    expect(shouldLock(options, t + 4 * 60_000, t, null)).toBe(false);
    expect(shouldLock(options, t + 5 * 60_000, t, null)).toBe(true);
    expect(shouldLock(options, t + 50_000, t, t + 10_000)).toBe(false);
    expect(shouldLock(options, t + 70_000, t, t + 10_000)).toBe(true);
  });
});
