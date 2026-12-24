// Dose reminders by Web Push, for when CareVault is closed (server/push.ts). What this device sends
// to CareVault's server, and all it sends:
//   a random device id (made here, kept here; the server keeps only its hash),
//   the push subscription the browser gives (its push service's address and two keys),
//   the time zone, and the reminder times: which meal times have a medicine on any profile, at what
//   clock time, on which weekdays,
//   and for today, which of those times are already logged (each cancels that time's reminder).
// Never a name, a medicine, a record or a profile. Every reminder says the same words.
//
// Turning reminders off, or erasing everything, deletes the server's copy. When the server cannot
// be reached then, the device id is kept (PUSH_FORGET_KEY) and the delete is tried again each time
// the app opens.
import { MEAL_SLOTS } from '../../contract/schedule';
import type { CareVaultServices } from '../../contract/services';
import type { ISODate, MealSlot, Weekday } from '../../contract/types';
import { WEEKDAYS, weekdayOf } from '../../contract/schedule';
import { loadReminders, saveReminders } from './doseReminders';
import { medicinesOn } from './medicinesOn';
import { deviceToday } from './today';

export const PUSH_DEVICE_KEY = 'cv.pushDevice';
export const PUSH_SYNC_KEY = 'cv.pushSync';
export const PUSH_FORGET_KEY = 'cv.pushForget';
/** Set while the server says its sender is not running: the app then reminds by itself (claiming each time first). */
export const PUSH_PAUSED_KEY = 'cv.pushPaused';
/** Said wherever push reminders are offered: they are not a guarantee. */
export const PUSH_LIMITS = 'A reminder can come late, or not at all: when the phone is saving battery, has no connection, or the push service or CareVault\'s server is down. Do not rely on it alone.';
/** A window event: the reminder times changed, so the server's copy is updated soon. */
export const PUSH_CHANGED = 'carevault:push-changed';
/** The words every push reminder shows (public/push-sw.js shows the same). */
export const PUSH_BODY = 'A dose is due. Open CareVault to see which.';
/** The device is saved again at least this often, so the server does not delete it as unused (60 days). */
const REFRESH_MS = 24 * 60 * 60 * 1000;

export interface PushReminder { slot: MealSlot; time: string; days: Weekday[] }
export interface PushPlan { reminders: PushReminder[]; logged: MealSlot[]; day: ISODate }

const read = <T,>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or off: the next open tries again.
  }
};

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** This device's id, made once: 32 random bytes. */
function deviceId(): string {
  const known = read<{ id?: unknown }>(PUSH_DEVICE_KEY)?.id;
  if (typeof known === 'string' && /^[A-Za-z0-9_-]{43}$/.test(known)) return known;
  const id = b64url(crypto.getRandomValues(new Uint8Array(32)));
  write(PUSH_DEVICE_KEY, { id });
  return id;
}

