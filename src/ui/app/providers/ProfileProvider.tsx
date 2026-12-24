import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ProfileContext } from '../contexts';
import type { ProfileContextValue } from '../contexts';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import * as store from '../../lib/localStore';
import { todayForProfile } from '../../lib/today';

const STORAGE_KEY = 'cv.profileId';
/**
 * Set once a profile is chosen in this tab. sessionStorage lasts while the tab is open (a reload keeps
 * it), so each new visit starts on the profile chooser (/profiles).
 */
const SESSION_KEY = 'cv.session';

function readSession(): boolean {
  try {
    return globalThis.sessionStorage?.getItem(SESSION_KEY) === 'open';
  } catch {
    return false;
  }
}

function storeSession() {
  try {
    globalThis.sessionStorage?.setItem(SESSION_KEY, 'open');
  } catch {
    // storage unavailable: the choice lasts until the page is reloaded
  }
}

function readStoredId(): string | null {
  try {
    return store.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeId(id: string) {
  try {
    store.setItem(STORAGE_KEY, id);
  } catch {
    // storage unavailable (private window): the choice lasts for this session only
  }
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [selectedId, setSelectedId] = useState<string | null>(readStoredId);
  const [sessionOpen, setSessionOpen] = useState(readSession);
  // When the records are encrypted the last profile chosen is sealed too: it is read once unlocked.
  useEffect(() => store.onStoreChange(() => setSelectedId((current) => current ?? readStoredId())), []);
  const profilesQuery = useServiceQuery((s) => s.profiles.list(), []);
  const profiles = useMemo(() => profilesQuery.data ?? [], [profilesQuery.data]);
  const profile = profiles.find((p) => p.id === selectedId) ?? profiles[0] ?? null;

  const prescribersQuery = useServiceQuery((s) => s.profiles.prescribers(profile?.id ?? ''), [profile?.id], {
    enabled: profile !== null,
  });

  const setProfileId = useCallback((id: string) => {
    setSelectedId(id);
    storeId(id);
    setSessionOpen(true);
    storeSession();
  }, []);

  const value = useMemo<ProfileContextValue>(
    () => ({
      profile,
      profiles,
      // Keyed on the profile id, so another profile's prescribers are never returned.
      prescribers: prescribersQuery.data ?? [],
      today: todayForProfile(profile?.id ?? null),
      loading: profilesQuery.loading,
      error: profilesQuery.error,
      sessionOpen,
      setProfileId,
      reload: profilesQuery.reload,
    }),
    [profile, profiles, prescribersQuery.data, profilesQuery.loading, profilesQuery.error, profilesQuery.reload, sessionOpen, setProfileId],
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}
