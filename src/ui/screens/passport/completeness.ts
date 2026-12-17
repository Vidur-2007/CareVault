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
  /** Where to fix it. */
  to: string;
}

export interface CompletenessInput {
  profile: Pick<Profile, 'emergencyContact' | 'bloodGroup'>;
  passport: Pick<Passport, 'allergies' | 'unconfirmed' | 'unresolved'>;
  routine: Pick<RoutineMedicine, 'status' | 'dosesPerDay' | 'productName'>[];
  documents: Pick<DocumentRecord, 'clinicalDate' | 'state'>[];
  attention: Pick<AttentionItem, 'kind'>[];
  labs: Pick<LabResult, 'status' | 'takenOn'>[];
  visit: Pick<Visit, 'at'> | null;
  today: string;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export function completenessChecks(i: CompletenessInput): CompletenessCheck[] {
  const taking = i.routine.filter((m) => m.status === 'taking');
  const noFrequency = taking.filter((m) => m.dosesPerDay === null);
  const undated = i.documents.filter((d) => d.clinicalDate === null).length;
  const unfiled = i.documents.filter((d) => d.state === 'pending_review').length;
  const fieldsToCheck = i.attention.filter((a) => a.kind === 'unverified_fields').length;
  const labsToCheck = i.labs.filter((r) => r.status === 'read').length;
  const recentResult = i.labs.some((r) => r.status !== 'read' && r.takenOn !== null && daysBetween(r.takenOn, i.today) <= 365);

  // A medicine on a prescription that nobody has settled is not confirmed either.
  const unsettled = i.passport.unconfirmed.length + (i.passport.unresolved ?? []).length;

  return [
    { id: 'allergies', label: 'Allergies recorded', done: i.passport.allergies.state !== 'not_recorded',
      detail: 'No allergy is recorded, and "No known allergies" is not chosen either.', to: '/passport#health-title' },
    { id: 'emergency', label: 'Emergency contact added', done: !!i.profile.emergencyContact,
      detail: 'There is no emergency contact on the profile.', to: '/settings' },
    { id: 'blood', label: 'Blood group recorded', done: !!i.profile.bloodGroup,
      detail: 'The blood group is not on the profile.', to: '/settings' },
    { id: 'frequency', label: 'How often each medicine is taken', done: noFrequency.length === 0,
      detail: `Not entered for ${noFrequency.map((m) => m.productName).join(', ')}.`, to: '/passport#medicines' },
    { id: 'confirmed', label: 'Current use of every medicine confirmed', done: unsettled === 0,
      detail: `${plural(unsettled, 'medicine is', 'medicines are')} not confirmed or not settled.`, to: '/#attention' },
    { id: 'checked', label: 'Every value read automatically checked', done: fieldsToCheck + labsToCheck === 0,
      detail: `${plural(fieldsToCheck + labsToCheck, 'record has', 'records have')} values waiting for a check.`, to: '/#attention' },
    { id: 'dated', label: 'Every record has a date', done: undated === 0,
      detail: `${plural(undated, 'record has', 'records have')} no date.`, to: '/records' },
    { id: 'filed', label: 'Every record added', done: unfiled === 0,
      detail: `${plural(unfiled, 'record is', 'records are')} not added yet.`, to: '/records' },
    { id: 'results', label: 'A test result from the last 12 months', done: recentResult,
      detail: 'No checked test result is dated in the last 12 months.', to: '/passport/results' },
    { id: 'visit', label: 'Next visit planned', done: i.visit !== null,
      detail: 'No upcoming visit is planned.', to: '/passport#visit-title' },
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

