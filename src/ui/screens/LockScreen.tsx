// The lock screen: the passphrase, the emergency card (only when the owner chose to keep one
// readable), and "Forgot the passphrase?". When the records are encrypted, a forgotten passphrase
// needs the recovery code; without it the records can only be erased, and a backup restored.
// There is no reset that opens them.
import { KeyRound, Lock, Trash2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmergencyNumbers } from '../components/EmergencyNumbers';
import { Field } from '../components/Field';
import { Logo } from '../components/Logo';
import { toServiceError } from '../hooks/toServiceError';
import { useAppLock, useProfile } from '../hooks/useContexts';
import { pageTitle } from '../hooks/useDocumentTitle';
import { useLockedReminders } from '../hooks/useDoseReminders';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { allergyText, askToRestore, LOCK_TEXT, passphraseProblem, readLockCard, type LockCard } from '../lib/appLock';
import { ageFrom } from '../lib/format';

const waitText = (s: number) => `Too many wrong tries. Try again in ${s >= 60 ? `${Math.ceil(s / 60)} minute${s > 60 ? 's' : ''}` : `${s} second${s === 1 ? '' : 's'}`}.`;

type Mode = 'unlock' | 'forgot' | 'recover';

export function LockScreen() {
  const appLock = useAppLock();
  const [mode, setMode] = useState<Mode>('unlock');
  const [erasing, setErasing] = useState<null | 'erase' | 'restore'>(null);
  useLockedReminders();

  // The title says the app is locked; the page's own title comes back on unlocking.
  useLayoutEffect(() => {
    const before = document.title;
    document.title = pageTitle('Locked');
    return () => { document.title = before; };
  }, []);

  const card = appLock.options.showEmergency ? (appLock.encrypted ? <StoredCard card={readLockCard()} /> : <EmergencyOnLock />) : null;

  return (
    <div className="flex min-h-dvh flex-col items-center px-5 py-8 md:py-14">
      <main className="flex w-full max-w-[440px] flex-col gap-6" aria-labelledby="lock-title">
        <Logo />
        <div>
          <h1 id="lock-title" className="flex items-center gap-2 text-page-sm">
            <Lock aria-hidden className="size-7 text-ink-3" />
            CareVault is locked
          </h1>
          <p className="mt-2 text-ink-2">
            {appLock.encrypted ? 'The records on this device are encrypted. Enter the passphrase to open them.' : 'Enter the passphrase to open the records on this device.'}
          </p>
        </div>

        {mode === 'unlock' && <UnlockForm />}
        {mode === 'recover' && <RecoverForm onBack={() => setMode('forgot')} />}
        {mode === 'forgot' && (
          <section aria-labelledby="forgot-title" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-card">
            <h2 id="forgot-title" className="font-sans text-card-sm font-semibold">Forgot the passphrase?</h2>
            <p className="text-ink-2">{appLock.encrypted ? LOCK_TEXT.forgot : 'The lock set before can only be opened with its passphrase. Without it, the records on this device can be erased, and a backup restored.'}</p>
            {appLock.encrypted && (
              <Button icon={<KeyRound aria-hidden className="size-5" />} onClick={() => setMode('recover')}>Use the recovery code</Button>
            )}
            <Button variant="secondary" onClick={() => setErasing('restore')}>Erase, then restore a backup</Button>
            <Button variant="secondary" className="!border-red-line !text-red-ink hover:!bg-red-tint" icon={<Trash2 aria-hidden className="size-5" />} onClick={() => setErasing('erase')}>
              Erase everything on this device
            </Button>
            <Button variant="quiet" className="self-start" onClick={() => setMode('unlock')}>Back to the passphrase</Button>
          </section>
        )}

        {mode !== 'forgot' && card}

        {mode === 'unlock' && (
          <Button variant="quiet" className="self-start" onClick={() => setMode('forgot')}>Forgot the passphrase?</Button>
        )}
      </main>

      <EraseDialog purpose={erasing} onClose={() => setErasing(null)} />
    </div>
  );
}

function UnlockForm() {
  const appLock = useAppLock();
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(() => appLock.secondsToWait());
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(appLock.secondsToWait()), 1000);
    return () => clearTimeout(t);
  }, [wait, appLock]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passphrase || wait > 0) return;
    setChecking(true);
    let result: Awaited<ReturnType<typeof appLock.unlock>>;
    try {
      result = await appLock.unlock(passphrase);
    } catch (err) {
      setChecking(false);
      setError(`The records could not be opened. ${toServiceError(err).message}`);
      return;
    }
    setChecking(false);
    if (result.ok) return;
    setPassphrase('');
    setWait(result.seconds);
    setError(result.seconds > 0 ? null : 'That passphrase is not right. Try again.');
    document.getElementById('lock-passphrase')?.focus();
  };

  return (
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
  );
}

