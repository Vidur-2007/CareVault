import { holdsMedicines } from '../../../contract/documentKinds';
import type { CareVaultServices } from '../../../contract/services';
import type { DocumentRecord, ExtractedLine, ProposalRow, RoutineProposal, RowDecision } from '../../../contract/types';

import { toServiceError } from '../../hooks/toServiceError';
import { ASKED_ORDER, kindPill, rowName, strengthText } from '../review/reviewText';
import { UNKNOWN_TEXT, type LineCheck } from './checkText';

// A later upload is not necessarily a later visit. Compare clinical dates for this doctor only.
export function prescriptionVisit(record: DocumentRecord, documents: readonly DocumentRecord[]) {
  if (record.state === 'filed') return 'historical';
  if (!record.clinicalDate) return 'undated';
  const dates = documents.flatMap((d) =>
    d.id !== record.id && d.profileId === record.profileId && holdsMedicines(d.kind) &&
    d.prescriberId === record.prescriberId && d.state === 'filed' && d.clinicalDate ? [d.clinicalDate] : []);
  const latest = dates.sort().at(-1);
  if (!latest) return 'first';
  if (record.clinicalDate < latest) return 'historical';
  return record.clinicalDate === latest ? 'same' : 'followup';
}

/** Saving as current covers checked additions only. A dose change, overlap or potential
 * replacement needs a separate decision. The proposal already compares with the routine,
 * so also check for repeated lines and shared ingredients within this prescription. */
function currentAdditions(proposal: RoutineProposal): RowDecision[] {
  const lines = proposal.rows.flatMap((row) => row.line ? [row.line] : []);
  const key = (s: string) => s.trim().toLowerCase();
  return proposal.rows.flatMap((row) => {
    const line = row.line;
    if (row.kind !== 'new' || !row.asked || row.decision || !line?.verified || row.blockedByVerification || row.overlap?.length) return [];
    const repeated = lines.some((other) => other.lineIndex !== line.lineIndex && (
      key(other.productName) === key(line.productName) ||
      other.ingredients.some((a) => line.ingredients.some((b) => key(a.name) === key(b.name)))
    ));
    return repeated ? [] : [{ rowId: row.id, choice: 'started' }];
  });
}

export interface PrescriptionSaved {
  record: DocumentRecord;
  /** The document itself: it is filed whatever happens to the routine. */
  saved: string;
  /** What happened to the current medicine list. */
  message: string;
  /** Returned when earlier medicines are asked about, so the review can be put off with Not now. */
  proposal?: RoutineProposal | null;
  /** The changes still waiting for the family's answer, in the order Review changes asks them. */
  pending: ProposalRow[];
}

/** File the document first. If the routine has changed meanwhile, keep the saved
 * prescription and let the user reopen the record with the latest comparison. */
export async function savePrescription(
  services: CareVaultServices,
  document: DocumentRecord,
  lines: ExtractedLine[],
  current: boolean,
  visit: ReturnType<typeof prescriptionVisit>,
): Promise<PrescriptionSaved> {
  const result = await services.prescriptions.save(document.id, document.prescriberId!, lines);
  const record = await services.documents.fileRecord(document.id);
  let proposal = result.proposal;
  const saved = document.kind === 'discharge_summary' ? 'Medicines on discharge saved in Records.' : 'Prescription saved in Records.';
  let message = 'The current medicine list is unchanged.';
  if (!current || visit === 'historical' || !proposal) return { record, saved, message, pending: [] };

  const additions = currentAdditions(proposal);
  if (additions.length) {
    try {
      const result = await services.routine.decide(proposal.id, additions, proposal.routineRevision);
      proposal = result.proposal;
      const count = additions.length === 1 ? '1 new medicine' : `${additions.length} new medicines`;
      message = `${count} added to the current routine.`;
    } catch (err) {
      return { record, saved, message: `Could not update the routine. ${toServiceError(err).message}`, pending: [] };
    }
  }

  const remaining = proposal.rows.filter((r) => r.asked && !r.decision);
  const pending = ASKED_ORDER.flatMap((kind) => remaining.filter((r) => r.kind === kind));
  if (visit === 'followup' && remaining.some((r) => r.medicine)) {
    return { record, saved, message: `${message} Which earlier medicines should stay on the list?`, proposal, pending };
  }
  return { record, saved, message, pending };
}

/**
 * One change still waiting for an answer, named for the Done step: "Telmisartan: 40 mg on the list,
 * 80 mg on this prescription". A line that is not checked says why it stays off the list.
 */
export function pendingText(row: ProposalRow, check: LineCheck | undefined): string {
  const name = rowName(row);
  if (row.blockedByVerification) {
    const why = check?.state === 'unknown' ? UNKNOWN_TEXT[check.what].pill.toLowerCase() : 'not checked yet';
    return `${name}: ${why}. It stays off the medicine list and the calendar until it is checked.`;
  }
  switch (row.kind) {
    case 'changed': {
      const listed = row.medicine ? strengthText(row.medicine.ingredients) : null;
      const printed = row.line ? strengthText(row.line.ingredients) : null;
      return kindPill(row).label === 'Different strength'
        ? `${name}: ${listed} on the list, ${printed} on this prescription.`
        : `${name}: different instructions on this prescription.`;
    }
    case 'new': return `${name}: new on this prescription.`;
    case 'not_mentioned': return `${name}: on the list, not on this prescription.`;
    default: return `${name}: may be the same as a medicine on the list.`;
  }
}
