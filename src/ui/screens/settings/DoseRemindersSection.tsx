// Settings › Dose reminders: a notification when a set time comes and a dose is not logged yet.
// The notification never names a medicine or the person. When this site's server can send push
// reminders (lib/push.ts), they come while CareVault is closed too; otherwise only while it is open.
// Permission is asked only when the checkbox is tapped. On an iPhone or iPad in Safari, the steps to
// add CareVault to the Home Screen come first: Apple sends web push only to Home Screen apps.
import { Bell } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MEAL_SLOTS, SLOT_LABEL } from '../../../contract/schedule';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Field } from '../../components/Field';
import { useServices } from '../../hooks/useContexts';
import { DEFAULT_TIMES, loadReminders, notificationState, reminderText, saveReminders, type ReminderSettings } from '../../lib/doseReminders';
import { forgetPush, PUSH_BODY, PUSH_CHANGED, PUSH_LIMITS, pushPaused, pushSupport, turnOnPush } from '../../lib/push';
import { fetchServerFeatures, type ServerState } from '../../lib/serverFeatures';

function HomeScreenSteps() {
  return (
    <div role="note" aria-label="Reminders on iPhone and iPad" className="mt-3 rounded-panel bg-surface-muted px-4 py-3">
      <p className="font-semibold text-ink">On iPhone and iPad, reminders come only once CareVault is on the Home Screen (iOS 16.4 or later).</p>
      <ol className="mt-2 list-decimal space-y-1 pl-6 text-ink-2">
        <li>In Safari, tap the Share button (the square with an arrow).</li>
        <li>Choose Add to Home Screen, then Add.</li>
        <li>Open CareVault from the Home Screen, and turn reminders on there, in Settings.</li>
      </ol>
      <p className="mt-2 text-ink-2">
        The Home Screen app keeps its own records, apart from Safari&apos;s. Save a backup here first (Settings, Backup), then restore it in the Home Screen app.
      </p>
    </div>
  );
}

export function DoseRemindersSection() {
  const services = useServices();
  const [settings, setSettings] = useState<ReminderSettings>(loadReminders);
  const [permission, setPermission] = useState(notificationState);
  const [support] = useState(pushSupport);
  // The server is asked whether it sends push reminders only when this browser could receive them.
  const [server, setServer] = useState<ServerState>({ kind: 'checking' });
  useEffect(() => {
    if (support !== 'ok') return undefined;
    let live = true;
    void fetchServerFeatures().then((s) => { if (live) setServer(s); });
    return () => { live = false; };
  }, [support]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const pushOffered = support === 'ok' && server.kind === 'up' && server.features.push;

  const update = (next: ReminderSettings) => {
    setSettings(next);
    saveReminders(next);
    if (next.push) window.dispatchEvent(new Event(PUSH_CHANGED));
  };
  const turnOn = async (on: boolean) => {
    setNote(null);
    if (!on) {
      if (settings.push) await forgetPush();
      return update({ ...loadReminders(), on: false, push: false });
    }
    setBusy(true);
    try {
      if (pushOffered) {
        const result = await turnOnPush(services);
        setPermission(notificationState());
        if (result === 'denied') return update({ ...loadReminders(), on: false, push: false });
        if (result !== 'on') {
          setNote('Reminders by push could not be set up just now, so they come only while CareVault is open. Turn them off and on again later to try again.');
          return update({ ...loadReminders(), on: true, push: false });
        }
        return setSettings(loadReminders());
      }
      let state = notificationState();
      if (state === 'default') state = await Notification.requestPermission();
      setPermission(state);
      update({ ...settings, on: state === 'granted', push: false });
    } finally {
      setBusy(false);
    }
  };
  const example = reminderText('after_breakfast');

  return (
    <section id="dose-reminders" aria-labelledby="dose-reminders-title" className="scroll-mt-24">
      <h2 id="dose-reminders-title" className="flex items-center gap-2.5 font-sans text-card-sm font-semibold md:text-card">
        <Bell aria-hidden className="size-[22px] text-teal" />
        Dose reminders
      </h2>
      <p className="mt-2 text-ink-2">
        A notification when a set time comes and a medicine due then has no dose logged yet. It never shows a medicine&apos;s name or the person&apos;s: it says
        {' '}&ldquo;{pushOffered || settings.push ? PUSH_BODY : `${example.title}. ${example.body}`}&rdquo;
      </p>
      {pushOffered || settings.push ? (
        <>
          <p className="mt-2 text-ink-2">
            Reminders come even while CareVault is closed. For that, CareVault&apos;s server keeps this device&apos;s push address, its time zone and the
            reminder times, for every profile on this device. Never a name, a medicine or a record. Logging the doses of a time cancels its reminder.
            Turning reminders off, or deleting everything, deletes the server&apos;s copy.
          </p>
          <p className="mt-2 font-semibold text-ink">{PUSH_LIMITS}</p>
        </>
      ) : (
        <p className="mt-2 text-ink-2">
          Reminders come only while CareVault is open in a browser tab or as an installed app. Nothing is sent to a server for them.
        </p>
      )}
      {support === 'home-screen' ? (
        <HomeScreenSteps />
      ) : permission === 'unsupported' ? (
        <p className="mt-4 font-semibold text-ink">This browser cannot show notifications.</p>
      ) : (
        <>
          <Checkbox
            className="mt-3"
            label="Remind me when a dose is due"
            checked={settings.on}
            disabled={busy}
            onChange={(e) => void turnOn(e.target.checked)}
          />
          {busy && <p role="status" className="mt-1 text-ink-2">Setting up reminders…</p>}
          {note && <p role="status" className="mt-1 text-amber-ink">{note}</p>}
          {settings.on && settings.push && (pushPaused() ? (
            <p role="status" className="mt-1 text-amber-ink">CareVault&apos;s server is not sending reminders just now. Until it does again, they come only while CareVault is open.</p>
          ) : (
            <p role="status" className="mt-1 text-ink-2">Reminders come by push, also while CareVault is closed.</p>
          ))}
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
