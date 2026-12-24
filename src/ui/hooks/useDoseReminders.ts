// Checks once a minute, while the app is open, whether a dose reminder is due for the person open in
// CareVault (lib/doseReminders.ts). Does nothing unless reminders are on and notifications allowed.
// useLockedReminders does the same while the app is locked, by the meal times alone.
import { useEffect } from 'react';
import type { ID, ISODate } from '../../contract/types';
import { dueReminders, loadFired, loadReminders, notificationState, saveFired, lockedWaiting, saveLockedPlan, showReminder } from '../lib/doseReminders';
import { deviceToday } from '../lib/today';
import { medicinesOn } from '../lib/medicinesOn';
import { useServices } from './useContexts';

export function useDoseReminders(profileId: ID | null, today: ISODate) {
  const services = useServices();
  useEffect(() => {
    if (!profileId) return undefined;
    let stopped = false;
    const check = async () => {
      const settings = loadReminders();
      if (!settings.on || notificationState() !== 'granted') return;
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
      for (const slot of due) await showReminder(slot);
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
      if (!settings.on || notificationState() !== 'granted') return;
      const day = deviceToday();
      const fired = loadFired(day);
      const due = dueReminders(new Date(), settings.times, lockedWaiting(day), fired);
      if (due.length === 0) return;
      saveFired(day, [...fired, ...due]);
      for (const slot of due) await showReminder(slot);
    };
    const run = () => void check().catch(() => undefined);
    run();
    const timer = setInterval(run, 60_000);
    return () => clearInterval(timer);
  }, []);
}
