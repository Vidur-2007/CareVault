// Which step of the tour is running, kept in this tab only (sessionStorage), so it survives moving
// between screens and a reload, and ends with the tab. Nothing else is stored.
import { useSyncExternalStore } from 'react';
import { TOUR_STEPS } from './steps';

const KEY = 'carevault.tour.v1';
const listeners = new Set<() => void>();

/** The running step (0-based), or null when no tour is running. */
export function tourStep(): number | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    const step = value && typeof value === 'object' ? (value as { step?: unknown }).step : undefined;
    return typeof step === 'number' && Number.isInteger(step) && step >= 0 && step < TOUR_STEPS.length ? step : null;
  } catch {
    return null;
  }
}

function write(step: number | null) {
  try {
    if (step === null) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, JSON.stringify({ step }));
  } catch {
    // Storage blocked: the tour simply does not follow across screens.
  }
  listeners.forEach((l) => l());
}

/** Starts the tour, or moves it, to a step (clamped to the steps there are). */
export function setTourStep(step: number) {
  write(Math.min(Math.max(0, Math.trunc(step)), TOUR_STEPS.length - 1));
}

export function endTour() {
  write(null);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Re-renders when the tour starts, moves or ends. */
export function useTourStep(): number | null {
  return useSyncExternalStore(subscribe, tourStep, () => null);
}
