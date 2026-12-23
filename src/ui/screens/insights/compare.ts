// Prescription against prescription: what one prescription lists compared with an earlier one.
// Lines are matched by their set of active ingredients (never by brand name alone), like the
// contextual review. It describes what is printed; it says nothing about what is taken.
import type { DocumentRecord, PrescriptionLine } from '../../../contract/types';

export type LineChange = 'added' | 'removed' | 'changed' | 'same';

export interface ComparedLine {
  change: LineChange;
  earlier: PrescriptionLine | null;
  later: PrescriptionLine | null;
  /** What differs, for 'changed': ['Strength: 40 mg → 80 mg', 'How often: 1 a day → 2 a day']. */
  differences: string[];
}

/** What a comparison reads from a line: a prescription line, or an entry of the medicine list. */
export type ComparableLine = Pick<PrescriptionLine, 'productName' | 'ingredients' | 'form' | 'dosesPerDay' | 'instruction'>;

const strength = (l: ComparableLine) => (l.ingredients.length ? l.ingredients.map((i) => `${i.strength} ${i.unit}`).join(' + ') : '');
const perDay = (n: number | null) => (n === null ? 'not printed' : n === 1 ? '1 a day' : `${n} a day`);

/** The set of active ingredients, or the product name when no ingredient was read. */
export function lineKey(l: Pick<PrescriptionLine, 'ingredients' | 'productName'>): string {
  const names = l.ingredients.map((i) => i.name.trim().toLowerCase()).filter(Boolean).sort();
  return names.length ? names.join('+') : `name:${l.productName.trim().toLowerCase().split(/\s+/)[0]}`;
}

export function lineDifferences(a: ComparableLine, b: ComparableLine): string[] {
  const out: string[] = [];
  if (strength(a) !== strength(b)) out.push(`Strength: ${strength(a) || 'not printed'} → ${strength(b) || 'not printed'}`);
  if (a.dosesPerDay !== b.dosesPerDay) out.push(`How often: ${perDay(a.dosesPerDay)} → ${perDay(b.dosesPerDay)}`);
  if (a.form !== b.form) out.push(`Form: ${a.form} → ${b.form}`);
  if (a.instruction.trim() !== b.instruction.trim()) out.push(`Instruction: ${a.instruction || 'none'} → ${b.instruction || 'none'}`);
  return out;
}

const ORDER: LineChange[] = ['changed', 'added', 'removed', 'same'];

/** Every line of both prescriptions, matched and sorted: changed, added, no longer listed, same. */
export function comparePrescriptions(earlier: readonly PrescriptionLine[], later: readonly PrescriptionLine[]): ComparedLine[] {
  const left = new Map<string, PrescriptionLine>();
  for (const l of earlier) if (!left.has(lineKey(l))) left.set(lineKey(l), l);
  const out: ComparedLine[] = [];
  const used = new Set<string>();
  for (const l of later) {
    const key = lineKey(l);
    const match = used.has(key) ? undefined : left.get(key);
    if (!match) {
      out.push({ change: 'added', earlier: null, later: l, differences: [] });
      continue;
    }
    used.add(key);
    const differences = lineDifferences(match, l);
    out.push({ change: differences.length ? 'changed' : 'same', earlier: match, later: l, differences });
  }
  for (const [key, l] of left) if (!used.has(key)) out.push({ change: 'removed', earlier: l, later: null, differences: [] });
  return ORDER.flatMap((c) => out.filter((x) => x.change === c));
}

/** The prescription from the same doctor just before this one, by date on the document. */
export function previousPrescription(doc: DocumentRecord, all: readonly DocumentRecord[]): DocumentRecord | null {
  if (!doc.clinicalDate) return null;
  return all
    .filter((d) => d.id !== doc.id && d.kind === 'prescription' && d.prescriberId === doc.prescriberId && d.clinicalDate !== null && d.clinicalDate < doc.clinicalDate!)
    .sort((a, b) => b.clinicalDate!.localeCompare(a.clinicalDate!))[0] ?? null;
}

export function compareSummary(lines: readonly ComparedLine[]): string {
  const n = (c: LineChange) => lines.filter((l) => l.change === c).length;
  const parts = [
    n('changed') && `${n('changed')} changed`,
    n('added') && `${n('added')} added`,
    n('removed') && `${n('removed')} no longer listed`,
    n('same') && `${n('same')} the same`,
  ].filter(Boolean);
  return parts.length ? `${parts.join(', ')}.` : 'Neither prescription lists any medicine.';
}
