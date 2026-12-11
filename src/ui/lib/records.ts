import type { DocumentRecord, PrescriptionLine } from '../../contract/types';

/** Records whose owner is settled: the only ones any page may draw on. */
export const owned = (docs: readonly DocumentRecord[]): DocumentRecord[] => docs.filter((d) => !d.ownerPending);

/** Added on a line nobody has compared with the paper. */
export const UNCHECKED = 'not checked against the paper';
export const uncheckedNote = (l: Pick<PrescriptionLine, 'verified'>): string => (l.verified ? '' : `, ${UNCHECKED}`);

export function ownerTitle(record: Pick<DocumentRecord, 'patientNameRead' | 'patientMatch'>, name: string): string {
  if (!record.patientNameRead) return `Is this ${name}’s record?`;
  return record.patientMatch === 'uncertain'
    ? `It only says “${record.patientNameRead}”. Is it ${name}’s record?`
    : `The name on it is ${record.patientNameRead}. Is it ${name}’s record?`;
}
