// Discharge mode: the medicines before admission, in hospital and at discharge, side by side, with
// what was started, stopped and changed. Pure. It describes the lists; it never changes the
// medicine list (Review changes does that, one decision at a time).
//
// "Before admission" is the medicine list as it was recorded just before the discharge summary was
// added, rebuilt from the list's own history. "In hospital" is optional: another record the family
// chooses. "At discharge" is the summary's own medicines.
import type { ISODateTime, RoutineEvent, RoutineMedicine } from '../../../contract/types';
import { lineDifferences, lineKey, type ComparableLine } from './compare';

export type MedicineLine = ComparableLine & { verified?: boolean };

export type DischargeChange = 'started' | 'stopped' | 'changed' | 'same' | 'hospital_only';

export interface DischargeRow {
  change: DischargeChange;
  before: MedicineLine | null;
  hospital: MedicineLine | null;
  after: MedicineLine | null;
  /** For 'changed': ['Strength: 40 mg → 80 mg']. */
  differences: string[];
}

const mayBeTaken = (m: Pick<RoutineMedicine, 'status'>) => m.status === 'taking' || m.status === 'uncertain';
const order = (e: RoutineEvent) => [e.seq ?? Number.MAX_SAFE_INTEGER, Date.parse(e.at)] as const;

/**
 * The medicines that may have been taken at `cutoff`, as the list recorded them then. Each entry is
 * the state after its last event at or before the cutoff. An entry with no history at all counts
 * as it is now, if it was created by then.
 */
export function listAsOf(routine: readonly RoutineMedicine[], events: readonly RoutineEvent[], cutoff: ISODateTime): RoutineMedicine[] {
  const limit = Date.parse(cutoff);
  const state = new Map<string, RoutineMedicine | null>();
  const sorted = [...events].sort((a, b) => {
    const [sa, ta] = order(a);
    const [sb, tb] = order(b);
    return ta - tb || sa - sb;
  });
  for (const e of sorted) if (Date.parse(e.at) <= limit) state.set(e.medicineId, e.after);
  const withHistory = new Set(events.map((e) => e.medicineId));
  for (const m of routine) if (!withHistory.has(m.id) && Date.parse(m.createdAt) <= limit) state.set(m.id, m);
  return [...state.values()]
    .filter((m): m is RoutineMedicine => m !== null && mayBeTaken(m))
    .sort((a, b) => a.productName.localeCompare(b.productName) || a.id.localeCompare(b.id));
}

const ORDER: DischargeChange[] = ['started', 'stopped', 'changed', 'same', 'hospital_only'];

/** One row per medicine, matched by active ingredients across the three lists. */
export function dischargeRows(before: readonly MedicineLine[], hospital: readonly MedicineLine[], after: readonly MedicineLine[]): DischargeRow[] {
  const keys: string[] = [];
  // Two products with the same ingredients in one list (two paracetamol brands) both stay: the
  // second is matched with the second of the other list, if there is one.
  const index = (list: readonly MedicineLine[]) => {
    const map = new Map<string, MedicineLine>();
    for (const l of list) {
      let n = 1;
      while (map.has(`${lineKey(l)}#${n}`)) n += 1;
      const key = `${lineKey(l)}#${n}`;
      map.set(key, l);
      if (!keys.includes(key)) keys.push(key);
    }
    return map;
  };
  const b = index(before);
  const h = index(hospital);
  const a = index(after);
  const rows = keys.map((key): DischargeRow => {
    const was = b.get(key) ?? null;
    const now = a.get(key) ?? null;
    const given = h.get(key) ?? null;
    if (was && now) {
      const differences = lineDifferences(was, now);
      return { change: differences.length ? 'changed' : 'same', before: was, hospital: given, after: now, differences };
    }
    if (now) return { change: 'started', before: null, hospital: given, after: now, differences: [] };
    if (was) return { change: 'stopped', before: was, hospital: given, after: null, differences: [] };
    return { change: 'hospital_only', before: null, hospital: given, after: null, differences: [] };
  });
  return ORDER.flatMap((c) => rows.filter((r) => r.change === c));
}

/** '2 started, 1 stopped, 1 changed, 3 the same.' */
export function dischargeSummary(rows: readonly DischargeRow[]): string {
  const n = (c: DischargeChange) => rows.filter((r) => r.change === c).length;
  const parts = [
    n('started') && `${n('started')} started`,
    n('stopped') && `${n('stopped')} stopped`,
    n('changed') && `${n('changed')} changed`,
    n('same') && `${n('same')} the same`,
    n('hospital_only') && `${n('hospital_only')} given in hospital only`,
  ].filter(Boolean);
  return parts.length ? `${parts.join(', ')}.` : 'None of the lists has any medicine.';
}
