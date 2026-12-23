// Settings › Dose reminders: a notification when a set time comes and a dose is not logged yet.
// The notification never names a medicine or the person. Kept on this device.
import { Bell } from 'lucide-react';
import { useState } from 'react';
import { MEAL_SLOTS, SLOT_LABEL } from '../../../contract/schedule';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Field } from '../../components/Field';
import { DEFAULT_TIMES, loadReminders, notificationState, reminderText, saveReminders, type ReminderSettings } from '../../lib/doseReminders';

export function DoseRemindersSection() {
  const [settings, setSettings] = useState<ReminderSettings>(loadReminders);
  const [permission, setPermission] = useState(notificationState);
  const update = (next: ReminderSettings) => {
    setSettings(next);
    saveReminders(next);
  };
  const turnOn = async (on: boolean) => {
    if (!on) return update({ ...settings, on: false });
    let state = notificationState();
    if (state === 'default') state = await Notification.requestPermission();
    setPermission(state);
    update({ ...settings, on: state === 'granted' });
  };
  const example = reminderText('after_breakfast');

  return (
    <section id="dose-reminders" aria-labelledby="dose-reminders-title" className="scroll-mt-24">
      <h2 id="dose-reminders-title" className="flex items-center gap-2.5 font-sans text-card-sm font-semibold md:text-card">
          <Bell aria-hidden className="size-[22px] text-teal" />
          Dose reminders
        </h2>
        <p className="mt-2 text-ink-2">
          A notification when a set time comes and a medicine due then has no dose logged yet, for the person open in CareVault.
          It never shows a medicine&apos;s name or the person&apos;s: it says &ldquo;{example.title}. {example.body}&rdquo;
        </p>
        <p className="mt-2 text-ink-2">
          Reminders come only while CareVault is open in a browser tab or as an installed app. Nothing is sent to a server for them.
        </p>
        {permission === 'unsupported' ? (
          <p className="mt-4 font-semibold text-ink">This browser cannot show notifications.</p>
        ) : (
          <>
            <Checkbox className="mt-3" label="Remind me when a dose is due" checked={settings.on} onChange={(e) => void turnOn(e.target.checked)} />
            {permission === 'denied' && (
              <p role="status" className="mt-1 text-amber-ink">
                Notifications are blocked for this site. Allow them in the browser&apos;s site settings, then turn reminders on here.
              </p>
            )}
            {settings.on && (
              <fieldset className="mt-4">
                <legend className="font-semibold text-ink">The times</legend>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {MEAL_SLOTS.map((slot) => (
                    <Field
                      key={slot}
                      label={SLOT_LABEL[slot]}
                      type="time"
                      value={settings.times[slot]}
                      onChange={(e) => e.target.value && update({ ...settings, times: { ...settings.times, [slot]: e.target.value } })}
                    />
                  ))}
                </div>
                <Button size="sm" variant="quiet" className="mt-3" onClick={() => update({ ...settings, times: { ...DEFAULT_TIMES } })}>Use the usual times</Button>
              </fieldset>
            )}
          </>
        )}
    </section>
  );
}