function RecoverForm({ onBack }: { onBack: () => void }) {
  const appLock = useAppLock();
  const [code, setCode] = useState('');
  const [first, setFirst] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim()) return setError('Type the recovery code.');
    const problem = passphraseProblem(first, again);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      if (!(await appLock.recover(code, first))) {
        setError('That recovery code is not right. Check each group of four.');
        setBusy(false);
      }
    } catch (err) {
      setError(toServiceError(err).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} aria-labelledby="recover-title" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-card">
      <h2 id="recover-title" className="font-sans text-card-sm font-semibold">Open with the recovery code</h2>
      <Field label="Recovery code" autoComplete="off" spellCheck={false} hint="8 groups of 4 letters and numbers, as written down when encryption was turned on." value={code} onChange={(e) => setCode(e.target.value)} />
      <Field label="New passphrase" type="password" autoComplete="new-password" hint="At least 12 characters. A few words are easier to remember than a code." value={first} onChange={(e) => setFirst(e.target.value)} />
      <Field label="The same passphrase again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      {error && <p role="alert" className="text-red-ink">{error}</p>}
      <p className="text-secondary text-ink-3">The recovery code keeps working. A new one can be made in Settings.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>Open the records</Button>
        <Button variant="secondary" onClick={onBack} disabled={busy}>Back</Button>
      </div>
    </form>
  );
}

/** Erasing works while locked. The share links are turned off first; offline, the user chooses. */
function EraseDialog({ purpose, onClose }: { purpose: null | 'erase' | 'restore'; onClose: () => void }) {
  const appLock = useAppLock();
  const navigate = useNavigate();
  const [linksLeft, setLinksLeft] = useState(false);
  // What went wrong, as the services said it: the connection only when nothing answered.
  const [linksWhy, setLinksWhy] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setLinksLeft(false);
    setError(null);
    onClose();
  };

  const erase = async () => {
    setPending(true);
    try {
      // With nobody left the app opens on Welcome; its restore form is opened when asked for here.
      if (purpose === 'restore') askToRestore();
      await appLock.erase({ leaveLinks: linksLeft });
      close();
      void navigate('/welcome');
    } catch (err) {
      const e = toServiceError(err);
      if (e.code === 'network' && !linksLeft) { setLinksWhy(e.message); setLinksLeft(true); }
      else setError(`Nothing was erased. ${e.message}`);
    } finally {
      setPending(false);
    }
  };

  return (
    <ConfirmDialog
      open={purpose !== null}
      title={linksLeft ? 'The share links are still on' : 'Erase everything on this device?'}
      message={
        linksLeft
          ? `${linksWhy} Try again, or erase now: a link then keeps working until it expires.`
          : `Every person, record, medicine and saved passport on this device will be deleted, with the encryption key. This cannot be undone. Backups kept elsewhere are not touched${purpose === 'restore' ? ', and one can be restored next' : ''}.${error ? ` ${error}` : ''}`
      }
      confirmLabel={linksLeft ? 'Erase and leave the links' : 'Erase everything'}
      cancelLabel="Keep"
      tone="danger"
      pending={pending}
      onCancel={close}
      onConfirm={() => void erase()}
    />
  );
}

function CardBody({ name, age, bloodGroup, contact, allergies }: { name: string; age: number | null; bloodGroup: string; contact: string; allergies: string }) {
  return (
    <>
      <p className="mt-1 text-[length:calc(22px*var(--text-scale))] font-semibold leading-tight text-ink">{name}{age !== null ? `, ${age}` : ''}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
        <div>
          <dt className="text-secondary font-semibold text-ink-3">Blood group</dt>
          <dd className="font-semibold text-ink">{bloodGroup || 'Not recorded'}</dd>
        </div>
        <div>
          <dt className="text-secondary font-semibold text-ink-3">Emergency contact</dt>
          <dd className="font-semibold text-ink">{contact || 'Not added'}</dd>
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
    </>
  );
}

function CardFrame({ children, note }: { children: ReactNode; note: string }) {
  return (
    <section aria-labelledby="lock-emergency-title" className="rounded-card border-2 border-red-line bg-surface p-5 shadow-card">
      <h2 id="lock-emergency-title" className="text-secondary font-semibold uppercase tracking-wide text-red-ink">Emergency information</h2>
      {children}
      <p className="mt-3 text-secondary text-ink-3">{note}</p>
    </section>
  );
}

/** The card the owner chose to keep readable for the lock screen (encrypted records cannot be read here). */
function StoredCard({ card }: { card: LockCard | null }) {
  if (!card) return null;
  return (
    <CardFrame note="Kept readable on this device so it can be read in an emergency. It can be turned off in Settings.">
      <CardBody name={card.name} age={card.age} bloodGroup={card.bloodGroup} contact={card.contact} allergies={card.allergies || 'Not recorded'} />
    </CardFrame>
  );
}

/** With the lock of an earlier version the records are readable: the card is read from them. */
function EmergencyOnLock() {
  const { profile, today } = useProfile();
  const pid = profile?.id ?? null;
  const live = useServiceQuery((s) => s.passport.live(pid!), [pid], { enabled: pid !== null });
  if (!profile) return null;
  return (
    <CardFrame note="Shown while the app is locked, so it can be read in an emergency. It can be hidden in Settings.">
      <CardBody
        name={profile.name}
        age={ageFrom(profile.birthYear, today)}
        bloodGroup={profile.bloodGroup ?? ''}
        contact={profile.emergencyContact ?? ''}
        allergies={allergyText(live.data?.allergies, live.loading)}
      />
    </CardFrame>
  );
}
