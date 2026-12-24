// Shown once the lock of an earlier version is opened with its passphrase. That lock hid the
// screen only, and anyone could reset it. Its owner chooses: encrypt the records (the passphrase is
// kept when it is long enough), or have no lock.
import { Lock, LockOpen } from 'lucide-react';
import { useLayoutEffect } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/Button';
import { Logo } from '../components/Logo';
import { useAppLock } from '../hooks/useContexts';
import { pageTitle } from '../hooks/useDocumentTitle';
import { LOCK_TEXT, MIN_PASSPHRASE } from '../lib/appLock';

export function LegacyLockScreen({ onDone }: { onDone: () => void }) {
  const appLock = useAppLock();
  const navigate = useNavigate();
  const reusable = appLock.legacyPassphrase() !== null;

  useLayoutEffect(() => {
    const before = document.title;
    document.title = pageTitle('The app lock has changed');
    return () => { document.title = before; };
  }, []);

  return (
    <div className="flex min-h-dvh flex-col items-center px-5 py-8 md:py-14">
      <main className="flex w-full max-w-[520px] flex-col gap-6" aria-labelledby="legacy-title">
        <Logo />
        <div>
          <h1 id="legacy-title" className="flex items-center gap-2 text-page-sm">
            <Lock aria-hidden className="size-7 text-ink-3" />
            The app lock has changed
          </h1>
          <p className="mt-2 text-ink-2">{LOCK_TEXT.legacy}</p>
          <p className="mt-2 text-ink-2">{LOCK_TEXT.off}</p>
        </div>
        <section aria-labelledby="legacy-choice" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-card">
          <h2 id="legacy-choice" className="font-sans text-card-sm font-semibold">Choose one</h2>
          <p className="text-ink-2">
            {reusable
              ? 'The passphrase just typed is long enough to keep. A recovery code is made, and shown once.'
              : `The passphrase just typed is shorter than ${MIN_PASSPHRASE} characters, so a new one is needed. A recovery code is made, and shown once.`}
          </p>
          <Button
            icon={<Lock aria-hidden className="size-5" />}
            onClick={() => {
              onDone();
              void navigate('/settings?encrypt=1#app-lock');
            }}
          >
            Lock and encrypt the records
          </Button>
          <Button variant="secondary" icon={<LockOpen aria-hidden className="size-5" />} onClick={() => { appLock.dropLegacy(); onDone(); }}>
            No lock
          </Button>
          <Button variant="quiet" className="self-start" onClick={onDone}>Decide at the next unlock</Button>
        </section>
      </main>
    </div>
  );
}
