// React contexts shared by the UI. Providers live in src/ui/app/providers, hooks in src/ui/hooks.
import { createContext } from 'react';
import type { CareVaultServices } from '../../contract/services';
import type { ISODate, Prescriber, Profile, VaultStatus } from '../../contract/types';
import type { LockOptions } from '../lib/appLock';

export const ServicesContext = createContext<CareVaultServices | null>(null);

export interface ProfileContextValue {
  profile: Profile | null;
  profiles: Profile[];
  prescribers: Prescriber[];
  /** todayFor(profile, device date): the date every screen uses (UI spec section 3). */
  today: ISODate;
  loading: boolean;
  error: Error | null;
  /** True once a profile was chosen in this tab; until then the shell sends the user to /profiles. */
  sessionOpen: boolean;
  /** Opens the profile, and the session. */
  setProfileId: (id: string) => void;
  reload: () => void;
}
export const ProfileContext = createContext<ProfileContextValue | null>(null);

export type ToastTone = 'success' | 'error' | 'info';
export interface ToastInput {
  message: string;
  tone?: ToastTone;
  action?: { label: string; onClick: () => void };
  /** Default 5000 ms. */
  durationMs?: number;
  /** Called when the toast closes without its action being used. */
  onExpire?: () => void;
}
export interface ToastContextValue {
  show: (toast: ToastInput) => string;
  dismiss: (id: string) => void;
}
export const ToastContext = createContext<ToastContextValue | null>(null);

export interface CloudNoticeContextValue {
  message: string | null;
  /** Shows the notice before fn starts and hides it when fn settles. */
  run: <R>(message: string, fn: () => Promise<R>) => Promise<R>;
}
export const CloudNoticeContext = createContext<CloudNoticeContextValue | null>(null);

export interface LockConversion {
  direction: 'encrypt' | 'decrypt';
  done: number;
  total: number;
}

export interface AppLockContextValue {
  /** False until the state of the vault was read; nothing behind the lock is shown before. */
  ready: boolean;
  /** 'off': no encryption; 'encrypting' or 'decrypting': a conversion has not finished. */
  state: VaultStatus['state'];
  /** Whether the records are encrypted (or being encrypted or decrypted): a passphrase opens them. */
  encrypted: boolean;
  /** An app lock of an earlier version (it hid the screen only), until its owner chooses. */
  legacy: boolean;
  locked: boolean;
  options: LockOptions;
  /** The conversion running in this tab, if any. */
  conversion: LockConversion | null;
  conversionError: string | null;
  /** Locks this tab, and every other tab of this browser. */
  lock: () => void;
  /** seconds > 0: too many wrong tries; seconds says how long until the next one. */
  unlock: (passphrase: string) => Promise<{ ok: true } | { ok: false; seconds: number }>;
  /** With the recovery code: unlocks and sets a new passphrase. False when the code is wrong. */
  recover: (code: string, newPassphrase: string) => Promise<boolean>;
  secondsToWait: () => number;
  /** Starts encrypting and returns the recovery code, shown once; convert() then seals the records. */
  turnOn: (passphrase: string, options: LockOptions) => Promise<string>;
  /** Runs, or carries on, the conversion that was started. */
  convert: () => Promise<void>;
  /** Decrypts every record and turns the lock off. */
  turnOff: (passphrase: string) => Promise<void>;
  changePassphrase: (current: string, next: string) => Promise<void>;
  newRecoveryCode: (passphrase: string) => Promise<string>;
  update: (options: Partial<LockOptions>) => void;
  /** The passphrase of the old lock, typed at this unlock, when it is long enough to reuse. Memory only. */
  legacyPassphrase: () => string | null;
  /** Removes the lock of an earlier version: no lock. */
  dropLegacy: () => void;
  /** Deletes everything on this device, locked or not; see services.device.eraseAll. The app then opens on Welcome. */
  erase: (opts?: { leaveLinks?: boolean }) => Promise<void>;
}
export const AppLockContext = createContext<AppLockContextValue | null>(null);
