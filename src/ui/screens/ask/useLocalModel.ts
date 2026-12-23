// The on-device model's state for Ask's router: whether the family turned it on, and whether it is
// ready (ui/lib/localModel.ts). The state is read as text so a new object with the same state
// never re-renders the screen.
import { useMemo, useSyncExternalStore } from 'react';
import type { OnDeviceKind } from '../../../contract/askRouter';
import * as engine from '../../lib/localModel';
import { getLocalModelState, localModelEnabled, subscribeLocalModel, type LocalModelState } from '../../lib/localModel';

// Whether the model's files are already here (loading then takes seconds). Read defensively: an
// engine without it, or one that answers asynchronously, counts as not downloaded.
const downloaded = () => {
  try {
    const fn = (engine as { localModelDownloaded?: () => unknown }).localModelDownloaded;
    return typeof fn === 'function' && fn() === true;
  } catch {
    return false;
  }
};
const snapshot = () => JSON.stringify({ enabled: localModelEnabled(), state: getLocalModelState(), downloaded: downloaded() });
const subscribe = (onChange: () => void) => subscribeLocalModel(() => onChange());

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
