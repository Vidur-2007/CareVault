// Possible conflicts across the record: places where two sources say different things about the
// same medicine, test or report. Deterministic rules; each conflict shows both sources and leaves
// the decision to the user. It never picks a side and never says which one is right.
import type { DocumentRecord, LabResult, PrescriptionLine, Prescriber, RoutineMedicine } from '../../../contract/types';
import { formatDate } from '../../lib/format';
import { owned } from '../../lib/records';
import { lineDifferences, lineKey } from './compare';

export interface ConflictSource {
  label: string;
  to: string;
}

export interface Conflict {
  /** Stable for the same underlying records, so "Looked at" can be remembered. */
  id: string;
  kind: 'routine' | 'prescriptions' | 'results' | 'records';
  title: string;
  detail: string;
  sources: ConflictSource[];
}

export interface ConflictInput {
  routine: RoutineMedicine[];
  documents: DocumentRecord[];
  /** Lines of each prescription, by document id. */
  lines: Record<string, PrescriptionLine[]>;
  labs: LabResult[];
  prescribers: Pick<Prescriber, 'id' | 'name'>[];
}

const firstWord = (name: string) => name.trim().toLowerCase().split(/\s+/)[0] ?? '';
const strength = (m: Pick<RoutineMedicine, 'ingredients'>) => m.ingredients.map((i) => `${i.strength} ${i.unit}`).join(' + ');

