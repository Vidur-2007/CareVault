// How complete the passport's records are. Each check is a plain yes or no about what has been
// recorded, never about health. Pure, deterministic and unit-tested.
import type { AttentionItem, DocumentRecord, LabResult, Passport, Profile, RoutineMedicine, Visit } from '../../../contract/types';
import { daysBetween } from '../../lib/format';

export interface CompletenessCheck {
  id: string;
  label: string;
  done: boolean;
  /** What is missing, when not done. */
  detail: string;
  /** Where to fix it: the one record or medicine when only one needs it, otherwise a list of only those. */
  to: string;
  /** The link's words, named for the task ("Check HbA1c report", "Show the 2 records with no date"). */
  action: string;
}

export interface CompletenessInput {
  profile: Pick<Profile, 'emergencyContact' | 'bloodGroup'>;
  passport: Pick<Passport, 'allergies' | 'unconfirmed' | 'unresolved'>;
  routine: Pick<RoutineMedicine, 'id' | 'status' | 'dosesPerDay' | 'productName' | 'legacyReviewPending'>[];
  documents: Pick<DocumentRecord, 'id' | 'title' | 'clinicalDate' | 'state'>[];
  attention: Pick<AttentionItem, 'kind' | 'documentId'>[];
  labs: Pick<LabResult, 'status' | 'takenOn' | 'documentId'>[];
  visit: Pick<Visit, 'at'> | null;
  today: string;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

// ---------- records that need one action ----------

/** What a record can be missing; the Records list takes it as "?needs=", which holds no medical detail. */
export type RecordNeed = 'check' | 'date' | 'filing';
export const RECORD_NEEDS: readonly RecordNeed[] = ['check', 'date', 'filing'];
export const isRecordNeed = (v: string | null): v is RecordNeed => v !== null && (RECORD_NEEDS as readonly string[]).includes(v);

/** "Only the records that need …" on the Records list. */
export const RECORD_NEED_TEXT: Record<RecordNeed, string> = {
  check: 'values checked',
  date: 'a date',
  filing: 'to be added',
};

// A page opened from the Visit brief's links offers the way back to it, and the brief reads its
// checks again on return. Kept in the history entry's state, never in the address.
export const FROM_BRIEF = { from: 'visit-brief' } as const;
export const cameFromBrief = (state: unknown) => (state as { from?: unknown } | null)?.from === FROM_BRIEF.from;

type NeedInput = Pick<CompletenessInput, 'documents' | 'attention' | 'labs'>;

/**
 * The records, by id, that need the action. Values waiting for a check are of two kinds, kept
 * apart: results read automatically from a report, and values on a record that were not clear.
 */
export function recordsNeeding(need: RecordNeed, i: NeedInput): Set<string> {
  const ids = new Set(i.documents.map((d) => d.id));
  const of = (list: (string | null)[]) => new Set(list.filter((id): id is string => id !== null && ids.has(id)));
  if (need === 'date') return of(i.documents.filter((d) => d.clinicalDate === null).map((d) => d.id));
  if (need === 'filing') return of(i.documents.filter((d) => d.state === 'pending_review').map((d) => d.id));
  return of([...resultsWaiting(i), ...unclearValues(i)]);
}

const resultsWaiting = (i: NeedInput) => i.labs.filter((r) => r.status === 'read').map((r) => r.documentId);
const unclearValues = (i: NeedInput) => i.attention.filter((a) => a.kind === 'unverified_fields').map((a) => a.documentId);

/** The one record's page at the right place, or the list of only the records that need it. */
function recordLink(need: RecordNeed, i: NeedInput, one: (title: string) => string, many: (n: number) => string): { to: string; action: string } {
  const ids = [...recordsNeeding(need, i)];
  if (ids.length === 1) {
    const doc = i.documents.find((d) => d.id === ids[0])!;
    // The page opens at the fix: the date, "Add to the records", or the results read from a report
    // (a value that was not clear is checked from the top of the page).
    const at = need === 'date' ? '#date' : need === 'filing' ? '#filing' : resultsWaiting(i).includes(doc.id) ? '#results' : '';
    return { to: `/records/${doc.id}${at}`, action: one(doc.title) };
  }
  return { to: `/records?needs=${need}`, action: many(ids.length) };
}

export function completenessChecks(i: CompletenessInput): CompletenessCheck[] {
  const taking = i.routine.filter((m) => m.status === 'taking');
  const noFrequency = taking.filter((m) => m.dosesPerDay === null);
  const undated = i.documents.filter((d) => d.clinicalDate === null).length;
  const unfiled = i.documents.filter((d) => d.state === 'pending_review').length;
  const toCheck = recordsNeeding('check', i).size;
  // A result read automatically but kept without its report cannot be opened from a record.
  const loose = i.labs.filter((r) => r.status === 'read' && r.documentId === null).length;
  const recentResult = i.labs.some((r) => r.status !== 'read' && r.takenOn !== null && daysBetween(r.takenOn, i.today) <= 365);

  // A medicine on a prescription that nobody has settled is not confirmed either.
  const unsettled = i.passport.unconfirmed.length + (i.passport.unresolved ?? []).length;
  // The same rule as unconfirmedOf: not sure whether it is taken, or kept from the earlier version.
  const unsure = i.routine.filter((m) => m.status !== 'stopped' && (m.status === 'uncertain' || m.legacyReviewPending));
  const unresolved = i.passport.unresolved ?? [];

  const frequency = noFrequency.length === 1
    ? { to: `/passport/medicines/${noFrequency[0].id}`, action: `Enter how often ${noFrequency[0].productName} is taken` }
    : { to: '/passport#medicines', action: 'Enter how often each is taken' };
  const confirmed = unsettled === 1 && unsure.length === 1 && unresolved.length === 0
    ? { to: `/passport/medicines/${unsure[0].id}`, action: `Review ${unsure[0].productName}` }
    : unsettled === 1 && unresolved.length === 1 && unsure.length === 0
      ? { to: `/records/${unresolved[0].documentId}`, action: 'Open the prescription' }
      : { to: '/#attention', action: 'Review the medicines' };
  const checked = toCheck === 0 && loose > 0
    ? { to: '/passport/results', action: 'Open Test results' }
    : loose > 0
      ? { to: '/records?needs=check', action: 'Show the records to check' }
      : recordLink('check', i, (t) => `Check ${t}`, (n) => `Show the ${n} records to check`);

  return [
    { id: 'allergies', label: 'Allergies recorded', done: i.passport.allergies.state !== 'not_recorded',
      detail: 'No allergy is recorded, and "No known allergies" is not chosen either.', to: '/passport#health-title', action: 'Record allergies' },
    { id: 'emergency', label: 'Emergency contact added', done: !!i.profile.emergencyContact,
      detail: 'There is no emergency contact on the profile.', to: '/settings', action: 'Add an emergency contact' },
    { id: 'blood', label: 'Blood group recorded', done: !!i.profile.bloodGroup,
      detail: 'The blood group is not on the profile.', to: '/settings', action: 'Add the blood group' },
    { id: 'frequency', label: 'How often each medicine is taken', done: noFrequency.length === 0,
      detail: `Not entered for ${noFrequency.map((m) => m.productName).join(', ')}.`, ...frequency },
    { id: 'confirmed', label: 'Current use of every medicine confirmed', done: unsettled === 0,
      detail: `${plural(unsettled, 'medicine is', 'medicines are')} not confirmed or not settled.`, ...confirmed },
    { id: 'checked', label: 'Every value read automatically checked', done: toCheck + loose === 0,
      detail: `${plural(toCheck + loose, 'record has', 'records have')} values waiting for a check.`, ...checked },
    { id: 'dated', label: 'Every record has a date', done: undated === 0,
      detail: `${plural(undated, 'record has', 'records have')} no date.`,
      ...recordLink('date', i, (t) => `Add the date to ${t}`, (n) => `Show the ${n} records with no date`) },
    { id: 'filed', label: 'Every record added', done: unfiled === 0,
      detail: `${plural(unfiled, 'record is', 'records are')} not added yet.`,
      ...recordLink('filing', i, (t) => `Add ${t} to the records`, (n) => `Show the ${n} records not added yet`) },
    { id: 'results', label: 'A test result from the last 12 months', done: recentResult,
      detail: 'No checked test result is dated in the last 12 months.', to: '/passport/results', action: 'Open Test results' },
    { id: 'visit', label: 'Next visit planned', done: i.visit !== null,
      detail: 'No upcoming visit is planned.', to: '/passport#visit-title', action: 'Plan the next visit' },
  ];
}

/** "8 of 10 complete" and the share done, rounded down to whole percent. */
export function completenessSummary(checks: readonly CompletenessCheck[]): { done: number; total: number; percent: number } {
  const done = checks.filter((c) => c.done).length;
  return { done, total: checks.length, percent: checks.length ? Math.floor((done * 100) / checks.length) : 100 };
}

// ---------- the visit brief's report suggestions ----------

const REPORT_KINDS = new Set(['lab_report', 'test', 'imaging', 'discharge_summary', 'consultation']);

/** The newest filed report per test (or per title when no test is named), from the last 12 months. */
export function suggestedReports(docs: readonly DocumentRecord[], today: string, selected: readonly string[]): DocumentRecord[] {
  const newest = new Map<string, DocumentRecord>();
  for (const d of docs) {
    if (!REPORT_KINDS.has(d.kind) || d.state !== 'filed' || !d.clinicalDate || daysBetween(d.clinicalDate, today) > 365) continue;
    for (const key of d.testNames.length ? d.testNames : [d.title]) {
      const seen = newest.get(key);
      if (!seen || d.clinicalDate > seen.clinicalDate!) newest.set(key, d);
    }
  }
  return [...new Set(newest.values())].filter((d) => !selected.includes(d.id)).sort((a, b) => b.clinicalDate!.localeCompare(a.clinicalDate!));
}

