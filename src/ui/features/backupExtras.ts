// What the features keep in this browser outside the records (home readings, handover notes), in
// and out of a backup. Each module that keeps something names its storage prefix (`stored` in
// types.ts); its keys and their text are saved with the records, encrypted the same way, and put
// back on a restore. They are read and written through lib/localStore.ts, so a backup holds them
// readable inside its own encryption even when this device keeps them sealed.
import type { DeviceExtras } from '../../contract/types';
import * as store from '../lib/localStore';
import { FEATURES } from './registry';
import type { FeatureModule } from './types';

/** Every feature's own data in this browser, for a backup. A feature with none is saved as empty. */
export function collectExtras(features: readonly FeatureModule[] = FEATURES): DeviceExtras {
  const out: DeviceExtras = {};
  try {
    for (const f of features) {
      if (!f.stored) continue;
      out[f.id] = Object.fromEntries(store.keysWith(f.stored).map((k) => [k, store.getItem(k) ?? '']));
    }
  } catch {
    // Storage not available: nothing was kept.
  }
  return out;
}

/**
 * Puts back each feature's data from a restored backup, in place of what this browser holds for
 * it. A backup made before it held any (null), or without a feature, leaves that feature's data
 * as it is. Only the feature's own keys are written. Returns false if the browser refused.
 */
export function restoreExtras(extras: DeviceExtras | null, features: readonly FeatureModule[] = FEATURES): boolean {
  if (!extras) return true;
  try {
    for (const f of features) {
      const saved = f.stored ? extras[f.id] : undefined;
      if (!f.stored || !saved) continue;
      store.keysWith(f.stored).forEach((k) => store.removeItem(k));
      for (const [k, v] of Object.entries(saved)) if (k.startsWith(f.stored) && typeof v === 'string') store.setItem(k, v);
    }
    return true;
  } catch {
    return false;
  }
}