/** Only records whose owner is settled, and lines someone compared with the paper, are weighed against each other. */
export function findConflicts(input: ConflictInput): Conflict[] {
  const i = {
    ...input,
    documents: owned(input.documents),
    lines: Object.fromEntries(Object.entries(input.lines).map(([id, lines]) => [id, lines.filter((l) => l.verified)])),
  };
  const out: Conflict[] = [];
  const doctor = (id: string | null) => i.prescribers.find((p) => p.id === id)?.name ?? 'A doctor';

  // 1. The same medicine listed twice in the current medicine list with different strengths.
  const active = i.routine.filter((m) => m.status === 'taking' || m.status === 'uncertain');
  for (let a = 0; a < active.length; a += 1) {
    for (let b = a + 1; b < active.length; b += 1) {
      const x = active[a];
      const y = active[b];
      if (lineKey(x) !== lineKey(y) || firstWord(x.productName) !== firstWord(y.productName) || strength(x) === strength(y)) continue;
      out.push({
        id: `routine:${[x.id, y.id].sort().join('|')}`, kind: 'routine',
        title: `${x.productName} and ${y.productName} are both listed as current`,
        detail: 'The same medicine is recorded twice with different strengths. Check which one is taken now.',
        sources: [{ label: x.productName, to: `/passport/medicines/${x.id}` }, { label: y.productName, to: `/passport/medicines/${y.id}` }],
      });
    }
  }

  // 2. Two doctors' latest prescriptions list the same medicine differently.
  const latest = new Map<string, DocumentRecord>();
  for (const d of i.documents) {
    if (d.kind !== 'prescription' || !d.prescriberId || !d.clinicalDate) continue;
    const seen = latest.get(d.prescriberId);
    if (!seen || d.clinicalDate > seen.clinicalDate!) latest.set(d.prescriberId, d);
  }
  const docs = [...latest.values()].sort((a, b) => a.id.localeCompare(b.id));
  for (let a = 0; a < docs.length; a += 1) {
    for (let b = a + 1; b < docs.length; b += 1) {
      for (const la of i.lines[docs[a].id] ?? []) {
        const lb = (i.lines[docs[b].id] ?? []).find((l) => lineKey(l) === lineKey(la));
        if (!lb) continue;
        const diff = lineDifferences(la, lb);
        if (!diff.length) continue;
        out.push({
          id: `rx:${docs[a].id}|${docs[b].id}|${lineKey(la)}`, kind: 'prescriptions',
          title: `${la.productName} is written differently by two doctors`,
          detail: `${doctor(docs[a].prescriberId)} (${formatDate(docs[a].clinicalDate!)}) and ${doctor(docs[b].prescriberId)} (${formatDate(docs[b].clinicalDate!)}): ${diff.join('; ')}. Please verify with the prescribers.`,
          sources: [{ label: `${doctor(docs[a].prescriberId)}, ${formatDate(docs[a].clinicalDate!)}`, to: `/records/${docs[a].id}` },
            { label: `${doctor(docs[b].prescriberId)}, ${formatDate(docs[b].clinicalDate!)}`, to: `/records/${docs[b].id}` }],
        });
      }
    }
  }

  // 3. Two different values for the same test on the same day.
  const byTestDay = new Map<string, LabResult[]>();
  for (const r of i.labs) {
    if (r.status === 'read' || !r.takenOn) continue;
    const key = `${r.analyteKey}|${r.unit}|${r.takenOn}`;
    byTestDay.set(key, [...(byTestDay.get(key) ?? []), r]);
  }
  for (const [key, rows] of byTestDay) {
    const values = [...new Set(rows.map((r) => r.value))];
    if (values.length < 2) continue;
    out.push({
      id: `labs:${key}`, kind: 'results',
      title: `Two different ${rows[0].analyte} results on ${formatDate(rows[0].takenOn!)}`,
      detail: `${values.map((v) => `${v} ${rows[0].unit}`).join(' and ')} are both recorded. Check them against the reports.`,
      sources: rows.map((r) => ({ label: `${r.value} ${r.unit}, ${r.documentId ? 'from a report' : 'typed from a paper report'}`, to: r.documentId ? `/records/${r.documentId}#results` : '/passport/results' })),
    });
  }

  // 4. Two records that may be the same report: same kind, same date, same title or same tests.
  const dated = i.documents.filter((d) => d.clinicalDate !== null);
  for (let a = 0; a < dated.length; a += 1) {
    for (let b = a + 1; b < dated.length; b += 1) {
      const x = dated[a];
      const y = dated[b];
      const sameTests = x.testNames.length > 0 && x.testNames.some((t) => y.testNames.includes(t));
      if (x.kind !== y.kind || x.clinicalDate !== y.clinicalDate || x.sha256 === y.sha256) continue;
      if (x.title.trim().toLowerCase() !== y.title.trim().toLowerCase() && !sameTests) continue;
      out.push({
        id: `records:${[x.id, y.id].sort().join('|')}`, kind: 'records',
        title: `${x.title} may be in the records twice`,
        detail: `Two ${x.kind === 'prescription' ? 'prescriptions' : 'reports'} dated ${formatDate(x.clinicalDate!)} look alike but are different files. Open both; if they are the same, one can be deleted.`,
        sources: [{ label: `${x.title} (added ${formatDate(x.addedAt)})`, to: `/records/${x.id}` }, { label: `${y.title} (added ${formatDate(y.addedAt)})`, to: `/records/${y.id}` }],
      });
    }
  }
  return out;
}

/** "Looked at" marks are kept per profile on this device only. */
export const SEEN_PREFIX = 'cv.conflictsSeen.';
export const seenKey = (profileId: string) => `${SEEN_PREFIX}${profileId}`;

/** What the check looks for, shown when nothing is found. */
export const CHECKED_RULES = [
  'the same medicine on the list twice with different strengths',
  "two doctors' latest prescriptions listing the same medicine differently",
  'two different results for the same test on the same day',
  'two records with the same date and title or tests that may be the same report',
];

/** Said plainly on the page, so an empty list is not read as "all safe". */
export const NOT_CHECKED = [
  'interactions other than the short list of high-risk pairs above: most interactions are not checked',
  'whether a dose or a daily total is too high for this person',
  'allergies to anything outside the common groups CareVault knows, such as sulfa medicines, penicillins and NSAIDs',
  'medicines whose ingredients are not known',
  'whether a medicine or a treatment is right for this person',
];
