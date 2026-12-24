// Dose reminders: a browser notification when a set time comes and a medicine due then has no dose
// logged yet. Kept on this device (localStorage). The notification never names a medicine or the
// person: it only says that a dose is due and when, so nothing private shows on a lock screen.
//
// While CareVault is open (in a browser tab or as an installed app) the app reminds by itself, unless
// push reminders are on (lib/push.ts): then the server sends them, open or closed, and the app does
// not, so a time is never reminded twice. While the app is locked the records cannot be read, so the reminder goes by the
// meal times alone (LOCKED_PLAN_KEY): which times had a medicine, and which were still waiting when
// last checked. No medicine, person or record is kept for it.
import { MEAL_SLOTS, SLOT_LABEL } from '../../contract/schedule';
import type { ISODate, MealSlot } from '../../contract/types';

export const REMINDER_KEY = 'cv.doseReminders';
export const FIRED_KEY = 'cv.doseRemindersFired';
export const LOCKED_PLAN_KEY = 'cv.doseRemindersPlan';

export const DEFAULT_TIMES: Record<MealSlot, string> = {
  before_breakfast: '07:30', after_breakfast: '08:30', before_lunch: '12:30', after_lunch: '13:30',
  before_dinner: '19:30', after_dinner: '20:30', bedtime: '22:00',
};

/** A reminder that is late by more than this is not shown: the time has passed. */
export const LATE_MINUTES = 30;

export interface ReminderSettings {
  on: boolean;
  times: Record<MealSlot, string>;
  /** The server sends the reminders by push (lib/push.ts), so the app itself does not. */
  push?: boolean;
}

const isTime = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

export function loadReminders(): ReminderSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(REMINDER_KEY) ?? 'null') as Partial<ReminderSettings> | null;
    const times = { ...DEFAULT_TIMES };
    for (const slot of MEAL_SLOTS) if (isTime(raw?.times?.[slot])) times[slot] = raw!.times![slot];
    return { on: raw?.on === true, times, push: raw?.on === true && raw?.push === true };
  } catch {
    return { on: false, times: { ...DEFAULT_TIMES }, push: false };
  }
}

export function saveReminders(settings: ReminderSettings): void {
  try {
    localStorage.setItem(REMINDER_KEY, JSON.stringify(settings));
  } catch {
    // Kept for this visit only.
  }
}

/** The words of a reminder: when, never what or for whom. */
export function reminderText(slot: MealSlot): { title: string; body: string } {
  return { title: 'A dose is due', body: `${SLOT_LABEL[slot]}. Open CareVault to see which and log it.` };
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * The times whose reminder is due at `now`: the time has come, less than LATE_MINUTES ago, it was
 * not shown today, and something due then is not logged yet (`waiting`).
 */
export function dueReminders(
  now: Date,
  times: Record<MealSlot, string>,
  waiting: readonly MealSlot[],
  firedToday: readonly MealSlot[],
): MealSlot[] {
  const minute = now.getHours() * 60 + now.getMinutes();
  return MEAL_SLOTS.filter((slot) => {
    const at = minutesOf(times[slot]);
    return waiting.includes(slot) && !firedToday.includes(slot) && minute >= at && minute - at < LATE_MINUTES;
  });
}

export function loadFired(day: ISODate): MealSlot[] {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_KEY) ?? 'null') as { day?: string; slots?: unknown } | null;
    return raw?.day === day && Array.isArray(raw.slots) ? raw.slots.filter((s): s is MealSlot => (MEAL_SLOTS as readonly string[]).includes(s as string)) : [];
  } catch {
    return [];
  }
}

export function saveFired(day: ISODate, slots: readonly MealSlot[]): void {
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify({ day, slots }));
  } catch {
    // A reminder may then be shown twice; nothing else depends on it.
  }
}

/** 'granted', 'denied', 'default', or 'unsupported' when the browser has no notifications. */
export function notificationState(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

/** Shows the notification through the service worker when there is one, so it also works installed. */
export async function showReminder(slot: MealSlot): Promise<void> {
  const { title, body } = reminderText(slot);
  const options: NotificationOptions = { body, tag: `cv-dose-${slot}`, icon: '/pwa-192x192.png' };
  try {
    const registration = await navigator.serviceWorker?.getRegistration?.();
    if (registration) {
      await registration.showNotification(title, options);
      return;
    }
  } catch {
    // Falls back to a page notification.
  }
  if (typeof Notification !== 'undefined') new Notification(title, options);
}

const isSlot = (s: unknown): s is MealSlot => (MEAL_SLOTS as readonly string[]).includes(s as string);

/** For reminders while locked: the meal times with a medicine, and those not logged yet on `day`. */
export function saveLockedPlan(day: ISODate, slots: readonly MealSlot[], waiting: readonly MealSlot[]): void {
  try {
    const text = JSON.stringify({ day, slots, waiting });
    if (localStorage.getItem(LOCKED_PLAN_KEY) !== text) localStorage.setItem(LOCKED_PLAN_KEY, text);
  } catch {
    // No reminder while locked; the app reminds again once unlocked.
  }
}

/** The meal times to remind while locked on `day`: those still waiting when last checked that day, else every time with a medicine. */
export function lockedWaiting(day: ISODate): MealSlot[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCKED_PLAN_KEY) ?? 'null') as { day?: unknown; slots?: unknown; waiting?: unknown } | null;
    if (!raw) return [];
    const list = raw.day === day ? raw.waiting : raw.slots;
    return Array.isArray(list) ? list.filter(isSlot) : [];
  } catch {
    return [];
  }
}
