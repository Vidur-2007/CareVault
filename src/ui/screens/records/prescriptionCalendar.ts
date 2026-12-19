import { holdsMedicines } from '../../../contract/documentKinds';
import type { CareVaultServices } from '../../../contract/services';
import type { DocumentRecord, ExtractedLine, RoutineProposal, RowDecision } from '../../../contract/types';

import { toServiceError } from '../../hooks/toServiceError';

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

/** File the document first. If the routine has changed meanwhile, keep the saved
 * prescription and let the user reopen the record with the latest comparison. */
export async function savePrescription(
  services: CareVaultServices,
  document: DocumentRecord,
  lines: ExtractedLine[],
  current: boolean,
  visit: ReturnType<typeof prescriptionVisit>,
) {
  const saved = await services.prescriptions.save(document.id, document.prescriberId!, lines);
  const record = await services.documents.fileRecord(document.id);
  let proposal = saved.proposal;
  const what = document.kind === 'discharge_summary' ? 'Medicines on discharge saved.' : 'Prescription saved.';
  let message = `${what} The current medicine list is unchanged.`;
  if (!current || visit === 'historical' || !proposal) return { record, message };

  const additions = currentAdditions(proposal);
  if (additions.length) {
    try {
      const result = await services.routine.decide(proposal.id, additions, proposal.routineRevision);
      proposal = result.proposal;
      const count = additions.length === 1 ? '1 new medicine' : `${additions.length} new medicines`;
      message = `${what} ${count} added to the current routine.`;
    } catch (err) {
      return { record, message: `${what} Could not update the routine. ${toServiceError(err).message}` };
    }
  }

  const remaining = proposal.rows.filter((r) => r.asked && !r.decision);
  if (visit === 'followup' && remaining.some((r) => r.medicine)) {
    return { record, message: `${message} Which earlier medicines should stay on the list?`, proposal };
  }
  if (remaining.some((r) => r.line)) message += ' Open the record to review the remaining lines.';
  return { record, message };
}
