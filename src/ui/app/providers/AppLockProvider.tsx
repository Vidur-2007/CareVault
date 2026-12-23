// Holds the app lock for the whole app: whether one is set, whether the app is locked now, and the
// idle and background timers that lock it. The screens behind the lock stay mounted but hidden
// once they have been opened, so a form being filled in is still there after unlocking.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  checkPassphrase, makeLock, needsRehash, PBKDF2_ITERATIONS, readLock, readLockState, secondsToWait, shouldLock, writeLock, writeLockState,
  type LockConfig, type LockOptions,
} from '../../lib/appLock';
import { AppLockContext } from '../contexts';

const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const CHECK_EVERY_MS = 10_000;

export interface AppLockProviderProps {
  children: ReactNode;
  /** PBKDF2 rounds for a new passphrase; lowered in tests only. */
  iterations?: number;
}

export function AppLockProvider({ children, iterations }: AppLockProviderProps) {
  const [config, setConfig] = useState<LockConfig | null>(() => readLock());
  // A device with a lock always opens locked.
  const [locked, setLocked] = useState(() => readLock() !== null);
  const [resetAt, setResetAt] = useState(() => readLockState().resetAt);
  const lastActivity = useRef(0);
  const hiddenSince = useRef<number | null>(null);

  const lock = useCallback(() => setLocked(readLock() !== null), []);

  useEffect(() => {
    if (!config || locked) return;
    lastActivity.current = Date.now();
    hiddenSince.current = document.visibilityState === 'hidden' ? Date.now() : null;
    const seen = () => { lastActivity.current = Date.now(); };
    const check = () => {
      if (shouldLock(config, Date.now(), lastActivity.current, hiddenSince.current)) setLocked(true);
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') hiddenSince.current = Date.now();
      else {
        check();
        hiddenSince.current = null;
      }
    };
    for (const e of ACTIVITY) window.addEventListener(e, seen, { passive: true, capture: true });
    document.addEventListener('visibilitychange', visibility);
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => {
      for (const e of ACTIVITY) window.removeEventListener(e, seen, { capture: true });
      document.removeEventListener('visibilitychange', visibility);
      clearInterval(timer);
    };
  }, [config, locked]);

  // Another tab that sets, changes or resets the lock is followed here.
  useEffect(() => {
    const follow = (e: StorageEvent) => {
      if (e.key !== null && !e.key.startsWith('cv.lock')) return;
      const next = readLock();
      setConfig(next);
      setResetAt(readLockState().resetAt);
      if (!next) setLocked(false);
    };
    window.addEventListener('storage', follow);
    return () => window.removeEventListener('storage', follow);
  }, []);

  const unlock = useCallback(async (passphrase: string) => {
    const current = readLock();
    if (!current) {
      setLocked(false);
      return { ok: true as const };
    }
    const state = readLockState();
    const wait = secondsToWait(state, Date.now());
    if (wait > 0) return { ok: false as const, seconds: wait };
    if (await checkPassphrase(current, passphrase)) {
      writeLockState({ ...state, failures: 0, lastFailureAt: null });
      setLocked(false);
      // A lock made with fewer rounds (an earlier version) is made again at today's strength.
      if (needsRehash(current, iterations ?? PBKDF2_ITERATIONS)) {
        const { idleMinutes, hiddenMinutes, showEmergency } = current;
        const made = await makeLock(passphrase, { idleMinutes, hiddenMinutes, showEmergency }, iterations);
        writeLock(made);
        setConfig(made);
      }
      return { ok: true as const };
    }
    const failed = { ...state, failures: state.failures + 1, lastFailureAt: Date.now() };
    writeLockState(failed);
    return { ok: false as const, seconds: secondsToWait(failed, Date.now()) };
  }, [iterations]);

  const enable = useCallback(async (passphrase: string, options: LockOptions) => {
    const next = await makeLock(passphrase, options, iterations);
    writeLock(next);
    writeLockState({ ...readLockState(), failures: 0, lastFailureAt: null });
    setConfig(next);
  }, [iterations]);

  const update = useCallback((options: Partial<LockOptions>) => {
    const current = readLock();
    if (!current) return;
    const next = { ...current, ...options };
    writeLock(next);
    setConfig(next);
  }, []);

  const disable = useCallback(async (passphrase: string) => {
    const current = readLock();
    if (current && !(await checkPassphrase(current, passphrase))) return false;
    writeLock(null);
    setConfig(null);
    return true;
  }, []);

  const change = useCallback(async (current: string, next: string) => {
    const now = readLock();
    if (!now || !(await checkPassphrase(now, current))) return false;
    const { idleMinutes, hiddenMinutes, showEmergency } = now;
    const made = await makeLock(next, { idleMinutes, hiddenMinutes, showEmergency }, iterations);
    writeLock(made);
    setConfig(made);
    return true;
  }, [iterations]);

  const reset = useCallback(() => {
    const at = new Date().toISOString();
    writeLock(null);
    writeLockState({ failures: 0, lastFailureAt: null, resetAt: at });
    setConfig(null);
    setResetAt(at);
    setLocked(false);
  }, []);

  const value = useMemo(() => ({
    config, locked, resetAt, lock, unlock, enable, update, disable, change, reset,
    secondsToWait: () => secondsToWait(readLockState(), Date.now()),
  }), [config, locked, resetAt, lock, unlock, enable, update, disable, change, reset]);
  return <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>;
}
