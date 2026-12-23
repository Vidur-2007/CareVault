// Home: today's medicines, adding a record, what needs doing and the history. Five attention
// kinds come from the attention list, each with one action; the medicines whose use is not
// confirmed and the prescription lines not settled join them from the passport. Pure, unit-tested.
import type { AttentionItem, AttentionKind, DocumentRecord, Profile } from '../../../contract/types';
import { stillTakes } from '../passport/passportText';

export const HOME_KINDS: readonly AttentionKind[] = ['allergy_match', 'unverified_fields', 'unassigned_import', 'possible_duplicate_ingredient', 'medicine_caution', 'legacy_routine_review'];

/** The attention items Home shows: these kinds only, whatever else the list holds. */
export const homeItems = (items: AttentionItem[]) => items.filter((i) => HOME_KINDS.includes(i.kind));

/** A link, or a dialog opened on Home. */
export type HomeAction = { label: string; to: string } | { label: string; dialog: 'assign' | 'duplicates' | 'legacy' };

export function attentionAction(item: AttentionItem, profile: Pick<Profile, 'relation'>): HomeAction {
  switch (item.kind) {
    case 'unverified_fields':
      return { label: 'Check the values', to: item.documentId ? `/records/${item.documentId}/verify` : '/records' };
    case 'unassigned_import':
      return { label: 'Choose whose record this is', dialog: 'assign' };
    case 'possible_duplicate_ingredient':
      return { label: 'Review the products', dialog: 'duplicates' };
    case 'allergy_match':
      return { label: 'Open the medicine', to: item.medicineIds[0] ? `/passport/medicines/${item.medicineIds[0]}` : '/passport#medicines' };
    case 'medicine_caution':
      return { label: 'See why and the source', to: '/passport/conflicts' };
    default:
      return { label: `Choose the medicines ${stillTakes(profile)}`, dialog: 'legacy' };
  }
}

/** How many records were added since the last backup, once there are three or more; otherwise 0. */
export function backupDue(docs: Pick<DocumentRecord, 'addedAt'>[], lastBackupAt: string | null): number {
  const since = lastBackupAt ? Date.parse(lastBackupAt) : 0;
  const n = docs.filter((d) => Date.parse(d.addedAt) > since).length;
  return n >= 3 ? n : 0;
}

/** The date on a history card: the date of the record, never a badge. */
export const historyDate = (d: Pick<DocumentRecord, 'clinicalDate'>, format: (date: string) => string) =>
  (d.clinicalDate ? format(d.clinicalDate) : 'Date not known');
