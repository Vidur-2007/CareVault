// Which feature modules are on in this browser. Stored on the device only (localStorage); the
// build can turn any off for everyone with VITE_FEATURES_OFF=id1,id2.
import { useSyncExternalStore } from 'react';
import type { FeatureModule } from './types';

const KEY = 'carevault.features.v1';
const listeners = new Set<() => void>();

const builtOff = (): Set<string> => {
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_FEATURES_OFF ?? '';
  return new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
};

function stored(): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/** Bumped on every change, so each switch re-renders whoever reads it. */
let version = 0;

/** Turned off by the build: the switch is not offered. */
export const offInBuild = (id: string) => builtOff().has(id);

export function featureOn(feature: Pick<FeatureModule, 'id' | 'defaultOn'>): boolean {
  if (offInBuild(feature.id)) return false;
  const choice = stored()[feature.id];
  return typeof choice === 'boolean' ? choice : feature.defaultOn;
}

export function setFeatureOn(id: string, on: boolean) {
  const next = { ...stored(), [id]: on };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode or storage full: the choice lasts for this page only.
  }
  version += 1;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  // A change made in another tab of this browser.
  const other = (e: StorageEvent) => {
    if (e.key === KEY) {
      version += 1;
      l();
    }
  };
  window.addEventListener('storage', other);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', other);
  };
};

/** Re-renders when any switch changes. */
export function useFeatureOn(feature: Pick<FeatureModule, 'id' | 'defaultOn'>): boolean {
  useSyncExternalStore(subscribe, () => version, () => version);
  return featureOn(feature);
}
