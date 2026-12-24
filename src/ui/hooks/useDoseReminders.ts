// Checks once a minute, while the app is open, whether a dose reminder is due for the person open in
// CareVault (lib/doseReminders.ts). Does nothing unless reminders are on and notifications allowed.
// useLockedReminders does the same while the app is locked, by the meal times alone.
import { useEffect } from 'react';
import type { ID } from '../../contract/types';
import { dueReminders, loadFired, loadReminders, notificationState, saveFired, lockedWaiting, saveLockedPlan, showReminder } from '../lib/doseReminders';
import { deviceToday } from '../lib/today';
import { medicinesOn } from '../lib/medicinesOn';
import { claimReminder, PUSH_CHANGED, pushPaused, syncPush } from '../lib/push';
import type { ISODate, MealSlot } from '../../contract/types';
import { useServices } from './useContexts';

/**
 * Shows the reminders. With push on but its sender stopped, each time is claimed on the server
 * first: one the server already sent or saw logged is not shown again.
 */
async function remind(day: ISODate, due: readonly MealSlot[], push: boolean) {
  for (const slot of due) {
    if (push && (await claimReminder(day, slot)) === 'taken') continue;
    await showReminder(slot);
  }
}

export function useDoseReminders(profileId: ID | null, today: ISODate) {
  const services = useServices();
  useEffect(() => {
    if (!profileId) return undefined;
    let stopped = false;
    const check = async () => {
      const settings = loadReminders();
      if (!settings.on || (settings.push && !pushPaused()) || notificationState() !== 'granted') return;
      const current = (await services.routine.list(profileId)).filter((m) => m.status === 'taking' && !m.legacyReviewPending);
      const logs = await services.doses.list(profileId, today, today);
      const slots = medicinesOn(current, today).slots;
      const waiting = slots
        .filter((s) => s.medicines.some((m) => !logs.some((l) => l.medicineId === m.id && l.slot === s.slot)))
        .map((s) => s.slot);
      saveLockedPlan(today, slots.map((s) => s.slot), waiting);
      const fired = loadFired(today);
      const due = dueReminders(new Date(), settings.times, waiting, fired);
      if (stopped || due.length === 0) return;
      saveFired(today, [...fired, ...due]);
      await remind(today, due, settings.push === true);
    };
    const run = () => void check().catch(() => undefined);
    run();
    const timer = setInterval(run, 60_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [services, profileId, today]);
}

/** While locked: the reminder of a meal time that had a medicine not yet logged, naming nothing. */
export function useLockedReminders() {
  useEffect(() => {
    const check = async () => {
      const settings = loadReminders();
      // With push on, the server reminds, locked or not (unless its sender has stopped).
      if (!settings.on || (settings.push && !pushPaused()) || notificationState() !== 'granted') return;
      const day = deviceToday();
      const fired = loadFired(day);
      const due = dueReminders(new Date(), settings.times, lockedWaiting(day), fired);
      if (due.length === 0) return;
      saveFired(day, [...fired, ...due]);
      await remind(day, due, settings.push === true);
    };
    const run = () => void check().catch(() => undefined);
    run();
    const timer = setInterval(run, 60_000);
    return () => clearInterval(timer);
  }, []);
}

/**
 * With push reminders on: keeps the server's copy up to date (lib/push.ts): the times, and today's
 * times already logged, so logging a dose cancels its reminder. Runs when the app opens, after any
 * change to the records, and every few minutes (a new day).
 */
export function usePushSync(active: boolean) {
  const services = useServices();
  useEffect(() => {
    if (!active) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let again = false;
    const run = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        await syncPush(services).catch(() => false);
      } finally {
        running = false;
        if (again) {
          again = false;
          void run();
        }
      }
    };
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void run(), 800);
    };
    void run();
    const off = services.subscribe(soon);
    const every = setInterval(() => void run(), 5 * 60_000);
    window.addEventListener(PUSH_CHANGED, soon);
    return () => {
      off();
      clearTimeout(timer);
      clearInterval(every);
      window.removeEventListener(PUSH_CHANGED, soon);
    };
  }, [services, active]);
}
