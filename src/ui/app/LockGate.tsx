// Every screen of the owner's records sits behind this gate. While locked only the lock screen is
// mounted: the screens behind it are unmounted, so nothing read from the records stays on screen
// or in memory. A lock of an earlier version is offered its replacement once opened.
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router';
import { ScreenFallback } from '../components/ScreenFallback';
import { useAppLock, useProfile } from '../hooks/useContexts';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { allergyText, writeLockCard } from '../lib/appLock';
import { ageFrom, formatNumber } from '../lib/format';
import { LegacyLockScreen } from '../screens/LegacyLockScreen';
import { LockScreen } from '../screens/LockScreen';

export function LockGate() {
  const appLock = useAppLock();
  const [later, setLater] = useState(false);
  // Each unlock of a lock of an earlier version asks again.
  const [wasLocked, setWasLocked] = useState(appLock.locked);
  if (wasLocked !== appLock.locked) {
    setWasLocked(appLock.locked);
    if (appLock.locked) setLater(false);
  }

  if (!appLock.ready) return <ScreenFallback />;
  if (appLock.locked) return <LockScreen />;
  if (appLock.legacy && !later) return <LegacyLockScreen onDone={() => setLater(true)} />;
  const c = appLock.conversion;
  return (
    <>
      {c && (
        <p role="status" className="bg-amber-tint px-5 py-2 text-center text-ink">
          {c.direction === 'encrypt' ? 'Encrypting' : 'Decrypting'} the records: {formatNumber(Math.min(c.done, c.total))} of {formatNumber(c.total)}. Keep CareVault open until it ends.
        </p>
      )}
      {appLock.encrypted && appLock.options.showEmergency && <LockCardKeeper />}
      <Outlet />
    </>
  );
}

/** Keeps the readable emergency card of the lock screen up to date, when the owner turned it on. */
function LockCardKeeper() {
  const { profile, today } = useProfile();
  const pid = profile?.id ?? null;
  const live = useServiceQuery((s) => s.passport.live(pid!), [pid], { enabled: pid !== null });
  const allergies = live.data?.allergies;
  useEffect(() => {
    if (!profile || live.loading) return;
    writeLockCard({
      name: profile.name,
      age: ageFrom(profile.birthYear, today),
      bloodGroup: profile.bloodGroup ?? '',
      contact: profile.emergencyContact ?? '',
      allergies: allergyText(allergies),
    });
  }, [profile, today, allergies, live.loading]);
  return null;
}
