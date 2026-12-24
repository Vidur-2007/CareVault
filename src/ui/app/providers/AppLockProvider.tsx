// Lock and encrypt for the whole app (services.vault): whether the records are encrypted, whether
// this tab holds their key (unlocked), the idle and background timers that lock it, and the
// conversion that encrypts or decrypts them. Locking drops the key from memory, here and in every
// tab of this browser; the screens behind the lock are unmounted (LockGate), so nothing read from
// the records stays on screen or in React state.
//
// A lock of an earlier version (lib/appLock.ts LegacyLock) only hid the screen. Its passphrase
// still opens the app, then its owner chooses to encrypt the records or to have no lock.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { VaultStatus } from '../../../contract/types';
import { forgetFeatureData } from '../../features/forget';
import { toServiceError } from '../../hooks/toServiceError';
import { useServices } from '../../hooks/useContexts';
import {
  checkLegacyPassphrase, clearLock, MIN_PASSPHRASE, readLegacyLock, readLockOptions, readLockState, secondsToWait, shouldLock,
  writeLockCard, writeLockOptions, writeLockState, type LockOptions,
} from '../../lib/appLock';
import * as store from '../../lib/localStore';
import { forgetLocalData } from '../../screens/settings/forgetLocal';
import { loadReminders, saveReminders } from '../../lib/doseReminders';
import { forgetPush } from '../../lib/push';
import { AppLockContext, type LockConversion } from '../contexts';

const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const CHECK_EVERY_MS = 10_000;

export interface AppLockProviderProps {
  children: ReactNode;
}

