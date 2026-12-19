// Pure helpers of the visit share page (VisitShareSections.tsx). Unit-tested.
import type { LabResult, SharedReport } from '../../../contract/types';
import { KIND_LABEL } from '../../lib/labels';
import { formatDate } from '../../lib/format';

/** The checked values of the shared reports as results, so the app's own trends can draw them. */
export function resultsOf(reports: readonly SharedReport[]): LabResult[] {
  return reports.flatMap((r) => r.results.map((v, i): LabResult => ({
    id: `${r.documentId}-${i}`,
    profileId: '',
    documentId: r.documentId,
    analyte: v.analyte,
    analyteKey: v.analyteKey,
    value: v.value,
    qualifier: v.qualifier ?? null,
    unit: v.unit,
    referenceText: v.referenceText,
    referenceLow: v.referenceLow,
    referenceHigh: v.referenceHigh,
    takenOn: v.takenOn,
    raw: null,
    status: v.corrected ? 'corrected' : 'checked',
    source: 'user',
    createdAt: '',
    updatedAt: '',
  })));
}

/** 'Lab report · 12 Nov 2026 · Metropolis Labs'. */
export function reportMeta(r: Pick<SharedReport, 'kind' | 'clinicalDate' | 'by'>): string {
  return [KIND_LABEL[r.kind], r.clinicalDate ? formatDate(r.clinicalDate) : 'Date not known', r.by].filter(Boolean).join(' · ');
}

/** What opening the report shows, in a few words: '6 values', '3 medicines', 'No values read'. */
export function reportSummary(r: Pick<SharedReport, 'results' | 'medicines' | 'uncheckedResults'>): string {
  const parts: string[] = [];
  if (r.results.length) parts.push(r.results.length === 1 ? '1 value' : `${r.results.length} values`);
  if (r.medicines.length) parts.push(r.medicines.length === 1 ? '1 medicine' : `${r.medicines.length} medicines`);
  return parts.join(', ') || 'No values read';
}

export const ORIGINALS_NOTE = 'Original photos and PDFs are not in this link. They are kept on the patient’s phone.';