/** An iPhone or iPad (iPadOS says it is a Mac, but has touch). */
export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Opened from the Home Screen (or as an installed app), not in a browser tab. */
export function isStandalone(): boolean {
  return (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * ok: this browser can get push reminders. home-screen: an iPhone or iPad in Safari, where they
 * come only once CareVault is on the Home Screen. unsupported: no push here.
 */
export function pushSupport(): 'ok' | 'home-screen' | 'unsupported' {
  if (isIos() && !isStandalone()) return 'home-screen';
  const ok = typeof window !== 'undefined' && 'PushManager' in window && typeof navigator !== 'undefined'
    && 'serviceWorker' in navigator && typeof Notification !== 'undefined';
  return ok ? 'ok' : 'unsupported';
}

/**
 * The server's public key, and whether its sender is running; 'off' when the server says it has no
 * push; null when it cannot be asked now.
 */
export async function serverPushKey(): Promise<{ publicKey: string; sending: boolean } | 'off' | null> {
  try {
    const response = await fetch('/api/push/key', { cache: 'no-store', headers: { accept: 'application/json' } });
    if (response.status === 503 || response.status === 404) return 'off';
    if (!response.ok) return null;
    const body = (await response.json()) as { publicKey?: unknown; sending?: unknown };
    return typeof body.publicKey === 'string' && /^[A-Za-z0-9_-]{87}$/.test(body.publicKey) ? { publicKey: body.publicKey, sending: body.sending === true } : null;
  } catch {
    return null;
  }
}

/** Push is on, but the server's sender was not running when last asked: the app reminds by itself meanwhile. */
export const pushPaused = () => read<boolean>(PUSH_PAUSED_KEY) === true;

/**
 * Before the app reminds by itself with push on (the sender paused): claims the time on the server,
 * so the sender, if it starts again, does not send it too. 'taken': already sent or logged there.
 * 'unknown': the server could not be asked; the app reminds anyway.
 */
export async function claimReminder(day: ISODate, slot: MealSlot): Promise<'claimed' | 'taken' | 'unknown'> {
  const id = read<{ id?: unknown }>(PUSH_DEVICE_KEY)?.id;
  if (typeof id !== 'string') return 'unknown';
  try {
    const response = await fetch('/api/push/claim', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ deviceId: id, day, slot }),
    });
    if (!response.ok) return 'unknown';
    return ((await response.json()) as { claimed?: unknown }).claimed === true ? 'claimed' : 'taken';
  } catch {
    return 'unknown';
  }
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!navigator.serviceWorker) return null;
  const ready = navigator.serviceWorker.ready;
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000));
  return Promise.race([ready, late]);
}

/** The browser's subscription for this server's key: the current one, or a new one. */
async function subscription(publicKey: string): Promise<PushSubscriptionJSON | null> {
  const reg = await registration();
  if (!reg?.pushManager) return null;
  let sub = await reg.pushManager.getSubscription();
  const key = sub?.options?.applicationServerKey;
  if (sub && key && b64url(new Uint8Array(key)) !== publicKey) {
    // Made with another key (the server's keys were changed): start again.
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(publicKey) });
  return sub.toJSON();
}

/** The dates of the next seven days, one per weekday. */
function week(today: ISODate): ISODate[] {
  const [y, m, d] = today.split('-').map(Number);
  return Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
}

/**
 * The reminder times for every profile on this device, and today's times already logged: a time is
 * logged when every medicine due then, for every profile, has a dose logged today.
 */
export async function pushPlan(services: CareVaultServices, times: Record<MealSlot, string>, today: ISODate = deviceToday()): Promise<PushPlan> {
  const days = new Map<MealSlot, Set<Weekday>>();
  const waitingToday = new Set<MealSlot>();
  const dueToday = new Set<MealSlot>();
  for (const profile of await services.profiles.list()) {
    const current = (await services.routine.list(profile.id)).filter((m) => m.status === 'taking' && !m.legacyReviewPending);
    for (const date of week(today)) {
      for (const s of medicinesOn(current, date).slots) {
        if (!days.has(s.slot)) days.set(s.slot, new Set());
        days.get(s.slot)!.add(weekdayOf(date));
      }
    }
    const logs = await services.doses.list(profile.id, today, today);
    for (const s of medicinesOn(current, today).slots) {
      dueToday.add(s.slot);
      if (s.medicines.some((m) => !logs.some((l) => l.medicineId === m.id && l.slot === s.slot))) waitingToday.add(s.slot);
    }
  }
  return {
    day: today,
    reminders: MEAL_SLOTS.filter((slot) => days.has(slot)).map((slot) => ({ slot, time: times[slot], days: WEEKDAYS.filter((d) => days.get(slot)!.has(d)) })),
    logged: MEAL_SLOTS.filter((slot) => dueToday.has(slot) && !waitingToday.has(slot)),
  };
}

const send = (method: 'PUT' | 'DELETE', path: string, body: unknown) => fetch(`/api/push/${path}`, {
  method, headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body),
});

interface SyncState { device: string; at: number; day: string; logged: string }

export type TurnOnResult = 'on' | 'denied' | 'unavailable' | 'failed';

/**
 * Turns push reminders on, after the person tapped: asks the browser for permission (only now),
 * subscribes, and saves the device on the server. 'unavailable': the server or browser has no push
 * (reminders then come only while the app is open).
 */
