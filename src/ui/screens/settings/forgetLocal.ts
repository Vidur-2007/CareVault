// When a person is deleted or everything is erased, what the app's own screens kept in this browser
// outside the records goes too: the "looked at" marks of Possible conflicts (localStorage), the
// choices held during a review (sessionStorage; they hold medicine names) and the last profile
// chosen. Feature modules forget their own (src/ui/features/forget.ts). Settings of the device
// itself (text size, the app lock, the on-device model) are not about a person and stay.
import { SEEN_PREFIX, seenKey } from '../insights/conflicts';
import { HELD_PREFIX, heldKey } from '../review/useHeldChoices';

const LAST_PROFILE_KEY = 'cv.profileId';

function keysOf(storage: Storage, prefix: string): string[] {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k): k is string => !!k?.startsWith(prefix));
}

function each(fn: () => void) {
  try {
    fn();
  } catch {
    // Storage not available: nothing was kept there.
  }
}

/**
 * Forgets one person (with the ids of their records, read before they were deleted), or everyone
 * when profileId is null.
 */
export function forgetLocalData(profileId: string | null, documentIds: readonly string[] = []) {
  each(() => {
    const local = globalThis.localStorage;
    if (profileId) local.removeItem(seenKey(profileId));
    else keysOf(local, SEEN_PREFIX).forEach((k) => local.removeItem(k));
    if (!profileId || local.getItem(LAST_PROFILE_KEY) === profileId) local.removeItem(LAST_PROFILE_KEY);
  });
  each(() => {
    const session = globalThis.sessionStorage;
    if (profileId) documentIds.forEach((id) => session.removeItem(heldKey(id)));
    else keysOf(session, HELD_PREFIX).forEach((k) => session.removeItem(k));
  });
}
