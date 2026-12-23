// What needs the user's attention (overview 8.1, 9.1, 9.5, 9.9). Pure. Each item's id is
// derived from what causes it, so it stays the same while the condition lasts.
// Reviews of prescriptions are never listed: a skipped or dismissed review stays on its document.
import { allergyItems } from '../../../contract/allergy';
import { safetyItems } from '../../../contract/medicineSafety';
import type { AttentionItem, DocumentRecord, FieldEvidence, HealthEntry, LabResult, RoutineMedicine } from '../../../contract/types';
import { isOwnerPending } from '../../../contract/review';
import { duplicateGroups } from '../../rules/totals';

export const DUPLICATE_WORDING = 'These medicines may contain the same active ingredient. Please verify them with a pharmacist or prescriber.';

/** Entries that may be taken: the ones totals and duplicate checks look at. */
export { isActive as mayBeTaken } from '../../rules/totals';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Ingredients in two or more entries that may be taken. */
export const duplicateIngredientGroups = (routine: readonly RoutineMedicine[]) => duplicateGroups(routine);

/** 'Paracetamol in Dolo 650 and Crocin Advance 500'. */
export function duplicateTitle(group: { ingredient: string; medicines: readonly RoutineMedicine[] }): string {
  return `${capitalize(group.ingredient)} in ${group.medicines.map((m) => m.productName).join(' and ')}`;
}

export function attentionItems(input: {
  documents: readonly DocumentRecord[];
  evidence: readonly FieldEvidence[];
  routine: readonly RoutineMedicine[];
  health?: readonly HealthEntry[];
  /** For the medicine cautions: the profile's age (null when not known) and its lab results. */
  age?: number | null;
  labs?: readonly LabResult[];
}): AttentionItem[] {
  const items: AttentionItem[] = allergyItems(input.routine, input.health ?? []);
  const documents = [...input.documents].sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt) || a.id.localeCompare(b.id));

  // "Yes, it is this profile's" is recorded on the patient-name evidence (contract request UI v2-7):
  // the name on the paper stays a mismatch, but the question has been answered.
  const pendingOwner = new Set(documents.filter((d) => isOwnerPending(d, input.evidence)).map((d) => d.id));
  for (const doc of documents) {
    if (pendingOwner.has(doc.id)) {
      items.push({
        id: `unassigned_import:${doc.id}`,
        kind: 'unassigned_import',
        title: `Whose record is "${doc.title}"?`,
        body: doc.patientNameRead
          ? doc.patientMatch === 'uncertain'
            ? `It only says ${doc.patientNameRead}, which is not enough to tell. Choose whose record it is, or remove it.`
            : `The name on it is ${doc.patientNameRead}. Choose whose record it is, or remove it.`
          : 'Choose whose record it is, or remove it.',
        documentId: doc.id,
        medicineIds: [],
      });
    }
  }

  for (const doc of documents) {
    // Whose record it is comes first; its values are checked once that is settled.
    if (pendingOwner.has(doc.id)) continue;
    const flagged = input.evidence.filter((e) => e.documentId === doc.id && e.status === 'needs_verification');
    if (flagged.length === 0) continue;
    items.push({
      id: `unverified_fields:${doc.id}`,
      kind: 'unverified_fields',
      title: `Check the values in "${doc.title}"`,
      body: `${capitalize(plural(flagged.length, 'value needs', 'values need'))} a look before they are used.`,
      documentId: doc.id,
      medicineIds: [],
    });
  }

  const pending = input.routine.filter((m) => m.legacyReviewPending).sort((a, b) => a.productName.localeCompare(b.productName) || a.id.localeCompare(b.id));
  if (pending.length > 0) {
    items.push({
      id: `legacy_routine_review:${pending[0].profileId}`,
      kind: 'legacy_routine_review',
      title: 'Confirm the medicines kept from the earlier version',
      body: `${capitalize(plural(pending.length, 'medicine was', 'medicines were'))} kept from before the update. Say which are still taken.`,
      documentId: null,
      medicineIds: pending.map((m) => m.id),
    });
  }

  for (const group of duplicateIngredientGroups(input.routine)) {
    const ids = group.medicines.map((m) => m.id);
    items.push({
      id: `possible_duplicate_ingredient:${group.ingredient}:${[...ids].sort().join('+')}`,
      kind: 'possible_duplicate_ingredient',
      title: duplicateTitle(group),
      body: DUPLICATE_WORDING,
      documentId: null,
      medicineIds: ids,
    });
  }
  // The medicine cautions come last: same kind twice, high-risk pairs, older adults, kidney.
  items.push(...safetyItems({ routine: input.routine, age: input.age ?? null, labs: input.labs ?? [] }));
  return items;
}
