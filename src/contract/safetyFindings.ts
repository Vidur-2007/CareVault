// Every safety finding about a person's medicines, in one list, for every output: Home, Passport,
// Possible conflicts, the visit brief, the second-opinion package, the handover note, the emergency
// card, print, saved snapshots, the share payload and the shared page. Shared by core and the mock.
// Pure and deterministic; nothing leaves the device.
//
// It only gathers what the fixed rules already find, unchanged: a medicine under a recorded allergy
// (allergy.ts), the same ingredient in two medicines (each side's duplicate check), and the medicine
// cautions with their published sources (medicineSafety.ts). Allergy conflicts come first. Nothing
// here comes from a language model, and nothing here says a medicine is safe.
import { allergyItems } from './allergy';
import { safetyItems } from './medicineSafety';
import { overlapUncheckedFlag } from './review';
import type { AttentionItem, HealthEntry, LabResult, Passport, PassportFinding, RoutineMedicine } from './types';

export const DUPLICATE_WORDING = 'These medicines may contain the same active ingredient. Please verify them with a pharmacist or prescriber.';

/** An ingredient found in two or more medicines that may be taken, as each side's duplicate check gives it. */
export interface DuplicateGroup {
  ingredient: string;
  medicines: readonly Pick<RoutineMedicine, 'id' | 'productName'>[];
}

export interface FindingsInput {
  routine: readonly RoutineMedicine[];
  health: readonly Pick<HealthEntry, 'kind' | 'text' | 'noneKnown'>[];
  /** Years, or null when the birth year is not recorded. */
  age: number | null;
  labs: readonly LabResult[];
  duplicates: readonly DuplicateGroup[];
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** 'Paracetamol in Dolo 650 and Crocin Advance 500'. */
export function duplicateTitle(group: DuplicateGroup): string {
  return `${capitalize(group.ingredient)} in ${group.medicines.map((m) => m.productName).join(' and ')}`;
}

/** The kinds of attention item that are safety findings. */
export const FINDING_KINDS = ['allergy_match', 'possible_duplicate_ingredient', 'medicine_caution'] as const;
const RANK: Record<string, number> = { allergy_match: 0, possible_duplicate_ingredient: 1, medicine_caution: 2 };

/** Allergy conflicts first, then the same ingredient twice, then the cautions; each rule's own order is kept. */
export function orderFindings<T extends Pick<AttentionItem, 'kind'>>(items: readonly T[]): T[] {
  return items
    .map((item, i) => ({ item, i }))
    .filter(({ item }) => item.kind in RANK)
    .sort((a, b) => RANK[a.item.kind] - RANK[b.item.kind] || a.i - b.i)
    .map(({ item }) => item);
}

/** Every safety finding, as attention items, allergy conflicts first. */
export function safetyFindings(input: FindingsInput): AttentionItem[] {
  const duplicates: AttentionItem[] = input.duplicates.map((group) => {
    const ids = group.medicines.map((m) => m.id);
    return {
      id: `possible_duplicate_ingredient:${group.ingredient}:${[...ids].sort().join('+')}`,
      kind: 'possible_duplicate_ingredient',
      title: duplicateTitle(group),
      body: DUPLICATE_WORDING,
      documentId: null,
      medicineIds: ids,
    };
  });
  return orderFindings([
    ...allergyItems(input.routine, input.health),
    ...duplicates,
    ...safetyItems({ routine: input.routine, age: input.age, labs: input.labs }),
  ]);
}

/** As frozen into a passport: what was found and where it comes from, without links into the records. */
export function toPassportFindings(items: readonly AttentionItem[], uncheckedProducts: readonly string[] = []): PassportFinding[] {
  const found: PassportFinding[] = orderFindings(items).map((a) => ({
    kind: a.kind === 'allergy_match' ? 'allergy' : a.kind === 'possible_duplicate_ingredient' ? 'duplicate' : 'caution',
    title: a.title,
    body: a.body,
    ...(a.source ? { source: { name: a.source.name, url: a.source.url } } : {}),
  }));
  // A medicine whose ingredients are not known could not be checked at all: said, never left out.
  return [...found, ...uncheckedProducts.map((name): PassportFinding => ({ kind: 'not_checked', title: name, body: overlapUncheckedFlag(name) }))];
}

/**
 * The findings of a passport. Passports frozen before findings were recorded (old snapshots, old
 * share links) only carry their duplicate-ingredient lines, which are shown as they were written.
 */
export function passportFindings(passport: Pick<Passport, 'flags'> & { findings?: readonly PassportFinding[] }): PassportFinding[] {
  if (passport.findings) return [...passport.findings].sort((a, b) => FROZEN_RANK[a.kind] - FROZEN_RANK[b.kind]);
  return passport.flags.map((f) => ({ kind: 'flag', title: f, body: '' }));
}
const FROZEN_RANK: Record<PassportFinding['kind'], number> = { allergy: 0, duplicate: 1, caution: 2, not_checked: 3, flag: 1 };

/** The allergy conflicts among a passport's findings. */
export const allergyFindings = (findings: readonly PassportFinding[]) => findings.filter((f) => f.kind === 'allergy');

/** 'Sulfa drugs: rash' and the other recorded allergies, or how the passport says there are none. */
export function allergiesText(allergies: Passport['allergies']): string {
  if (allergies.state === 'listed') return allergies.items.join('; ');
  return allergies.state === 'none_known' ? 'No known allergies' : 'Not recorded';
}
