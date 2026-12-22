// React contexts shared by the UI. Providers live in src/ui/app/providers, hooks in src/ui/hooks.
import { createContext } from 'react';
import type { CareVaultServices } from '../../contract/services';
import type { ISODate, Prescriber, Profile } from '../../contract/types';
import type { LockConfig, LockOptions } from '../lib/appLock';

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

export interface AppLockContextValue {
  /** The lock as set on this device, or null when there is none. */
  config: LockConfig | null;
  locked: boolean;
  /** When the lock was last reset, ISO time, or null. */
  resetAt: string | null;
  lock: () => void;
  /** 'wait': too many wrong tries; seconds says how long until the next one. */
  unlock: (passphrase: string) => Promise<{ ok: true } | { ok: false; seconds: number }>;
  secondsToWait: () => number;
  enable: (passphrase: string, options: LockOptions) => Promise<void>;
  update: (options: Partial<LockOptions>) => void;
  /** Turning the lock off or changing it needs the passphrase. */
  disable: (passphrase: string) => Promise<boolean>;
  change: (current: string, next: string) => Promise<boolean>;
  /** "Forgot the passphrase?": removes the lock, keeps every record, and remembers when. */
  reset: () => void;
}
export const AppLockContext = createContext<AppLockContextValue | null>(null);
