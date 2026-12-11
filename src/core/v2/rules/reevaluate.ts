// Values stored by an earlier version of the reader, looked at again after an update and after
// every restore. Pure and idempotent. It only ever lowers a value to "needs verification": no value
// is changed, no correction is moved, and medicines already in the list are not touched (the
// passport says when their overlap could not be checked).
import type { DocumentRecord, FieldEvidence, PrescriptionLine, Profile } from '../../../contract/types';
import { checkedValue } from '../../../contract/review';
import { findDose } from '../../reading/parse';
import { readAsBrand } from './composition';
import { matchPatient } from './patient';
import { isLineVerified } from './routine';

/** Raised when the rules below change, so stored values are looked at once more. */
export const READING_RULES = 2;

export const RECHECK = {
  brand: 'This looks like a brand name, not an ingredient. If the ingredient is not printed, keep it as unknown.',
  half: 'An earlier version may have misread a half tablet (1/2) here. Please compare it with the original.',
  schedule: 'This schedule was read by an earlier version. Please compare it with the original.',
  invalid: 'This is not a value that can be used. Please type it again from the original.',
  noSource: 'The printed text was not kept, so this could not be rechecked. Please compare it with the original.',
  name: 'This name is not enough to tell whose record it is.',
} as const;

export interface StoredReadings {
  profiles: readonly Profile[];
  documents: readonly DocumentRecord[];
  fieldEvidence: readonly FieldEvidence[];
  prescriptionLines: readonly PrescriptionLine[];
}

function doubt(e: FieldEvidence, lineName: string | null): string | null {
  if (e.status === 'needs_verification' || e.status === 'unknown') return null;
  if (e.value !== null && (e.field === 'strength' || e.field === 'frequency' || e.field === 'unit')) {
    try {
      checkedValue(e.field, e.value, '9999-12-31');
    } catch {
      return RECHECK.invalid;
    }
  }
  // What the user typed is theirs; the rest of the rules are about how text was read.
  if (e.status === 'user_corrected') return null;
  if (e.field === 'ingredient' && e.value && lineName && readAsBrand(e.value, lineName)) return RECHECK.brand;
  if (e.field === 'frequency' && e.source !== 'user') {
    if (e.raw === null) return e.source === 'cloud' ? null : RECHECK.noSource;
    // '1/2-0-1/2' was cut to '2-0-1': a first slot that is a bottom, a last one that is a top.
    if (/^[24]\s?-.*-\s?[13]$/.test(e.raw)) return RECHECK.half;
    const again = findDose(e.raw);
    if (e.value !== null && (again.unclear || (again.dosesPerDay !== null && again.dosesPerDay !== Number(e.value)))) return RECHECK.schedule;
  }
  return null;
}

/** The rows that change. Running it on its own result changes nothing. */
export function reevaluate(stored: StoredReadings): { documents: DocumentRecord[]; fieldEvidence: FieldEvidence[]; prescriptionLines: PrescriptionLine[] } {
  const lower = (e: FieldEvidence, reason: string): FieldEvidence => ({ ...e, status: 'needs_verification', reasons: [...new Set([...e.reasons, reason])], reviewedAt: null });
  const names = new Map(stored.fieldEvidence.filter((e) => e.field === 'medicine_name').map((e) => [`${e.documentId}|${e.lineIndex}`, e.value ?? e.raw]));
  const changed = new Map<string, FieldEvidence>();
  for (const e of stored.fieldEvidence) {
    const reason = e.lineIndex === null ? null : doubt(e, names.get(`${e.documentId}|${e.lineIndex}`) ?? null);
    if (reason) changed.set(e.id, lower(e, reason));
  }

  // Filing a record was the user's answer to whose it is. One still waiting is asked again when its
  // name alone does not settle it.
  const documents: DocumentRecord[] = [];
  const profiles = new Map(stored.profiles.map((p) => [p.id, p.name]));
  for (const d of stored.documents) {
    const profileName = profiles.get(d.profileId);
    if (d.state !== 'pending_review' || d.patientMatch !== 'match' || !d.patientNameRead || profileName === undefined) continue;
    const evidence = stored.fieldEvidence.filter((e) => e.documentId === d.id && e.field === 'patient_name');
    if (evidence.length === 0 || evidence.some((e) => e.status !== 'extracted')) continue;
    const patientMatch = matchPatient(d.patientNameRead, profileName);
    if (patientMatch === 'match') continue;
    documents.push({ ...d, patientMatch });
    for (const e of evidence) changed.set(e.id, lower(e, RECHECK.name));
  }

  const current = stored.fieldEvidence.map((e) => changed.get(e.id) ?? e);
  const byDocument = group(current);
  const prescriptionLines = stored.prescriptionLines.flatMap((line) => {
    const mine = byDocument.get(line.documentId) ?? [];
    // Only ever lowered here: a line becomes verified when the user checks it.
    return line.verified && mine.length > 0 && !isLineVerified(mine, line) ? [{ ...line, verified: false }] : [];
  });
  return { documents, fieldEvidence: [...changed.values()], prescriptionLines };
}

function group(rows: readonly FieldEvidence[]): Map<string, FieldEvidence[]> {
  const out = new Map<string, FieldEvidence[]>();
  for (const e of rows) out.set(e.documentId, [...(out.get(e.documentId) ?? []), e]);
  return out;
}
