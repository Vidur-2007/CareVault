// A visit share: the passport and the reports the patient chose, frozen together when the link is
// made and encrypted on the device. Shared by core, the mock and the UI.
//
// Only what was read from each report goes in (checked lab values and prescription lines), never
// the original photo or PDF: the server keeps at most MAX_SHARE_CHARS of ciphertext per link.
import type { DocumentRecord, ID, ISODate, LabResult, PassportSnapshot, Prescriber, PrescriptionLine, SharedReport, Visit } from './types';

/** The server's limit on one encrypted share (server/share.ts MAX_CIPHERTEXT_CHARS). */
export const MAX_SHARE_CHARS = 200 * 1024;

/** How long a link can last, in days. Seven is the server's maximum. */
export const SHARE_DAYS = [1, 3, 7] as const;
export type ShareDays = (typeof SHARE_DAYS)[number];

/** The choices offered when a link is made, shortest first. None is chosen for the user. */
export const SHARE_DURATIONS = [
  { minutes: 10, label: '10 minutes' },
  { minutes: 30, label: '30 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 24 * 60, label: '1 day' },
  { minutes: 3 * 24 * 60, label: '3 days' },
  { minutes: 7 * 24 * 60, label: '7 days' },
] as const;

/** The shortest and longest a link can last, in hours (server/share.ts). */
export const MIN_SHARE_HOURS = 10 / 60;
export const MAX_SHARE_HOURS = 7 * 24;
export const validShareHours = (hours: unknown): hours is number =>
  typeof hours === 'number' && Number.isFinite(hours) && hours >= MIN_SHARE_HOURS - 1e-9 && hours <= MAX_SHARE_HOURS;

/** The payload version that carries reports. Version 2 holds the passport only. */
/** Shown when an open-once link is opened again (same words on the server path and in the mock). */
export const LINK_USED_MESSAGE = 'This link could be opened only once, and it has been opened.';

export const VISIT_SHARE_VERSION = 3;

const byNewest = (a: DocumentRecord, b: DocumentRecord) =>
  (b.clinicalDate ?? '').localeCompare(a.clinicalDate ?? '') || b.addedAt.localeCompare(a.addedAt);

/** The records that can go in a link: settled as this person's, filed, not a pack photo. Newest first; undated last. */
export function shareableReports(documents: readonly DocumentRecord[]): DocumentRecord[] {
  return documents
    .filter((d) => !d.ownerPending && d.state === 'filed' && d.kind !== 'medicine_pack')
    .sort((a, b) => (a.clinicalDate === null) !== (b.clinicalDate === null) ? (a.clinicalDate === null ? 1 : -1) : byNewest(a, b));
}

function daysBefore(date: ISODate, days: number): ISODate {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() - days);
  return t.toISOString().slice(0, 10);
}

/** Chosen to start with: the reports dated in the last twelve months (up to today). */
export function defaultReportIds(documents: readonly DocumentRecord[], today: ISODate, days = 365): ID[] {
  const from = daysBefore(today, days);
  return shareableReports(documents)
    .filter((d) => d.clinicalDate !== null && d.clinicalDate >= from && d.clinicalDate <= today)
    .map((d) => d.id);
}

/** The reports chosen for a visit that can go in a link, in list order. */
export function reportsForVisit(documents: readonly DocumentRecord[], visit: Pick<Visit, 'sharedDocumentIds'> | null): ID[] {
  const forVisit = new Set(visit?.sharedDocumentIds ?? []);
  return shareableReports(documents).filter((d) => forVisit.has(d.id)).map((d) => d.id);
}

/**
 * What the share dialog ticks to start with: the reports chosen for the planned visit. With no
 * visit planned, or none of its reports chosen (or none that can be shared), the last twelve months.
 */
export function initialReportIds(documents: readonly DocumentRecord[], today: ISODate, visit: Pick<Visit, 'sharedDocumentIds'> | null): ID[] {
  const forVisit = reportsForVisit(documents, visit);
  return forVisit.length > 0 ? forVisit : defaultReportIds(documents, today);
}

export interface ReportSources {
  documents: readonly DocumentRecord[];
  labs: readonly LabResult[];
  /** Prescription lines of the chosen prescriptions. */
  lines: readonly PrescriptionLine[];
  prescribers: readonly Prescriber[];
}

/** The chosen reports as they go into the link, newest first. Ids that are not shareable are left out. */
export function buildSharedReports(src: ReportSources, ids: readonly ID[]): SharedReport[] {
  const chosen = new Set(ids);
  return shareableReports(src.documents)
    .filter((d) => chosen.has(d.id))
    .map((d) => {
      const doctor = d.prescriberId ? src.prescribers.find((p) => p.id === d.prescriberId) : undefined;
      const doctorText = doctor ? `${doctor.name}${doctor.specialty ? `, ${doctor.specialty}` : ''}` : null;
      const labs = src.labs.filter((r) => r.documentId === d.id);
      return {
        documentId: d.id,
        title: d.title,
        kind: d.kind,
        clinicalDate: d.clinicalDate,
        by: d.kind === 'prescription' ? doctorText ?? d.facility : d.facility ?? doctorText,
        results: labs
          .filter((r) => r.status !== 'read')
          .map((r) => ({
            analyte: r.analyte, analyteKey: r.analyteKey, value: r.value, qualifier: r.qualifier ?? null, unit: r.unit,
            referenceText: r.referenceText, referenceLow: r.referenceLow, referenceHigh: r.referenceHigh,
            takenOn: r.takenOn ?? d.clinicalDate, corrected: r.status === 'corrected',
          })),
        uncheckedResults: labs.filter((r) => r.status === 'read').length,
        medicines: src.lines
          .filter((l) => l.documentId === d.id)
          .sort((a, b) => a.lineIndex - b.lineIndex)
          .map((l) => ({ productName: l.productName, instruction: l.instruction, checked: l.verified })),
      };
    });
}

/** What is encrypted for a link: version 3 with reports, version 2 for the passport alone. */
export function sharePayload(snapshot: PassportSnapshot, reports: SharedReport[] | null) {
  return reports === null ? { v: 2, snapshot } : { v: VISIT_SHARE_VERSION, snapshot, reports };
}

/**
 * The length of the ciphertext the server receives for this payload: its JSON in UTF-8, plus the
 * 16-byte AES-GCM tag, in base64url without padding. Exact, so the limit is checked beforehand.
 */
export function sealedChars(payload: unknown): number {
  const bytes = new TextEncoder().encode(JSON.stringify(payload)).length + 16;
  return Math.ceil((bytes * 4) / 3);
}

/** '84 KB of 200 KB'. */
export const sizeText = (chars: number, limit = MAX_SHARE_CHARS) => `${Math.max(1, Math.round(chars / 1024))} KB of ${Math.round(limit / 1024)} KB`;

/** Said when the chosen reports do not fit in one link. */
export const tooLargeMessage = (chars: number) =>
  `The chosen reports are too large for one link (${sizeText(chars)}). Remove some reports and try again.`;
