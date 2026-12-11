// The medical journey: records, medicine changes, typed-in results and saved passports in one
// chronology, newest first, grouped by month. Anything without a known date is listed apart with
// the reason, never placed on a guessed date. Pure and deterministic.
import { localDay } from '../../../contract/today';
import type { DocumentRecord, LabResult, PassportSnapshot, Prescriber, RoutineEvent, Visit } from '../../../contract/types';
import { formatDate } from '../../lib/format';
import { owned } from '../../lib/records';
import { KIND_LABEL } from '../../lib/labels';

export type JourneyKind = 'record' | 'medicine' | 'result' | 'passport' | 'visit';

export interface JourneyItem {
  id: string;
  kind: JourneyKind;
  date: string | null;              // YYYY-MM-DD
  title: string;
  detail: string;
  to: string | null;
}

export interface JourneyMonth {
  key: string;                       // '2026-11'
  label: string;                     // 'November 2026'
  items: JourneyItem[];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const EVENT_TITLE: Partial<Record<RoutineEvent['type'], string>> = {
  added: 'Reported taking', changed: 'Changed', stopped: 'Stopped', replaced: 'Replaced', not_started: 'Prescribed, not started', restarted: 'Taking again',
};

export interface JourneyInput {
  documents: DocumentRecord[];
  events: RoutineEvent[];
  labs: LabResult[];
  snapshots: PassportSnapshot[];
  visit: Visit | null;
  prescribers: Pick<Prescriber, 'id' | 'name'>[];
}

export function buildJourney(i: JourneyInput): { months: JourneyMonth[]; undated: JourneyItem[] } {
  const doctor = (id: string | null) => i.prescribers.find((p) => p.id === id)?.name ?? null;
  const items: JourneyItem[] = [];

  for (const d of owned(i.documents)) {
    const detail = [KIND_LABEL[d.kind], doctor(d.prescriberId), d.facility].filter(Boolean).join(' · ');
    items.push({
      id: `doc-${d.id}`, kind: 'record', date: d.clinicalDate, title: d.title,
      detail: d.clinicalDate ? detail : `${detail} · no date on the document; added ${formatDate(d.addedAt)}${d.source === 'email' ? ' from email' : ''}`,
      to: `/records/${d.id}`,
    });
  }
  for (const e of i.events) {
    const title = EVENT_TITLE[e.type];
    if (!title) continue;
    const name = (e.after ?? e.before)?.productName ?? 'A medicine';
    items.push({ id: `event-${e.id}`, kind: 'medicine', date: localDay(e.at), title: `${title}: ${name}`, detail: e.detail, to: `/passport/medicines/${e.medicineId}` });
  }
  // Results on a stored report are part of that report's entry; typed-in results are their own.
  const typed = new Map<string, LabResult[]>();
  for (const r of i.labs) {
    if (r.documentId !== null || r.status === 'read') continue;
    const key = r.takenOn ?? 'undated';
    typed.set(key, [...(typed.get(key) ?? []), r]);
  }
  for (const [date, rows] of typed) {
    items.push({
      id: `labs-${date}`, kind: 'result', date: date === 'undated' ? null : date, title: 'Results from a paper report',
      detail: rows.sort((a, b) => a.analyte.localeCompare(b.analyte)).map((r) => `${r.analyte} ${r.value} ${r.unit}`).join(', '),
      to: '/passport/results',
    });
  }
  for (const s of i.snapshots) {
    const why = s.reason === 'print' ? 'printed' : s.reason === 'share' ? 'shared' : 'saved';
    items.push({ id: `snap-${s.id}`, kind: 'passport', date: s.passport.preparedOn, title: `Passport ${s.revision} ${why}`, detail: `${s.passport.currentMedicines.length} medicines listed`, to: `/passport/snapshots/${s.id}` });
  }
  if (i.visit) {
    items.push({ id: `visit-${i.visit.id}`, kind: 'visit', date: localDay(i.visit.at), title: `Visit${doctor(i.visit.prescriberId) ? ` with ${doctor(i.visit.prescriberId)}` : ''}`, detail: 'Upcoming', to: '/passport/visit-brief' });
  }

  const dated = items.filter((x) => x.date !== null).sort((a, b) => b.date!.localeCompare(a.date!) || a.title.localeCompare(b.title));
  const months: JourneyMonth[] = [];
  for (const item of dated) {
    const key = item.date!.slice(0, 7);
    let month = months.find((m) => m.key === key);
    if (!month) {
      month = { key, label: `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`, items: [] };
      months.push(month);
    }
    month.items.push(item);
  }
  return { months, undated: items.filter((x) => x.date === null) };
}
