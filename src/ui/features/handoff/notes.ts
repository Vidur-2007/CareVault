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
