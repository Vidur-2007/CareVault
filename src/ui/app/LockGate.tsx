// Every screen of the owner's records sits behind this gate. Until the first unlock nothing behind
// it is mounted; after that, locking hides the screens without unmounting them.
import { useState } from 'react';
import { Outlet } from 'react-router';
import { useAppLock } from '../hooks/useContexts';
import { LockScreen } from '../screens/LockScreen';

export function LockGate() {
  const { locked } = useAppLock();
  const [opened, setOpened] = useState(!locked);
  if (!locked && !opened) setOpened(true);
  return (
    <>
      {opened && <div hidden={locked} className="contents">{<Outlet />}</div>}
      {locked && <LockScreen />}
    </>
  );
}
