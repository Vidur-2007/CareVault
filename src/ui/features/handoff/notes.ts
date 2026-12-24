// "Notes from me" on the handover note: kept in this browser (localStorage), one per profile, and
// saved in backups (features/backupExtras.ts). Not in the records or share links. Sealed when the
// records are encrypted (lib/localStore.ts).
import * as store from '../../lib/localStore';

export const NOTES_PREFIX = 'carevault.handoff.notes.v1.';
const PREFIX = NOTES_PREFIX;

export const notesKey = (profileId: string) => `${PREFIX}${profileId}`;

export function readNotes(profileId: string): string {
  try {
    return store.getItem(notesKey(profileId)) ?? '';
  } catch {
    return '';
  }
}

/** Removes the notes of one profile, or of every profile when profileId is null. */
export function forgetNotes(profileId: string | null) {
  try {
    if (profileId) {
      store.removeItem(notesKey(profileId));
      return;
    }
    store.keysWith(PREFIX).forEach((k) => store.removeItem(k));
  } catch {
    // Storage not available: nothing was kept.
  }
}

/** Empty notes are removed. Returns false when the browser would not keep them. */
export function writeNotes(profileId: string, text: string): boolean {
  try {
    if (text.trim()) store.setItem(notesKey(profileId), text);
    else store.removeItem(notesKey(profileId));
    return true;
  } catch {
    return false;
  }
}
