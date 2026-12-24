// Settings › Lock and encrypt. Off: what that means. Turning it on: a backup first, a passphrase,
// the recovery code shown once and typed back, then the records are encrypted with progress
// shown. On: when the app locks, the emergency card, Lock now, a new passphrase, a new recovery
// code, and turning it off (the records are decrypted). Every step that opens the key asks for
// the passphrase.
import { KeyRound, Lock, LockOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Field } from '../../components/Field';
import { SegmentedControl } from '../../components/SegmentedControl';
import { toServiceError } from '../../hooks/toServiceError';
import { useAppLock, useToast } from '../../hooks/useContexts';
import {
  DEFAULT_OPTIONS, HIDDEN_CHOICES, IDLE_CHOICES, LOCK_TEXT, MIN_PASSPHRASE, minutesLabel, passphraseProblem, recoveryCodeText,
  type HiddenMinutes, type IdleMinutes, type LockOptions,
} from '../../lib/appLock';
import { formatNumber } from '../../lib/format';

type Mode =
  | 'idle' | 'backup' | 'passphrase' | 'code' | 'converting'
  | 'change' | 'newcode' | 'newcode-show' | 'off';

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
        description={`So it can be read in an emergency without the passphrase. ${LOCK_TEXT.card}`}
        checked={value.showEmergency}
        onChange={(e) => onChange({ showEmergency: e.target.checked })}
      />
      {value.showEmergency && (
        <p role="note" className="rounded-panel bg-amber-tint px-4 py-3 text-ink">
          Anyone holding this device can read the emergency card, without the passphrase.
        </p>
      )}
    </div>
  );
}

/** The recovery code, shown once, then typed back so that it is known to be written down. */
function RecoveryCode({ code, onConfirmed, onCancel, cancelLabel, busy }: {
  code: string; onConfirmed: () => void; onCancel: () => void; cancelLabel: string; busy?: boolean;
}) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const shown = useRef<HTMLHeadingElement>(null);
  useEffect(() => shown.current?.focus(), []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (recoveryCodeText(typed) !== recoveryCodeText(code)) return setError('That is not the same code. Check each group of four.');
    onConfirmed();
  };
  return (
    <form onSubmit={submit} className="mt-4 flex max-w-lg flex-col gap-4" aria-labelledby="recovery-title">
      <h3 id="recovery-title" ref={shown} tabIndex={-1} className="text-[length:calc(18px*var(--text-scale))]">Your recovery code</h3>
      <p className="text-ink-2">{LOCK_TEXT.recovery}</p>
      <p className="select-all break-words rounded-panel border border-line bg-surface-muted px-4 py-3 font-mono text-[length:calc(20px*var(--text-scale))] font-semibold tracking-wider text-ink">
        {code}
      </p>
      <Field label="Type the recovery code back" autoComplete="off" spellCheck={false} hint="Spaces, dashes and capitals do not matter." value={typed} onChange={(e) => { setTyped(e.target.value); setError(null); }} error={error ?? undefined} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>It is written down</Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
      </div>
    </form>
  );
}

