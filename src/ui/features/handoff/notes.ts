// "Notes from me" on the handover note: kept in this browser only (localStorage), one per profile.
// Not in the records, backups or share links.
const PREFIX = 'carevault.handoff.notes.v1.';

export const notesKey = (profileId: string) => `${PREFIX}${profileId}`;

export function readNotes(profileId: string): string {
  try {
    return localStorage.getItem(notesKey(profileId)) ?? '';
  } catch {
    return '';
  }
}

/** Removes the notes of one profile, or of every profile when profileId is null. */
export function forgetNotes(profileId: string | null) {
  try {
    if (profileId) {
      localStorage.removeItem(notesKey(profileId));
      return;
    }
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k): k is string => !!k?.startsWith(PREFIX));
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Storage not available: nothing was kept.
  }
}

/** Empty notes are removed. Returns false when the browser would not keep them. */
export function writeNotes(profileId: string, text: string): boolean {
  try {
    if (text.trim()) localStorage.setItem(notesKey(profileId), text);
    else localStorage.removeItem(notesKey(profileId));
    return true;
  } catch {
    return false;
  }
}
