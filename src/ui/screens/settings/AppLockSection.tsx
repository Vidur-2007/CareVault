// Settings › App lock: set a passphrase, when the app locks itself, whether the emergency card shows
// on the lock screen, Lock now, change the passphrase, or turn the lock off (with the passphrase).
import { Lock, LockOpen } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Field } from '../../components/Field';
import { SegmentedControl } from '../../components/SegmentedControl';
import { useAppLock, useToast } from '../../hooks/useContexts';
import {
  DEFAULT_OPTIONS, HIDDEN_CHOICES, IDLE_CHOICES, LOCK_TEXT, minutesLabel, passphraseProblem,
  type HiddenMinutes, type IdleMinutes, type LockOptions,
} from '../../lib/appLock';
import { formatLocalDateTime } from '../../lib/format';

type Mode = 'idle' | 'set' | 'change' | 'off';

function WhenControls({ value, onChange }: { value: LockOptions; onChange: (o: Partial<LockOptions>) => void }) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="mb-2 font-semibold text-ink">Lock after this long without use</p>
        <SegmentedControl
          label="Lock after this long without use"
          value={`${value.idleMinutes}`}
          onChange={(v) => onChange({ idleMinutes: Number(v) as IdleMinutes })}
          options={IDLE_CHOICES.map((m) => ({ value: `${m}`, label: minutesLabel(m) }))}
        />
      </div>
      <div>
        <p className="mb-2 font-semibold text-ink">Lock when the app has been in the background for</p>
        <SegmentedControl
          label="Lock when the app has been in the background for"
          value={`${value.hiddenMinutes}`}
          onChange={(v) => onChange({ hiddenMinutes: Number(v) as HiddenMinutes })}
          options={HIDDEN_CHOICES.map((m) => ({ value: `${m}`, label: minutesLabel(m) }))}
        />
      </div>
      <Checkbox
        label="Show the emergency card on the lock screen"
        description="Name, age, blood group, allergies and the emergency contact of the person last opened, so they can be read in an emergency without the passphrase."
        checked={value.showEmergency}
        onChange={(e) => onChange({ showEmergency: e.target.checked })}
      />
    </div>
  );
}

export function AppLockSection() {
  const appLock = useAppLock();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('idle');
  const [current, setCurrent] = useState('');
  const [first, setFirst] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<LockOptions>(DEFAULT_OPTIONS);
  const config = appLock.config;

  const start = (m: Mode) => {
    setMode(m);
    setCurrent('');
    setFirst('');
    setAgain('');
    setError(null);
    setDraft(DEFAULT_OPTIONS);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'set' || mode === 'change') {
      const problem = passphraseProblem(first, again);
      if (problem) return setError(problem);
    }
    setBusy(true);
    try {
      if (mode === 'set') {
        await appLock.enable(first, draft);
        toast.show({ message: 'The app lock is on.', tone: 'success' });
      } else if (mode === 'change') {
        if (!(await appLock.change(current, first))) return setError('The current passphrase is not right.');
        toast.show({ message: 'The passphrase was changed.', tone: 'success' });
      } else if (mode === 'off') {
        if (!(await appLock.disable(current))) return setError('That passphrase is not right.');
        toast.show({ message: 'The app lock is off.', tone: 'success' });
      }
      start('idle');
    } finally {
      setBusy(false);
    }
  };

  const currentField = (
    <Field label="Current passphrase" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
  );
  const newFields = (
    <>
      <Field label={mode === 'change' ? 'New passphrase' : 'Passphrase'} type="password" autoComplete="new-password" hint={`At least 6 characters. A few words are easier to remember than a code.`} value={first} onChange={(e) => setFirst(e.target.value)} />
      <Field label="The same passphrase again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
    </>
  );

  return (
    <section id="app-lock" aria-labelledby="app-lock-title">
      <h2 id="app-lock-title" className="flex items-center gap-2 font-sans text-card-sm font-semibold md:text-card">
        {config ? <Lock aria-hidden className="size-5 text-teal" /> : <LockOpen aria-hidden className="size-5 text-ink-3" />}
        App lock
      </h2>
      <p className="mt-2 text-ink-2">
        {config
          ? `On. The app locks after ${minutesLabel(config.idleMinutes)} without use, or after ${minutesLabel(config.hiddenMinutes)} in the background.`
          : 'Off. Anyone holding this device can open the records.'}
      </p>
      <p className="mt-1 text-secondary text-ink-3">{LOCK_TEXT.what} {LOCK_TEXT.forgot}</p>
      {/* What the lock is not, said where it is set, in the body text: it is easy to take for encryption. */}
      <p className="mt-2 text-ink-2">{LOCK_TEXT.limits}</p>
      {!config && appLock.resetAt && (
        <p role="note" className="mt-3 rounded-panel bg-amber-tint px-4 py-3 text-ink">
          The app lock was reset on {formatLocalDateTime(appLock.resetAt)} from the lock screen. Set a passphrase to lock the app again.
        </p>
      )}

      {mode === 'idle' && config && (
        <div className="mt-4 flex flex-col gap-4">
          <WhenControls value={config} onChange={appLock.update} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={appLock.lock} icon={<Lock aria-hidden className="size-5" />}>Lock now</Button>
            <Button variant="secondary" onClick={() => start('change')}>Change the passphrase</Button>
            <Button variant="secondary" onClick={() => start('off')}>Turn the lock off</Button>
          </div>
        </div>
      )}
      {mode === 'idle' && !config && (
        <Button className="mt-4" onClick={() => start('set')} icon={<Lock aria-hidden className="size-5" />}>Set a passphrase</Button>
      )}

      {mode !== 'idle' && (
        <form onSubmit={submit} className="mt-4 flex max-w-lg flex-col gap-4" aria-label={mode === 'set' ? 'Set a passphrase' : mode === 'change' ? 'Change the passphrase' : 'Turn the lock off'}>
          {mode !== 'set' && currentField}
          {mode !== 'off' && newFields}
          {mode === 'set' && <WhenControls value={draft} onChange={(o) => setDraft((d) => ({ ...d, ...o }))} />}
          {error && <p role="alert" className="text-red-ink">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              {mode === 'set' ? 'Turn the lock on' : mode === 'change' ? 'Change the passphrase' : 'Turn the lock off'}
            </Button>
            <Button variant="secondary" onClick={() => start('idle')} disabled={busy}>Cancel</Button>
          </div>
        </form>
      )}
    </section>
  );
}
