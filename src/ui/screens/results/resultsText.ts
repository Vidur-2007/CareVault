// Test results over time (lab results feature). Pure and deterministic: series are built only from
// results the user has checked or corrected, one series per test and unit, so values recorded in
// different units are never drawn on one line. Nothing is interpreted: the only comparison made is
// with the range printed on the report, and the copy says so.
import type { ISODate, LabResult } from '../../../contract/types';
import { daysBetween, formatDate } from '../../lib/format';

export const RESULTS_NOTE = 'Values are shown as checked by you, with the range printed on each report. CareVault does not interpret results; please discuss them with the doctor.';

export interface SeriesPoint {
  id: string;
  date: ISODate;
  value: number;
  documentId: string | null;
  source: LabResult['source'];
  referenceText: string | null;
  low: number | null;
  high: number | null;
  status: LabResult['status'];
}

export interface Series {
  /** analyteKey and unit, unique. */
  key: string;
  analyte: string;
  unit: string;
  /** Oldest first. */
  points: SeriesPoint[];
  latest: SeriesPoint;
  previous: SeriesPoint | null;
  /** Another series has the same test in a different unit. */
  otherUnits: string[];
}

const checked = (r: LabResult) => r.status !== 'read';

/** One series per test and unit, from checked results with a date; by test name. */
export function buildSeries(results: readonly LabResult[]): Series[] {
  const groups = new Map<string, LabResult[]>();
  for (const r of results) {
    if (!checked(r) || r.takenOn === null) continue;
    const key = `${r.analyteKey}|${r.unit}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const unitsByAnalyte = new Map<string, Set<string>>();
  for (const key of groups.keys()) {
    const [analyteKey, unit] = key.split('|');
    unitsByAnalyte.set(analyteKey, (unitsByAnalyte.get(analyteKey) ?? new Set()).add(unit));
  }
  return [...groups.entries()]
    .map(([key, rows]): Series => {
      const points = rows
        .map((r): SeriesPoint => ({
          id: r.id, date: r.takenOn!, value: r.value, documentId: r.documentId, source: r.source,
          referenceText: r.referenceText, low: r.referenceLow, high: r.referenceHigh, status: r.status,
        }))
        .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      const [analyteKey, unit] = key.split('|');
      const newestName = [...rows].sort((a, b) => (b.takenOn ?? '').localeCompare(a.takenOn ?? ''))[0].analyte;
      return {
        key, analyte: newestName, unit, points,
        latest: points[points.length - 1],
        previous: points.length > 1 ? points[points.length - 2] : null,
        otherUnits: [...(unitsByAnalyte.get(analyteKey) ?? [])].filter((u) => u !== unit),
      };
    })
    .sort((a, b) => a.analyte.localeCompare(b.analyte) || a.unit.localeCompare(b.unit));
}

/** Results read automatically that still wait for the user's check. */
export const waitingForCheck = (results: readonly LabResult[]) => results.filter((r) => r.status === 'read');

/** Only against the range printed on the report: 'above', 'below', 'within', or null when no number range was printed. */
export function againstPrintedRange(p: Pick<SeriesPoint, 'value' | 'low' | 'high'>): 'above' | 'below' | 'within' | null {
  if (p.low === null && p.high === null) return null;
  if (p.high !== null && p.value > p.high) return 'above';
  if (p.low !== null && p.value < p.low) return 'below';
  return 'within';
}

export function rangeLabel(p: Pick<SeriesPoint, 'value' | 'low' | 'high'>): string | null {
  const where = againstPrintedRange(p);
  if (where === 'above') return 'Above the range printed on the report';
  if (where === 'below') return 'Below the range printed on the report';
  if (where === 'within') return 'Within the range printed on the report';
  return null;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
export const formatValue = (n: number) => String(round(n));

/** "Up 4 mg/dL since 20 Apr 2026", "Down 0.3 % since 5 Jun 2026", "Same as on 20 Apr 2026". */
export function changeText(s: Pick<Series, 'latest' | 'previous' | 'unit'>): string | null {
  if (!s.previous) return null;
  const diff = round(s.latest.value - s.previous.value);
  const unit = s.unit === '%' ? ' %' : ` ${s.unit}`;
  if (diff === 0) return `Same as on ${formatDate(s.previous.date)}`;
  return `${diff > 0 ? 'Up' : 'Down'} ${formatValue(Math.abs(diff))}${unit} since ${formatDate(s.previous.date)}`;
}

/** "Last measured 12 Nov 2026, 2 days ago" / "… 7 months ago". */
export function lastMeasured(date: ISODate, today: ISODate): string {
  const days = daysBetween(date, today);
  let ago: string;
  if (days <= 0) ago = 'today';
  else if (days === 1) ago = 'yesterday';
  else if (days < 45) ago = `${days} days ago`;
  else if (days < 548) ago = `${Math.round(days / 30.44)} months ago`;
  else ago = `${Math.round(days / 365.25)} years ago`;
  return `Last measured ${formatDate(date)}, ${ago}`;
}

/** Series whose latest result is within the last `days` days (for the visit brief). */
export const recentSeries = (series: readonly Series[], today: ISODate, days = 365) =>
  series.filter((s) => daysBetween(s.latest.date, today) <= days);
