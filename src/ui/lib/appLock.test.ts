import { afterEach, describe, expect, it } from 'vitest';
import {
  checkLegacyPassphrase, clearLock, DEFAULT_OPTIONS, LOCK_CARD_KEY, LOCK_KEY, LOCK_STATE_KEY, LOCK_TEXT, MIN_PASSPHRASE, passphraseProblem,
  readLegacyLock, readLockCard, readLockOptions, readLockState, recoveryCodeText, secondsToWait, shouldLock, waitAfter, writeLockCard,
  writeLockOptions,
} from './appLock';
import { legacyLock } from '../test/legacyLock';

afterEach(() => clearLock());

describe('the passphrase', () => {
  it('is at least 12 characters, typed the same twice', () => {
    expect(MIN_PASSPHRASE).toBe(12);
    expect(passphraseProblem('blue river', 'blue river')).toMatch(/at least 12/);
    expect(passphraseProblem('            ', '            ')).toMatch(/at least 12/);
    expect(passphraseProblem('blue river stone', 'blue river ston')).toMatch(/not the same/);
    expect(passphraseProblem('blue river stone', 'blue river stone')).toBeNull();
  });

  it('a recovery code is compared without spaces, dashes, capitals or look-alike letters', () => {
    expect(recoveryCodeText('abcd-efgh ijkl mnop')).toBe(recoveryCodeText('ABCDEFGH1JK1MN0P'));
    expect(recoveryCodeText('0O1IL')).toBe('00111');
  });
});

describe('what is stored for the lock screen', () => {
  it('when to lock, with no passphrase, hash or key', () => {
    writeLockOptions({ idleMinutes: 15, hiddenMinutes: 5, showEmergency: false });
    expect(JSON.parse(localStorage.getItem(LOCK_KEY)!)).toEqual({ v: 2, idleMinutes: 15, hiddenMinutes: 5, showEmergency: false });
    expect(readLockOptions()).toEqual({ idleMinutes: 15, hiddenMinutes: 5, showEmergency: false });
    expect(readLegacyLock()).toBeNull();
  });

  it('the emergency card is off unless it was turned on; unknown timings fall back to the defaults', () => {
    expect(readLockOptions()).toEqual(DEFAULT_OPTIONS);
    expect(DEFAULT_OPTIONS.showEmergency).toBe(false);
    localStorage.setItem(LOCK_KEY, JSON.stringify({ v: 2, idleMinutes: 7, hiddenMinutes: 99 }));
    expect(readLockOptions()).toEqual(DEFAULT_OPTIONS);
    localStorage.setItem(LOCK_KEY, 'not json');
    expect(readLockOptions()).toEqual(DEFAULT_OPTIONS);
    localStorage.setItem(LOCK_STATE_KEY, 'junk');
    expect(readLockState()).toEqual({ failures: 0, lastFailureAt: null });
  });

  it('the readable card is kept only when written, and goes with the lock', () => {
    expect(readLockCard()).toBeNull();
    writeLockCard({ name: 'A Person', age: 40, bloodGroup: 'O+', allergies: 'None', contact: 'Someone' });
    expect(readLockCard()).toMatchObject({ name: 'A Person', age: 40 });
    writeLockCard(null);
    expect(localStorage.getItem(LOCK_CARD_KEY)).toBeNull();
  });
});

describe('a lock of an earlier version', () => {
  it('is still read, and its passphrase checked against its hash', async () => {
    localStorage.setItem(LOCK_KEY, JSON.stringify(await legacyLock('blue river stone', { showEmergency: false })));
    const old = readLegacyLock()!;
    expect(old).toMatchObject({ v: 1, iterations: 1000, showEmergency: false });
    expect(await checkLegacyPassphrase(old, 'blue river stone')).toBe(true);
    expect(await checkLegacyPassphrase(old, 'blue river ston')).toBe(false);
    expect(await checkLegacyPassphrase(old, '')).toBe(false);
    // Its options carry over; the card stays as its owner had it (it was on unless turned off).
    expect(readLockOptions()).toMatchObject({ showEmergency: false });
    localStorage.setItem(LOCK_KEY, JSON.stringify(await legacyLock('blue river stone')));
    expect(readLockOptions()).toMatchObject({ showEmergency: true });
    // Saving the options removes the hash.
    writeLockOptions(readLockOptions());
    expect(readLegacyLock()).toBeNull();
    expect(localStorage.getItem(LOCK_KEY)).not.toContain('hash');
  });

  it('anything else is no lock', () => {
    localStorage.setItem(LOCK_KEY, '{"v":1}');
    expect(readLegacyLock()).toBeNull();
  });
});

describe('the words', () => {
  it('say what happens without encryption, and that there is no reset', () => {
    expect(LOCK_TEXT.off).toMatch(/Without encryption, anyone who can use this browser, or copy its files, can read every record/);
    expect(LOCK_TEXT.forgot).toMatch(/recovery code/);
    expect(LOCK_TEXT.forgot).toMatch(/only a backup/);
    expect(Object.values(LOCK_TEXT).join(' ')).not.toMatch(/\b(safe|unsafe|reset)\b/i);
  });
});

describe('waiting after wrong tries', () => {
  it('none for 5 tries, then 30 seconds doubling up to 5 minutes', () => {
    expect([0, 4].map(waitAfter)).toEqual([0, 0]);
    expect([5, 6, 7, 8, 9, 20].map(waitAfter)).toEqual([30, 60, 120, 240, 300, 300]);
    expect(secondsToWait({ failures: 5, lastFailureAt: 1_000_000 }, 1_010_000)).toBe(20);
    expect(secondsToWait({ failures: 5, lastFailureAt: 1_000_000 }, 1_031_000)).toBe(0);
    expect(secondsToWait({ failures: 2, lastFailureAt: 1_000_000 }, 1_000_000)).toBe(0);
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