export function AppLockSection() {
  const appLock = useAppLock();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  // Sent here from the lock of an earlier version (?encrypt=1): the setup opens.
  const fromOldLock = params.get('encrypt') === '1';
  const [mode, setMode] = useState<Mode>(() => (fromOldLock && appLock.state === 'off' ? 'backup' : 'idle'));
  const [current, setCurrent] = useState('');
  const [first, setFirst] = useState('');
  const [again, setAgain] = useState('');
  const [keepOld, setKeepOld] = useState(() => appLock.legacyPassphrase() !== null);
  const [noBackup, setNoBackup] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<LockOptions>(DEFAULT_OPTIONS);
  const chosen = useRef<string | null>(null); // the passphrase of this setup, until the code is confirmed
  const { state, encrypted, legacy, options, conversion } = appLock;

  const start = (m: Mode) => {
    setMode(m);
    setCurrent('');
    setFirst('');
    setAgain('');
    setError(null);
    setCode(null);
    if (m === 'backup') {
      setDraft(DEFAULT_OPTIONS);
      setNoBackup(false);
      setKeepOld(appLock.legacyPassphrase() !== null);
    }
    if (m === 'idle') chosen.current = null;
  };

  useEffect(() => {
    if (fromOldLock) setParams((p) => { p.delete('encrypt'); return p; }, { replace: true });
  }, [fromOldLock, setParams]);

  const runConversion = async (done: string) => {
    setMode('converting');
    setError(null);
    try {
      await appLock.convert();
      toast.show({ message: done, tone: 'success' });
      start('idle');
    } catch (err) {
      setError(`It stopped: ${toServiceError(err).message} Nothing is lost; it carries on from where it stopped.`);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'passphrase') {
        const reuse = keepOld ? appLock.legacyPassphrase() : null;
        const pass = reuse ?? first;
        if (!reuse) {
          const problem = passphraseProblem(first, again);
          if (problem) return setError(problem);
        }
        const recoveryCode = await appLock.turnOn(pass, draft);
        chosen.current = pass;
        setCode(recoveryCode);
        setMode('code');
      } else if (mode === 'change') {
        const problem = passphraseProblem(first, again);
        if (problem) return setError(problem);
        await appLock.changePassphrase(current, first);
        toast.show({ message: 'The passphrase was changed. The recovery code still works.', tone: 'success' });
        start('idle');
      } else if (mode === 'newcode') {
        const next = await appLock.newRecoveryCode(current);
        setCode(next);
        setMode('newcode-show');
      } else if (mode === 'off') {
        setMode('converting');
        try {
          await appLock.turnOff(current);
        } catch (err) {
          setMode('off');
          throw err;
        }
        toast.show({ message: 'Encryption is off. The records are stored readable on this device, with no lock.', tone: 'success' });
        start('idle');
      }
    } catch (err) {
      const e2 = toServiceError(err);
      setError(e2.code === 'bad_passphrase' && mode !== 'passphrase' ? 'That passphrase is not right.' : e2.message);
    } finally {
      setBusy(false);
    }
  };

  const cancelSetup = async () => {
    // The key exists but nothing is converted yet: turning it off again leaves the records as they were.
    const pass = chosen.current;
    if (!pass) return start('idle');
    setBusy(true);
    try {
      await appLock.turnOff(pass);
      start('idle');
    } catch (err) {
      setError(toServiceError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const currentField = (label = 'Current passphrase') => (
    <Field label={label} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
  );
  const newFields = (
    <>
      <Field label={mode === 'change' ? 'New passphrase' : 'Passphrase'} type="password" autoComplete="new-password" hint={`At least ${MIN_PASSPHRASE} characters. A few words are easier to remember than a code.`} value={first} onChange={(e) => setFirst(e.target.value)} />
      <Field label="The same passphrase again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
    </>
  );
  const errorLine = error && <p role="alert" className="text-red-ink">{error}</p>;
  const unfinished = (state === 'encrypting' || state === 'decrypting') && !conversion && mode === 'idle';

  return (
    <section id="app-lock" aria-labelledby="app-lock-title">
      <h2 id="app-lock-title" className="flex items-center gap-2 font-sans text-card-sm font-semibold md:text-card">
        {encrypted ? <Lock aria-hidden className="size-5 text-teal" /> : <LockOpen aria-hidden className="size-5 text-ink-3" />}
        Lock and encrypt
      </h2>
      <p className="mt-2 text-ink-2">
        {state === 'on'
          ? `On. The records are encrypted. The app locks after ${minutesLabel(options.idleMinutes)} without use, or after ${minutesLabel(options.hiddenMinutes)} in the background.`
          : state === 'encrypting' ? 'Being turned on: the records are being encrypted.'
            : state === 'decrypting' ? 'Being turned off: the records are being decrypted.'
              : legacy ? 'The lock set before hides the screen only. The records are not encrypted.'
                : 'Off. There is no lock, and the records are not encrypted.'}
      </p>
      <p className="mt-2 text-ink-2">{encrypted ? LOCK_TEXT.on : LOCK_TEXT.off}</p>
      <p className="mt-1 text-secondary text-ink-3">{LOCK_TEXT.what} {LOCK_TEXT.forgot}</p>

      {conversion && (
        <p role="status" className="mt-4 rounded-panel bg-surface-muted px-4 py-3 text-ink">
          {conversion.direction === 'encrypt' ? 'Encrypting' : 'Decrypting'}: {formatNumber(Math.min(conversion.done, conversion.total))} of {formatNumber(conversion.total)} records. Keep CareVault open until it ends.
        </p>
      )}
      {mode === 'converting' && !conversion && !error && <p role="status" className="mt-4 text-ink-2">Working…</p>}
      {mode === 'converting' && error && (
        <div className="mt-4 flex flex-col gap-3">
          {errorLine}
          <Button className="self-start" onClick={() => void runConversion(state === 'decrypting' ? 'Encryption is off.' : 'The records are encrypted.')}>Try again</Button>
        </div>
      )}

      {unfinished && (
        <div className="mt-4 flex flex-col gap-3">
          <p className="rounded-panel bg-amber-tint px-4 py-3 text-ink">
            {state === 'encrypting' ? 'Encrypting the records did not finish.' : 'Decrypting the records did not finish.'} Nothing is lost; it carries on from where it stopped.
          </p>
          <Button className="self-start" onClick={() => void runConversion(state === 'encrypting' ? 'The records are encrypted.' : 'Encryption is off.')}>Carry on</Button>
        </div>
      )}

      {mode === 'idle' && state === 'on' && (
        <div className="mt-4 flex flex-col gap-4">
          <WhenControls value={options} onChange={appLock.update} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={appLock.lock} icon={<Lock aria-hidden className="size-5" />}>Lock now</Button>
            <Button variant="secondary" onClick={() => start('change')}>Change the passphrase</Button>
            <Button variant="secondary" icon={<KeyRound aria-hidden className="size-5" />} onClick={() => start('newcode')}>Make a new recovery code</Button>
            <Button variant="secondary" onClick={() => start('off')}>Turn encryption off</Button>
          </div>
        </div>
      )}
      {mode === 'idle' && state === 'off' && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => start('backup')} icon={<Lock aria-hidden className="size-5" />}>Lock and encrypt the records</Button>
          {legacy && <Button variant="secondary" onClick={appLock.dropLegacy}>No lock</Button>}
        </div>
      )}

      {mode === 'backup' && (
        <div className="mt-4 flex max-w-lg flex-col gap-4" role="group" aria-labelledby="backup-first-title">
          <h3 id="backup-first-title" className="text-[length:calc(18px*var(--text-scale))]">First, a backup</h3>
          <p className="text-ink-2">{LOCK_TEXT.backupFirst}</p>
          <p className="text-ink-2">Backup is further down this page. Save one there, then come back here.</p>
          {noBackup && (
            <p role="alert" className="rounded-panel bg-amber-tint px-4 py-3 text-ink">
              Without a backup, if the passphrase and the recovery code are both lost, every record is lost with them.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!noBackup && <Button variant="secondary" to="/settings#backup">Go to Backup</Button>}
            <Button onClick={() => setMode('passphrase')}>{noBackup ? 'Continue without a backup' : 'I have a backup'}</Button>
            {!noBackup && <Button variant="secondary" onClick={() => setNoBackup(true)}>Continue without a backup</Button>}
            <Button variant="quiet" onClick={() => start('idle')}>Cancel</Button>
          </div>
        </div>
      )}

      {mode === 'code' && code && (
        <RecoveryCode
          code={code}
          busy={busy}
          cancelLabel="Cancel, do not encrypt"
          onCancel={() => void cancelSetup()}
          onConfirmed={() => {
            chosen.current = null;
            setCode(null);
            void runConversion('The records are encrypted. The app now asks for the passphrase.');
          }}
        />
      )}
      {mode === 'code' && errorLine}

      {mode === 'newcode-show' && code && (
        <RecoveryCode
          code={code}
          cancelLabel="Close"
          onCancel={() => start('idle')}
          onConfirmed={() => {
            toast.show({ message: 'The new recovery code works now. The old one no longer does.', tone: 'success' });
            start('idle');
          }}
        />
      )}

      {(mode === 'passphrase' || mode === 'change' || mode === 'newcode' || mode === 'off') && (
        <form
          onSubmit={submit}
          className="mt-4 flex max-w-lg flex-col gap-4"
          aria-label={mode === 'passphrase' ? 'Choose the passphrase' : mode === 'change' ? 'Change the passphrase' : mode === 'newcode' ? 'Make a new recovery code' : 'Turn encryption off'}
        >
          {mode === 'off' && <p className="text-ink-2">The records are decrypted and stored readable on this device again, and the lock is turned off.</p>}
          {mode === 'newcode' && <p className="text-ink-2">The recovery code written down before stops working.</p>}
          {(mode === 'change' || mode === 'newcode' || mode === 'off') && currentField(mode === 'change' ? 'Current passphrase' : 'Passphrase')}
          {mode === 'passphrase' && appLock.legacyPassphrase() !== null && (
            <Checkbox label="Keep the passphrase of the lock set before" checked={keepOld} onChange={(e) => setKeepOld(e.target.checked)} />
          )}
          {(mode === 'change' || (mode === 'passphrase' && !keepOld)) && newFields}
          {mode === 'passphrase' && <WhenControls value={draft} onChange={(o) => setDraft((d) => ({ ...d, ...o }))} />}
          {mode === 'passphrase' && noBackup && <p className="text-secondary text-ink-3">No backup was saved first.</p>}
          {errorLine}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              {mode === 'passphrase' ? 'Next: the recovery code' : mode === 'change' ? 'Change the passphrase' : mode === 'newcode' ? 'Make a new recovery code' : 'Turn encryption off'}
            </Button>
            <Button variant="secondary" onClick={() => start('idle')} disabled={busy}>Cancel</Button>
          </div>
        </form>
      )}
    </section>
  );
}
