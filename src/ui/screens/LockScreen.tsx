// The lock screen: the passphrase, the emergency card (when the owner chose to show it), and
// "Forgot the passphrase?", which is plainly a reset of the lock and never deletes a record.
import { Lock, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmergencyNumbers } from '../components/EmergencyNumbers';
import { Field } from '../components/Field';
import { Logo } from '../components/Logo';
import { useAppLock, useProfile, useToast } from '../hooks/useContexts';
import { pageTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { LOCK_TEXT } from '../lib/appLock';
import { ageFrom } from '../lib/format';

const waitText = (s: number) => `Too many wrong tries. Try again in ${s >= 60 ? `${Math.ceil(s / 60)} minute${s > 60 ? 's' : ''}` : `${s} second${s === 1 ? '' : 's'}`}.`;

export function LockScreen() {
  const appLock = useAppLock();
  const toast = useToast();
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(() => appLock.secondsToWait());
  const [checking, setChecking] = useState(false);
  const [resetting, setResetting] = useState(false);

  // The title says the app is locked; the page's own title comes back on unlocking.
  useLayoutEffect(() => {
    const before = document.title;
    document.title = pageTitle('Locked');
    return () => { document.title = before; };
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(appLock.secondsToWait()), 1000);
    return () => clearTimeout(t);
  }, [wait, appLock]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passphrase || wait > 0) return;
    setChecking(true);
    const result = await appLock.unlock(passphrase);
    setChecking(false);
    if (result.ok) return;
    setPassphrase('');
    setWait(result.seconds);
    setError(result.seconds > 0 ? null : 'That passphrase is not right. Try again.');
    document.getElementById('lock-passphrase')?.focus();
  };

  return (
    <div className="flex min-h-dvh flex-col items-center px-5 py-8 md:py-14">
      <main className="flex w-full max-w-[440px] flex-col gap-6" aria-labelledby="lock-title">
        <Logo />
        <div>
          <h1 id="lock-title" className="flex items-center gap-2 text-page-sm">
            <Lock aria-hidden className="size-7 text-ink-3" />
            CareVault is locked
          </h1>
          <p className="mt-2 text-ink-2">Enter the passphrase to open the records on this device.</p>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-card">
          <Field
            id="lock-passphrase"
            label="Passphrase"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={passphrase}
            onChange={(e) => { setPassphrase(e.target.value); setError(null); }}
            error={error ?? undefined}
            disabled={wait > 0}
          />
          {wait > 0 && <p role="status" className="text-red-ink">{waitText(wait)}</p>}
          <Button type="submit" loading={checking} disabled={!passphrase || wait > 0}>Unlock</Button>
        </form>

        {appLock.config?.showEmergency !== false && <EmergencyOnLock />}

        <div className="flex flex-col gap-2">
          <Button variant="quiet" className="self-start" icon={<RotateCcw aria-hidden className="size-5" />} onClick={() => setResetting(true)}>
            Forgot the passphrase?
          </Button>
          <p className="text-secondary text-ink-3">{LOCK_TEXT.forgot}</p>
        </div>
      </main>

      <ConfirmDialog
        open={resetting}
        title="Reset the app lock?"
        message={LOCK_TEXT.reset}
        confirmLabel="Reset the lock"
        cancelLabel="Go back"
        onCancel={() => setResetting(false)}
        onConfirm={() => {
          setResetting(false);
          appLock.reset();
          toast.show({ message: 'The app lock was reset. Your records are unchanged. Set a new passphrase in Settings.', tone: 'info', durationMs: 10_000 });
        }}
      />
    </div>
  );
}

/** Name, age, blood group, allergies and the emergency contact of the profile last used. */
function EmergencyOnLock() {
  const { profile, today } = useProfile();
  const pid = profile?.id ?? null;
  const live = useServiceQuery((s) => s.passport.live(pid!), [pid], { enabled: pid !== null });
  if (!profile) return null;
  const a = live.data?.allergies;
  const allergies = !a ? (live.loading ? 'Loading…' : 'Not recorded')
    : a.state === 'listed' ? a.items.join('; ') : a.state === 'none_known' ? 'No known allergies' : 'Not recorded';
  const age = ageFrom(profile.birthYear, today);
  return (
    <section aria-labelledby="lock-emergency-title" className="rounded-card border-2 border-red-line bg-surface p-5 shadow-card">
      <h2 id="lock-emergency-title" className="text-secondary font-semibold uppercase tracking-wide text-red-ink">Emergency information</h2>
      <p className="mt-1 text-[length:calc(22px*var(--text-scale))] font-semibold leading-tight text-ink">{profile.name}{age !== null ? `, ${age}` : ''}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
        <div>
          <dt className="text-secondary font-semibold text-ink-3">Blood group</dt>
          <dd className="font-semibold text-ink">{profile.bloodGroup || 'Not recorded'}</dd>
        </div>
        <div>
          <dt className="text-secondary font-semibold text-ink-3">Emergency contact</dt>
          <dd className="font-semibold text-ink">{profile.emergencyContact || 'Not added'}</dd>
        </div>
        <div className="col-span-2 rounded-panel bg-red-tint px-3 py-2">
          <dt className="text-secondary font-semibold text-red-ink">Allergies</dt>
          <dd className="font-semibold text-ink">{allergies}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-secondary font-semibold text-ink-3">Emergency numbers</dt>
          <dd><EmergencyNumbers /></dd>
        </div>
      </dl>
      <p className="mt-3 text-secondary text-ink-3">Shown while the app is locked, so it can be read in an emergency. It can be hidden in Settings.</p>
    </section>
  );
}
