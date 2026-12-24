// The plan behind "Get ready for the visit": a small team of CareVault's own checks, each one a step
// of a graph that the executor runs (executor.ts). Every step reaches the records through the
// services, on this device; nothing is sent anywhere.
//
//   Stage 1, gather (all at once):   profile, medicines, records, results, visit, passport, attention
//   Stage 2, check (each starts when what it needs is in):
//     unconfirmed (medicines, passport)        duplicates (medicines)
//     conflicts (profile, medicines, records, results, attention)
//     reviews (records, profile)               recent (records, results, visit)
//     completeness (profile, medicines, records, results, visit, passport, attention)
//     questions (visit)
//   Stage 3: checklist, after every check, whichever of them worked
//   Stage 4: brief, the offer of the visit brief
//
// The checks list what the record says and what is missing. They never judge health, a dose or a
// result: the same rules and words as Home, the Passport, Possible conflicts and the Visit brief.
import type { CareVaultServices } from '../../../contract/services';
import type {
  AttentionItem, DocumentRecord, IngredientTotal, ISODate, LabResult, Passport, Prescriber, Profile, RoutineMedicine, Visit,
} from '../../../contract/types';
import { unresolvedText } from '../../lib/changes';
import { daysBetween, formatDate } from '../../lib/format';
import { owned } from '../../lib/records';
import { findConflicts } from '../../screens/insights/conflicts';
import { completenessChecks, suggestedReports, type CompletenessCheck } from '../../screens/passport/completeness';
import { DUPLICATE_SENTENCE, unconfirmedOf } from '../../screens/passport/passportText';
import { buildSeries, recentSeries, waitingForCheck } from '../../screens/results/resultsText';
import { offeredRows } from '../../screens/review/reviewText';
import type { PlanStep, StepResult } from './executor';

// ---------- the checklist ----------

export type ChecklistAction = 'ask_about' | 'ask' | 'bring' | 'finish' | 'check' | 'fill_in';

/** In this order on the checklist: what to raise with the doctor first, then what to take, then what to do before. */
export const ACTION_ORDER: readonly ChecklistAction[] = ['ask_about', 'ask', 'bring', 'finish', 'check', 'fill_in'];

export const ACTION_LABEL: Record<ChecklistAction, string> = {
  ask_about: 'Ask about', ask: 'Ask', bring: 'Bring', finish: 'Finish', check: 'Check', fill_in: 'Fill in',
};

export interface ChecklistItem {
  /** Stable for the same finding. */
  id: string;
  action: ChecklistAction;
  text: string;
  detail?: string;
  to: string;
  linkLabel: string;
  /** The step that found it. */
  from: string;
  /** Lower first, within its action. */
  rank: number;
}

