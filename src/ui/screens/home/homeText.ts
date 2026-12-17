// Home: today's medicines, adding a record, what needs doing and the history. Only four attention
// kinds come from the attention list, each with one action; the medicines whose use is not
// confirmed and the prescription lines not settled join them from the passport. Pure, unit-tested.
import { asNeededOnly, MEAL_SLOTS, onGrid, weekdayOf } from '../../../contract/schedule';
import type { AttentionItem, AttentionKind, DocumentRecord, ISODate, MealSlot, Profile, RoutineMedicine } from '../../../contract/types';
import { stillTakes } from '../passport/passportText';

export const HOME_KINDS: readonly AttentionKind[] = ['unverified_fields', 'unassigned_import', 'possible_duplicate_ingredient', 'legacy_routine_review'];

/** The attention items Home shows: the four kinds only, whatever else the list holds. */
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

export interface TodaySlot { slot: MealSlot; medicines: RoutineMedicine[] }

/**
 * A day's medicines from the week grid's data: those at set times, slot by slot, for that weekday;
 * those taken only when needed; and those whose times nobody has confirmed.
 */
export function medicinesOn(current: readonly RoutineMedicine[], date: ISODate) {
  const day = weekdayOf(date);
  const slots: TodaySlot[] = MEAL_SLOTS
    .map((slot) => ({ slot, medicines: current.filter((m) => onGrid(m.schedule) && m.schedule.slots.includes(slot) && m.schedule.days.includes(day)) }))
    .filter((s) => s.medicines.length > 0);
  return {
    slots,
    asNeeded: current.filter((m) => asNeededOnly(m.schedule)),
    unset: current.filter((m) => !onGrid(m.schedule) && !asNeededOnly(m.schedule)),
  };
}

/** The date on a history card: the date of the record, never a badge. */
export const historyDate = (d: Pick<DocumentRecord, 'clinicalDate'>, format: (date: string) => string) =>
  (d.clinicalDate ? format(d.clinicalDate) : 'Date not known');
