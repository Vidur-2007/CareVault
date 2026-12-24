// CareVault contract v2: the safety check on a prescription's lines, once the person has confirmed
// each one, before the review step (attention.check). Shared by core and the mock.
//
// The confirmed lines are taken as if they were added to the medicines that may be taken now, and
// the shared safety findings (safetyFindings.ts: the fixed rules, allergy conflicts first) are
// worked out for that list. Only findings that involve a line of this prescription are returned:
// the others are already shown everywhere else. A medicine already on the list that a line repeats
// (the same name, or the same ingredients and strengths) is that line continuing, not a second one.
// Pure and deterministic; nothing here comes from a language model, and nothing says a medicine is safe.
import type { AttentionItem, ExtractedLine, ID, ISODateTime, RoutineMedicine } from './types';

/** The id a confirmed line has in the check, so a finding can name it. */
export const lineMedicineId = (lineIndex: number): ID => `prescription-line:${lineIndex}`;
export const isLineMedicineId = (id: ID) => id.startsWith('prescription-line:');

const norm = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();
const signature = (ingredients: RoutineMedicine['ingredients']) =>
  ingredients.map((i) => `${norm(i.name)} ${i.strength} ${i.unit}`).sort().join('+');

/** The lines as medicines that may be taken, for the check only. Never stored. */
export function linesAsMedicines(profileId: ID, lines: readonly ExtractedLine[], now: ISODateTime): RoutineMedicine[] {
  return lines.map((line) => ({
    id: lineMedicineId(line.lineIndex),
    profileId,
    productName: line.productName,
    // An ingredient with no readable strength (0) is still the ingredient: kept for the allergy and duplicate checks.
    ingredients: line.ingredients.filter((i) => i.name.trim() !== ''),
    form: line.form,
    dosesPerDay: line.dosesPerDay,
    instruction: line.instruction,
    status: 'taking',
    source: 'from_prescription',
    prescriberId: null,
    sourceDocumentId: null,
    replacedByMedicineId: null,
    lastConfirmedAt: null,
    legacyStatus: null,
    legacyReviewPending: false,
    schedule: line.schedule ?? null,
    createdAt: now,
    updatedAt: now,
  }));
}

/** The medicines on the list now, without the ones a line of this prescription repeats. */
export function alongside(routine: readonly RoutineMedicine[], lines: readonly ExtractedLine[]): RoutineMedicine[] {
  const names = new Set(lines.map((l) => norm(l.productName)));
  const signatures = new Set(lines.filter((l) => l.ingredients.length > 0).map((l) => signature(l.ingredients)));
  return routine.filter((m) => !names.has(norm(m.productName)) && !(m.ingredients.length > 0 && signatures.has(signature(m.ingredients))));
}

/** The findings that involve a line of this prescription, in the shared order. */
export function lineFindings(findings: readonly AttentionItem[]): AttentionItem[] {
  return findings.filter((f) => f.medicineIds.some(isLineMedicineId));
}