export async function turnOnPush(services: CareVaultServices): Promise<TurnOnResult> {
  if (pushSupport() !== 'ok') return 'unavailable';
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') return 'denied';
  const key = await serverPushKey();
  if (key === 'off' || (key && !key.sending)) return 'unavailable';
  if (!key) return 'failed';
  write(PUSH_SYNC_KEY, null);
  saveReminders({ ...loadReminders(), on: true });
  try {
    return (await syncPush(services, { publicKey: key.publicKey })) ? 'on' : 'failed';
  } catch {
    return 'failed';
  }
}

/**
 * Sends what changed since the last time: the device (subscription, time zone, times) when it
 * changed or once a day, and today's logged times when they changed. True when the server has it all.
 */
export async function syncPush(services: CareVaultServices, opts: { publicKey?: string; renewed?: boolean } = {}): Promise<boolean> {
  const settings = loadReminders();
  if (!settings.on || (!settings.push && !opts.publicKey)) return false;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const plan = await pushPlan(services, settings.times);
  const asked = opts.publicKey ? { publicKey: opts.publicKey, sending: true } : await serverPushKey();
  if (asked === 'off') {
    // The server no longer sends reminders: the app reminds by itself again, while it is open.
    await forgetPush();
    return false;
  }
  if (!asked) return false;
  write(PUSH_PAUSED_KEY, asked.sending ? null : true);
  const key = asked.publicKey;
  const sub = await subscription(key);
  if (!sub?.endpoint || !sub.keys) return false;
  const id = deviceId();
  const device = {
    deviceId: id,
    subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    reminders: plan.reminders,
  };
  const last = read<SyncState>(PUSH_SYNC_KEY);
  const deviceText = JSON.stringify(device);
  const loggedText = JSON.stringify(plan.logged);
  let state: SyncState = last ?? { device: '', at: 0, day: '', logged: '' };
  if (state.device !== deviceText || Date.now() - state.at > REFRESH_MS) {
    const response = await send('PUT', 'device', device);
    if (!response.ok) return false;
    state = { device: deviceText, at: Date.now(), day: '', logged: '' };
    write(PUSH_SYNC_KEY, state);
  }
  if (state.day !== plan.day || state.logged !== loggedText) {
    const response = await send('PUT', 'day', { deviceId: id, day: plan.day, logged: plan.logged });
    if (response.status === 404) {
      // The server no longer has this device: its push service said the subscription had ended. A
      // new subscription is made and the device saved again, once.
      write(PUSH_SYNC_KEY, null);
      if (opts.renewed) return false;
      await endSubscription();
      return syncPush(services, { publicKey: key, renewed: true });
    }
    if (!response.ok) return false;
    write(PUSH_SYNC_KEY, { ...state, day: plan.day, logged: loggedText });
  }
  if (!settings.push) saveReminders({ ...settings, push: true });
  return true;
}

/**
 * Turns push off on this device and deletes the server's copy. Kept to try again when the server
 * cannot be reached. Never rejects.
 */
export async function forgetPush(): Promise<void> {
  const id = read<{ id?: string }>(PUSH_DEVICE_KEY)?.id;
  write(PUSH_DEVICE_KEY, null);
  write(PUSH_SYNC_KEY, null);
  write(PUSH_PAUSED_KEY, null);
  const settings = loadReminders();
  if (settings.push) saveReminders({ ...settings, push: false });
  if (id) write(PUSH_FORGET_KEY, { id });
  await endSubscription();
  await retryForgetPush();
}

/** Ends the browser's subscription. Never rejects: one nobody sends to does no harm. */
async function endSubscription(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    await (await reg?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    // The server copy is what matters.
  }
}

/** The delete that could not reach the server before. */
export async function retryForgetPush(): Promise<void> {
  const id = read<{ id?: unknown }>(PUSH_FORGET_KEY)?.id;
  if (typeof id !== 'string') return;
  try {
    const response = await send('DELETE', 'device', { deviceId: id });
    if (response.ok || response.status === 400) write(PUSH_FORGET_KEY, null);
  } catch {
    // Offline: tried again next time.
  }
}
