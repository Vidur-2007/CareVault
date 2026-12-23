// When a profile is deleted or everything is erased, each feature module forgets what it kept in
// this browser outside the records.
import { FEATURES } from './registry';
import type { FeatureModule } from './types';

export function forgetFeatureData(profileId: string | null, features: readonly FeatureModule[] = FEATURES) {
  for (const f of features) {
    try {
      f.forget?.(profileId);
    } catch {
      // A module that cannot clean up must not stop the deletion.
    }
  }
}