export function AppLockProvider({ children }: AppLockProviderProps) {
  const services = useServices();
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [options, setOptions] = useState<LockOptions>(() => readLockOptions());
  const [legacy, setLegacy] = useState(() => readLegacyLock() !== null);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [conversion, setConversion] = useState<LockConversion | null>(null);
  const [conversionError, setConversionError] = useState<string | null>(null);
  // While erasing from the lock screen, the app stays behind the lock until everything is gone.
  const [erasing, setErasing] = useState(false);
  const legacyPass = useRef<string | null>(null);
  const lastActivity = useRef(0);
  const hiddenSince = useRef<number | null>(null);
  const converting = useRef(false);
  // One read of the vault at a time: each one also opens or closes what is kept outside the records.
  const reading = useRef<Promise<void>>(Promise.resolve());

  const sealer = useMemo<store.Sealer>(() => ({
    seal: (place, text) => services.vault.sealText(place, text),
    open: (place, stored) => services.vault.openText(place, stored),
  }), [services]);

  const refresh = useCallback(() => {
    const next = reading.current.then(async () => {
      let s: VaultStatus;
      try {
        s = await services.vault.status();
      } catch {
        return;
      }
      const encrypted = s.state === 'on' || s.state === 'encrypting';
      if (!s.unlocked) {
        if (store.storeMode() !== 'locked') await store.lockStore();
      } else if (encrypted) {
        if (store.storeMode() !== 'sealed') await store.openSealed(sealer);
      } else if (store.storeMode() !== 'plain') await store.plainStore();
      setStatus((prev) => (prev && prev.state === s.state && prev.unlocked === s.unlocked && prev.left === s.left ? prev : s));
    });
    reading.current = next;
    return next;
  }, [services, sealer]);

  // The vault is read at start, and again whenever something changes (here or in another tab).
  useEffect(() => {
    void refresh();
    return services.subscribe(() => void refresh());
  }, [services, refresh]);

  const encrypted = status !== null && status.state !== 'off';
  const locked = erasing || status === null ? true : encrypted ? !status.unlocked : legacy && !legacyOpen;

  const lock = useCallback(() => {
    if (encrypted) {
      void store.flushStore().then(() => services.vault.lock()).then(() => refresh());
    }
    legacyPass.current = null;
    setLegacyOpen(false);
  }, [encrypted, services, refresh]);

  // The idle and background timers, while unlocked.
  useEffect(() => {
    if (locked || (!encrypted && !legacy)) return;
    lastActivity.current = Date.now();
    hiddenSince.current = document.visibilityState === 'hidden' ? Date.now() : null;
    const seen = () => { lastActivity.current = Date.now(); };
    const check = () => {
      if (shouldLock(options, Date.now(), lastActivity.current, hiddenSince.current)) lock();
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
  }, [locked, encrypted, legacy, options, lock]);

  // Another tab that changes the lock options, or what is kept sealed, is followed here.
  useEffect(() => {
    const follow = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith('cv.lock')) {
        setOptions(readLockOptions());
        setLegacy(readLegacyLock() !== null);
      }
      if (e.key === null || e.key === store.SEALED_KEY) void store.reloadSealed();
    };
    window.addEventListener('storage', follow);
    return () => window.removeEventListener('storage', follow);
  }, []);

  const convert = useCallback(async () => {
    if (converting.current) return;
    const s = await services.vault.status();
    if (s.state !== 'encrypting' && s.state !== 'decrypting') return;
    converting.current = true;
    const direction = s.state === 'encrypting' ? 'encrypt' : 'decrypt';
    setConversionError(null);
    setConversion({ direction, done: 0, total: s.left });
    try {
      await services.vault.convert((done, total) => setConversion({ direction, done, total }));
      if (direction === 'decrypt') {
        clearLock();
        setOptions(readLockOptions());
      }
    } catch (err) {
      setConversionError(toServiceError(err).message);
      throw err;
    } finally {
      converting.current = false;
      setConversion(null);
      await refresh();
    }
  }, [services, refresh]);

  // A conversion that stopped (the tab closed, the device slept) carries on once unlocked.
  const unfinished = status !== null && status.unlocked && (status.state === 'encrypting' || status.state === 'decrypting');
  const resumed = useRef(false);
  useEffect(() => {
    if (!unfinished) {
      resumed.current = false;
      return;
    }
    if (resumed.current) return;
    resumed.current = true;
    void convert().catch(() => undefined);
  }, [unfinished, convert]);

  const unlock = useCallback(async (passphrase: string) => {
    const state = readLockState();
    const wait = secondsToWait(state, Date.now());
    if (wait > 0) return { ok: false as const, seconds: wait };
    let ok: boolean;
    if (encrypted) {
      ok = await services.vault.unlock(passphrase);
      if (ok) await refresh();
    } else {
      const old = readLegacyLock();
      ok = !old || (await checkLegacyPassphrase(old, passphrase));
      if (ok) {
        legacyPass.current = passphrase.trim().length >= MIN_PASSPHRASE ? passphrase : null;
        setLegacyOpen(true);
      }
    }
    if (ok) {
      writeLockState({ failures: 0, lastFailureAt: null });
      return { ok: true as const };
    }
    const failed = { failures: state.failures + 1, lastFailureAt: Date.now() };
    writeLockState(failed);
    return { ok: false as const, seconds: secondsToWait(failed, Date.now()) };
  }, [encrypted, services, refresh]);

  const recover = useCallback(async (code: string, newPassphrase: string) => {
    const ok = await services.vault.recover(code, newPassphrase);
    if (ok) {
      writeLockState({ failures: 0, lastFailureAt: null });
      await refresh();
    }
    return ok;
  }, [services, refresh]);

  const turnOn = useCallback(async (passphrase: string, next: LockOptions) => {
    const { recoveryCode } = await services.vault.begin(passphrase);
    writeLockOptions(next);
    if (!next.showEmergency) writeLockCard(null);
    setOptions(next);
    setLegacy(false);
    legacyPass.current = null;
    writeLockState({ failures: 0, lastFailureAt: null });
    await refresh();
    return recoveryCode;
  }, [services, refresh]);

  const turnOff = useCallback(async (passphrase: string) => {
    await services.vault.turnOff(passphrase);
    // What was sealed outside the records is stored readable again, while the key is still here.
    await refresh();
    await convert();
  }, [services, refresh, convert]);

  const changePassphrase = useCallback((current: string, next: string) => services.vault.changePassphrase(current, next), [services]);
  const newRecoveryCode = useCallback((passphrase: string) => services.vault.newRecoveryCode(passphrase), [services]);

  const update = useCallback((patch: Partial<LockOptions>) => {
    setOptions((current) => {
      const next = { ...current, ...patch };
      writeLockOptions(next);
      if (!next.showEmergency) writeLockCard(null);
      return next;
    });
  }, []);

  const dropLegacy = useCallback(() => {
    clearLock();
    legacyPass.current = null;
    setLegacy(false);
    setOptions(readLockOptions());
  }, []);

  const erase = useCallback(async (opts?: { leaveLinks?: boolean }) => {
    setErasing(true);
    try {
      await services.device.eraseAll(opts);
      // Push reminders: the server's copy goes too (tried again later when offline).
      void forgetPush();
      saveReminders({ ...loadReminders(), on: false });
      forgetFeatureData(null);
      forgetLocalData(null);
      store.forgetSealed();
      clearLock();
      legacyPass.current = null;
      setLegacy(false);
      setLegacyOpen(false);
      setOptions(readLockOptions());
      await refresh();
    } finally {
      setErasing(false);
    }
  }, [services, refresh]);

  const value = useMemo(() => ({
    ready: status !== null,
    state: status?.state ?? 'off',
    encrypted, legacy, locked, options, conversion, conversionError,
    lock, unlock, recover, turnOn, convert, turnOff, changePassphrase, newRecoveryCode, update, dropLegacy, erase,
    legacyPassphrase: () => legacyPass.current,
    secondsToWait: () => secondsToWait(readLockState(), Date.now()),
  }), [status, encrypted, legacy, locked, options, conversion, conversionError, lock, unlock, recover, turnOn, convert, turnOff, changePassphrase, newRecoveryCode, update, dropLegacy, erase]);
  return <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>;
}
