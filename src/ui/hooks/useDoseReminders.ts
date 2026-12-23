// Checks once a minute, while the app is open, whether a dose reminder is due for the person open in
// CareVault (lib/doseReminders.ts). Does nothing unless reminders are on and notifications allowed.
import { useEffect } from 'react';
import type { ID, ISODate } from '../../contract/types';
import { dueReminders, loadFired, loadReminders, notificationState, saveFired, showReminder } from '../lib/doseReminders';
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
      const waiting = medicinesOn(current, today).slots
        .filter((s) => s.medicines.some((m) => !logs.some((l) => l.medicineId === m.id && l.slot === s.slot)))
        .map((s) => s.slot);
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
