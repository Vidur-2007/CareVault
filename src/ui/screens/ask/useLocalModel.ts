// The on-device model's state for Ask's router: whether the family turned it on, and whether it is
// ready (ui/lib/localModel.ts). The state is read as text so a new object with the same state
// never re-renders the screen.
import { useMemo, useSyncExternalStore } from 'react';
import type { OnDeviceKind } from '../../../contract/askRouter';
import * as engine from '../../lib/localModel';
import { getLocalModelState, localModelEnabled, subscribeLocalModel, type LocalModelState } from '../../lib/localModel';

// Whether the model's files are already here (loading then takes seconds). The engine answers
// asynchronously (it looks in the Cache API), so the answer is kept here and refreshed whenever the
// model's state changes; until it is known it counts as not downloaded.
let here = false;
const listeners = new Set<() => void>();
const refresh = () => {
  try {
    const fn = (engine as { localModelDownloaded?: () => unknown }).localModelDownloaded;
    const answer = typeof fn === 'function' ? fn() : false;
    void Promise.resolve(answer).then(
      (value) => {
        const next = value === true;
        if (next === here) return;
        here = next;
        for (const listener of listeners) listener();
      },
      () => undefined,
    );
  } catch {
    // Treated as not downloaded.
  }
};
const snapshot = () => JSON.stringify({ enabled: localModelEnabled(), state: getLocalModelState(), downloaded: here });
const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  refresh();
  const off = subscribeLocalModel(() => {
    refresh();
    onChange();
  });
  return () => {
    listeners.delete(onChange);
    off();
  };
};

export interface LocalModelView {
  enabled: boolean;
  state: OnDeviceKind;
  downloaded: boolean;
  model: string | null;
  /** While it loads: "Loading the model… 42%". */
  progress: string | null;
}

export function useLocalModel(): LocalModelView {
  const text = useSyncExternalStore(subscribe, snapshot, snapshot);
  return useMemo(() => {
    const { enabled, state, downloaded: here } = JSON.parse(text) as { enabled: boolean; state: LocalModelState; downloaded: boolean };
    const progress = state.kind === 'downloading'
      ? `${state.text || 'Loading the on-device model'}${Number.isFinite(state.progress) ? ` (${Math.round(Math.min(1, Math.max(0, state.progress > 1 ? state.progress / 100 : state.progress)) * 100)}%)` : ''}`
      : null;
    return { enabled, state: state.kind, downloaded: here, model: state.kind === 'ready' ? state.model : null, progress };
  }, [text]);
}
