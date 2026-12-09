// Comparing two prescription lines (or a line with a routine entry) for the same medicine.
import type { PrescriptionLine } from '../../contract/types';
import { describeStrength, strengthSignature } from './normalize';

export type ComparableLine = Pick<PrescriptionLine, 'ingredients' | 'dosesPerDay' | 'instruction' | 'form'>;

const tidy = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

export function strengthDiffers(a: ComparableLine, b: ComparableLine): boolean {
  return strengthSignature(a.ingredients) !== strengthSignature(b.ingredients);
}

/** Same amounts, same number per day, same form and the same instruction text. */
export function linesIdentical(a: ComparableLine, b: ComparableLine): boolean {
  return (
    !strengthDiffers(a, b) &&
    a.dosesPerDay === b.dosesPerDay &&
    a.form === b.form &&
    tidy(a.instruction) === tidy(b.instruction)
  );
}

const perDay = (doses: number | null) => (doses === null ? 'not stated' : `${doses} a day`);

/** What changed between two lines for the same medicine, in words: '5 mg to 10 mg'. */
export function describeChange(before: ComparableLine, after: ComparableLine): string {
  const changes: string[] = [];
  if (strengthDiffers(before, after)) {
    changes.push(`${describeStrength(before.ingredients)} to ${describeStrength(after.ingredients)}`);
  }
  if (before.dosesPerDay !== after.dosesPerDay) {
    changes.push(`${perDay(before.dosesPerDay)} to ${perDay(after.dosesPerDay)}`);
  }
  if (before.form !== after.form) changes.push(`${before.form} to ${after.form}`);
  if (changes.length === 0) changes.push(`"${before.instruction}" to "${after.instruction}"`);
  return changes.join(', ');
}