export interface Checklist {
  items: ChecklistItem[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Ordered by action, then rank, then text; each finding once. */
export function assembleChecklist(groups: readonly (readonly ChecklistItem[] | undefined)[]): Checklist {
  const seen = new Set<string>();
  const items: ChecklistItem[] = [];
  for (const item of groups.flatMap((g) => g ?? [])) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  items.sort((a, b) => ACTION_ORDER.indexOf(a.action) - ACTION_ORDER.indexOf(b.action) || a.rank - b.rank || a.text.localeCompare(b.text));
  return { items };
}

export function checklistCounts(items: readonly ChecklistItem[]): string {
  if (items.length === 0) return 'Nothing to add to the list';
  const parts = ACTION_ORDER.map((a) => [a, items.filter((i) => i.action === a).length] as const)
    .filter(([, n]) => n > 0)
    .map(([a, n]) => `${n} ${ACTION_LABEL[a].toLowerCase()}`);
  return `${plural(items.length, 'thing', 'things')}: ${parts.join(', ')}`;
}

// ---------- the checks, pure ----------

export function unconfirmedItems(routine: RoutineMedicine[], passport: Pick<Passport, 'unresolved'>): ChecklistItem[] {
  return [
    ...unconfirmedOf(routine).map((m): ChecklistItem => ({
      id: `unconfirmed:${m.id}`, action: 'ask_about', text: `${m.productName}: use not confirmed`,
      detail: 'Whether it is still taken is not recorded.', to: `/passport/medicines/${m.id}`, linkLabel: 'Open the medicine', from: 'unconfirmed', rank: 3,
    })),
    ...(passport.unresolved ?? []).map((u, i): ChecklistItem => ({
      id: `unresolved:${u.documentId}:${i}`, action: 'ask_about', text: `On a prescription, not settled: ${unresolvedText(u)}`,
      to: `/records/${u.documentId}`, linkLabel: 'Open the prescription', from: 'unconfirmed', rank: 4,
    })),
  ];
}

export function duplicateItems(totals: IngredientTotal[]): ChecklistItem[] {
  return totals.map((t) => ({
    id: `duplicate:${t.ingredient}`, action: 'ask_about', text: `${capital(t.ingredient)} in ${t.parts.map((p) => p.productName).join(' and ')}`,
    detail: DUPLICATE_SENTENCE, to: '/passport/conflicts', linkLabel: 'See the products', from: 'duplicates', rank: 1,
  }));
}

export function conflictItems(input: {
  routine: RoutineMedicine[]; documents: DocumentRecord[]; lines: Parameters<typeof findConflicts>[0]['lines']; labs: LabResult[];
  prescribers: Pick<Prescriber, 'id' | 'name'>[]; attention: AttentionItem[];
}): ChecklistItem[] {
  const safety = input.attention
    .filter((a) => a.kind === 'allergy_match' || a.kind === 'medicine_caution')
    .map((a): ChecklistItem => ({
      id: `attention:${a.id}`, action: 'ask_about', text: a.title, to: a.kind === 'allergy_match' && a.medicineIds[0] ? `/passport/medicines/${a.medicineIds[0]}` : '/passport/conflicts',
      linkLabel: a.kind === 'allergy_match' ? 'Open the medicine' : 'See why and the source', from: 'conflicts', rank: 0,
    }));
  const conflicts = findConflicts(input).map((c): ChecklistItem => ({
    id: `conflict:${c.id}`, action: 'ask_about', text: c.title, detail: c.detail, to: '/passport/conflicts', linkLabel: 'See both sources', from: 'conflicts', rank: 2,
  }));
  return [...safety, ...conflicts];
}

/** The newest prescription of each doctor (owned records only). */
export function latestPrescriptions(docs: DocumentRecord[]): DocumentRecord[] {
  const latest = new Map<string, DocumentRecord>();
  for (const d of owned(docs)) {
    if (d.kind !== 'prescription' || !d.prescriberId) continue;
    const seen = latest.get(d.prescriberId);
    if (!seen || (d.clinicalDate ?? '') > (seen.clinicalDate ?? '')) latest.set(d.prescriberId, d);
  }
  return [...latest.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function reviewItems(open: { doc: DocumentRecord; open: number; doctor: string | null }[]): ChecklistItem[] {
  return open.filter((r) => r.open > 0).map((r) => ({
    id: `review:${r.doc.id}`, action: 'finish',
    text: `The review of ${r.doctor ? `${r.doctor}'s` : 'the'} prescription of ${formatDate(r.doc.clinicalDate ?? r.doc.addedAt)}`,
    detail: `${plural(r.open, 'medicine is', 'medicines are')} not answered yet.`,
    to: `/records/${r.doc.id}/review`, linkLabel: 'Review changes', from: 'reviews', rank: 0,
  }));
}

export function recentItems(input: { documents: DocumentRecord[]; labs: LabResult[]; visit: Visit | null; today: ISODate }): ChecklistItem[] {
  const docs = owned(input.documents);
  const chosen = input.visit ? docs.filter((d) => input.visit!.sharedDocumentIds.includes(d.id)) : [];
  const suggested = input.visit ? suggestedReports(docs, input.today, input.visit.sharedDocumentIds) : suggestedReports(docs, input.today, []);
  const dated = (d: DocumentRecord) => (d.clinicalDate ? `${d.title}, ${formatDate(d.clinicalDate)}` : d.title);
  const waiting = new Map<string, LabResult[]>();
  for (const r of waitingForCheck(input.labs)) if (r.documentId) waiting.set(r.documentId, [...(waiting.get(r.documentId) ?? []), r]);
  return [
    ...chosen.map((d, i): ChecklistItem => ({
      id: `bring:${d.id}`, action: 'bring', text: dated(d), detail: 'Chosen for this visit.', to: `/records/${d.id}`, linkLabel: 'Open the report', from: 'recent', rank: i,
    })),
    ...suggested.map((d, i): ChecklistItem => ({
      id: `bring:${d.id}`, action: 'bring', text: dated(d), detail: input.visit ? 'A recent report, not chosen for the visit yet.' : 'A recent report.',
      to: input.visit ? '/passport/visit-brief' : `/records/${d.id}`, linkLabel: input.visit ? 'Choose it in the visit brief' : 'Open the report', from: 'recent', rank: 100 + i,
    })),
    ...[...waiting.entries()].map(([documentId, rows]): ChecklistItem => {
      const doc = docs.find((d) => d.id === documentId);
      return {
        id: `check:${documentId}`, action: 'check', text: `${doc?.title ?? 'A report'}: ${plural(rows.length, 'value', 'values')} read automatically`,
        detail: 'Not checked against the paper yet.', to: `/records/${documentId}#results`, linkLabel: 'Check the values', from: 'recent', rank: 1,
      };
    }),
  ];
}

const FILL_IN: Partial<Record<string, string>> = {
  allergies: 'allergies not recorded',
  emergency: 'emergency contact missing',
  blood: 'blood group missing',
  results: 'no checked test result from the last 12 months',
  visit: 'no upcoming visit planned',
};

/** What is missing from the record, as "Fill in" lines; unconfirmed medicines are their own check. */
export function completenessItems(checks: CompletenessCheck[], attention: AttentionItem[]): ChecklistItem[] {
  const gaps = checks
    .filter((c) => !c.done && c.id !== 'confirmed' && c.id !== 'checked')
    .map((c): ChecklistItem => ({
      id: `fill:${c.id}`, action: 'fill_in',
      // A fixed short line where there is one; otherwise the check's own sentence ("1 record has no date").
      text: FILL_IN[c.id] ? capital(FILL_IN[c.id]!) : c.id === 'frequency' ? c.label : c.detail.replace(/\.$/, ''),
      detail: FILL_IN[c.id] || c.id === 'frequency' ? c.detail : undefined,
      to: c.to, linkLabel: c.action, from: 'completeness', rank: checks.indexOf(c),
    }));
  const unverified = attention.filter((a) => a.kind === 'unverified_fields').map((a): ChecklistItem => ({
    id: `verify:${a.id}`, action: 'check', text: a.title, detail: a.body || undefined, to: a.documentId ? `/records/${a.documentId}/verify` : '/records',
    linkLabel: 'Check the values', from: 'completeness', rank: 0,
  }));
  return [...unverified, ...gaps];
}

export function questionItems(visit: Visit | null): ChecklistItem[] {
  return (visit?.questions ?? []).map((q, i) => ({
    id: `question:${q.id}`, action: 'ask', text: q.text, to: '/passport#questions', linkLabel: 'Edit the questions', from: 'questions', rank: i,
  }));
}

// ---------- the plan ----------

export interface VisitPrepOutputs {
  profile: { profile: Profile; prescribers: Prescriber[] };
  medicines: RoutineMedicine[];
  records: DocumentRecord[];
  results: LabResult[];
  visit: Visit | null;
  passport: Passport;
  attention: AttentionItem[];
  unconfirmed: ChecklistItem[];
  duplicates: ChecklistItem[];
  conflicts: ChecklistItem[];
  reviews: ChecklistItem[];
  recent: ChecklistItem[];
  completeness: ChecklistItem[];
  questions: ChecklistItem[];
  checklist: Checklist;
  brief: { visit: string | null };
}

export type StepId = keyof VisitPrepOutputs & string;
type Run<K extends StepId> = (inputs: Partial<VisitPrepOutputs>, context: { attempt: number }) => Promise<StepResult<VisitPrepOutputs[K]>>;
/** Wraps a step's work, e.g. to slow it down so it can be watched, or to practise a failure. */
export type StepWrapper = (id: StepId, run: Run<StepId>) => Run<StepId>;

export const CHECK_STEPS = ['unconfirmed', 'duplicates', 'conflicts', 'reviews', 'recent', 'completeness', 'questions'] as const satisfies readonly StepId[];

const found = (items: ChecklistItem[], none: string, some: (n: number) => string): StepResult<ChecklistItem[]> =>
  ({ value: items, count: items.length, flagged: items.length > 0, found: items.length ? some(items.length) : none });

export function visitPrepPlan(services: CareVaultServices, at: { profileId: string; today: ISODate }, wrap?: StepWrapper): PlanStep<VisitPrepOutputs>[] {
  const s = services;
  const pid = at.profileId;
  const step = <K extends StepId>(id: K, label: string, does: string, deps: { needs?: StepId[]; after?: StepId[] }, run: Run<K>): PlanStep<VisitPrepOutputs> => ({
    id, label, does, ...deps, run: wrap ? wrap(id, run as Run<StepId>) : (run as Run<StepId>),
  });

  return [
    // Stage 1: gather.
    step('profile', 'Profile', 'Reads the profile and the doctors on it', {}, async () => {
      const [profiles, prescribers] = await Promise.all([s.profiles.list(), s.profiles.prescribers(pid)]);
      const profile = profiles.find((p) => p.id === pid);
      if (!profile) throw new Error('The profile is not on this device.');
      return { value: { profile, prescribers }, found: `${profile.name}, ${plural(prescribers.length, 'doctor', 'doctors')} recorded` };
    }),
    step('medicines', 'Medicine list', 'Reads the medicine list', {}, async () => {
      const list = await s.routine.list(pid);
      const taking = list.filter((m) => m.status === 'taking').length;
      return { value: list, count: list.length, found: `${plural(list.length, 'medicine', 'medicines')} on the list, ${taking} taken now` };
    }),
    step('records', 'Records', 'Reads the list of records', {}, async () => {
      const docs = await s.documents.list(pid);
      return { value: docs, count: docs.length, found: plural(docs.length, 'record', 'records') };
    }),
    step('results', 'Test results', 'Reads the test results', {}, async () => {
      const labs = await s.labs.list(pid);
      const waiting = waitingForCheck(labs).length;
      return { value: labs, count: labs.length, found: `${plural(labs.length, 'result', 'results')}${waiting ? `, ${waiting} not checked yet` : ''}` };
    }),
    step('visit', 'Next visit', 'Reads the next visit and its questions', {}, async () => {
      const v = await s.visits.next(pid);
      return { value: v, found: v ? `${formatDate(v.at)}, ${plural(v.questions.length, 'question', 'questions')} saved` : 'No visit planned' };
    }),
    step('passport', 'Passport', 'Prepares the passport as it is now', {}, async () => {
      const p = await s.passport.live(pid);
      return { value: p, found: `${plural(p.currentMedicines.length, 'medicine', 'medicines')} now, ${plural(p.recentChanges.length, 'change', 'changes')} in the last 90 days` };
    }),
    step('attention', 'Needs attention', 'Reads what Home lists as needing attention', {}, async () => {
      const items = await s.attention.list(pid);
      return { value: items, count: items.length, found: plural(items.length, 'item', 'items') };
    }),

    // Stage 2: check, each with only what it needs.
    step('unconfirmed', 'Medicines not confirmed', 'Finds medicines whose use is not confirmed', { needs: ['medicines', 'passport'] }, async (i) =>
      found(unconfirmedItems(i.medicines!, i.passport!), 'Every medicine is confirmed', (n) => plural(n, 'medicine to ask about', 'medicines to ask about'))),
    step('duplicates', 'Duplicate ingredients', 'Looks for the same ingredient in two medicines', { needs: ['medicines'] }, async () =>
      found(duplicateItems(await s.routine.ingredientTotals(pid)), 'No ingredient in two medicines', (n) => plural(n, 'ingredient in two medicines', 'ingredients in two medicines'))),
    step('conflicts', 'Possible conflicts', 'Looks for records that say different things', { needs: ['profile', 'medicines', 'records', 'results', 'attention'] }, async (i) => {
      const rx = i.records!.filter((d) => d.kind === 'prescription');
      const lines = Object.fromEntries(await Promise.all(rx.map(async (d) => [d.id, await s.prescriptions.lines(d.id)] as const)));
      const items = conflictItems({ routine: i.medicines!, documents: i.records!, lines, labs: i.results!, prescribers: i.profile!.prescribers, attention: i.attention! });
      return found(items, 'No records that disagree', (n) => plural(n, 'thing to ask about', 'things to ask about'));
    }),
    step('reviews', 'Prescription reviews', 'Finds prescription reviews not finished', { needs: ['records', 'profile'] }, async (i) => {
      const open = await Promise.all(latestPrescriptions(i.records!).map(async (doc) => ({
        doc, open: offeredRows((await s.routine.proposalFor(doc.id))?.rows ?? [], true).length,
        doctor: i.profile!.prescribers.find((p) => p.id === doc.prescriberId)?.name ?? null,
      })));
      return found(reviewItems(open), 'Every review is finished', (n) => plural(n, 'review not finished', 'reviews not finished'));
    }),
    step('recent', 'Recent results', 'Gathers recent reports and results', { needs: ['records', 'results', 'visit'] }, async (i) => {
      const items = recentItems({ documents: i.records!, labs: i.results!, visit: i.visit ?? null, today: at.today });
      const tests = recentSeries(buildSeries(i.results!), at.today).length;
      const bring = items.filter((x) => x.action === 'bring').length;
      return { value: items, count: items.length, flagged: items.length > 0, found: `${plural(tests, 'test', 'tests')} in the last 12 months, ${plural(bring, 'report', 'reports')} to bring` };
    }),
    step('completeness', 'Record completeness', 'Checks what is missing from the record', { needs: ['profile', 'medicines', 'records', 'results', 'visit', 'passport', 'attention'] }, async (i) => {
      const checks = completenessChecks({
        profile: i.profile!.profile, passport: i.passport!, routine: i.medicines!, documents: owned(i.records!), attention: i.attention!, labs: i.results!,
        visit: i.visit ?? null, today: at.today,
      });
      const items = completenessItems(checks, i.attention!);
      const done = checks.filter((c) => c.done).length;
      return { value: items, count: items.length, flagged: items.length > 0, found: `${done} of ${checks.length} complete` };
    }),
    step('questions', 'Visit questions', 'Gathers the questions saved for the visit', { needs: ['visit'] }, async (i) =>
      found(questionItems(i.visit ?? null), i.visit ? 'No questions saved' : 'No visit planned', (n) => plural(n, 'question saved', 'questions saved'))),

    // Stage 3: the checklist, with whatever the checks found, even when one of them failed.
    step('checklist', 'Checklist', 'Puts what was found in order', { after: [...CHECK_STEPS] }, async (i) => {
      const list = assembleChecklist(CHECK_STEPS.map((id) => i[id]));
      return { value: list, count: list.items.length, found: checklistCounts(list.items) };
    }),

    // Stage 4: the offer of the visit brief.
    step('brief', 'Visit brief', 'Gets the visit brief ready to open', { needs: ['checklist', 'visit', 'profile'] }, async (i) => {
      const v = i.visit ?? null;
      const doctor = v ? i.profile!.prescribers.find((p) => p.id === v.prescriberId)?.name ?? null : null;
      const text = v ? `the visit${doctor ? ` with ${doctor}` : ''} on ${formatDate(v.at)}` : null;
      const soon = v ? daysBetween(at.today, v.at.slice(0, 10)) : null;
      return {
        value: { visit: text },
        found: text ? `Ready for ${text}${soon === 0 ? ', today' : soon !== null && soon > 0 ? `, in ${plural(soon, 'day', 'days')}` : ''}` : 'Ready; no visit is planned yet',
      };
    }),
  ];
}
