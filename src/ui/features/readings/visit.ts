// "For the visit": the last 30 days of home readings on one page, and the same as plain text to
// paste into WhatsApp. The range as recorded and the average for each kind; never a target, never
// "high" or "low".
import { formatDate, formatShortDate, formatTime } from '../../lib/format';
import type { KindSeries, Reading, Stats } from './readings';
import { addDays, byTime, dayOf, inLastDays, readingParts, seriesByKind, stats, statsText } from './readings';

export const VISIT_DAYS = 30;

export interface SummaryRow { title: string; label: string | null; unit: string; decimals: number; stats: Stats }

export interface VisitSummary {
  from: string;
  to: string;
  readings: Reading[];
  kinds: KindSeries[];
  rows: SummaryRow[];
}

export function visitSummary(all: readonly Reading[], today: string, days: number = VISIT_DAYS): VisitSummary {
  const readings = inLastDays(all, days, today).sort(byTime);
  const kinds = seriesByKind(readings);
  const rows = kinds.flatMap((k) => k.series.map((s) => ({
    title: k.title,
    label: k.series.length > 1 || k.kind === 'sugar' || k.kind === 'temperature' ? s.label : null,
    unit: k.kind === 'temperature' ? `°${s.key.slice(-1)}` : k.unit,
    decimals: k.decimals,
    stats: stats(s.points.map((p) => p.v), k.decimals)!,
  })));
  return { from: addDays(today, -(days - 1)), to: today, readings, kinds, rows };
}

const count = (n: number) => `${n} ${n === 1 ? 'reading' : 'readings'}`;

/** 'Blood pressure, upper (systolic)' */
export const rowName = (r: Pick<SummaryRow, 'title' | 'label'>) => (r.label ? `${r.title}, ${r.label.charAt(0).toLowerCase()}${r.label.slice(1)}` : r.title);

export const VISIT_CLOSING = 'Taken at home and typed into CareVault by the family. Not checked by a doctor. CareVault does not judge the numbers; the doctor can say what they mean.';

/** Plain text, for WhatsApp or a message. */
export function visitText(name: string, s: VisitSummary): string {
  const lines = [`Home readings: ${name}`, `Last ${VISIT_DAYS} days, ${formatDate(s.from)} to ${formatDate(s.to)}`, ''];
  if (s.readings.length === 0) {
    lines.push('No reading recorded in these days.');
  } else {
    for (const r of s.rows) lines.push(`${rowName(r)}: ${count(r.stats.count)}, ${statsText(r.stats, r.decimals)} ${r.unit}`);
    lines.push('', 'Each reading:');
    let day = '';
    for (const r of [...s.readings].reverse()) {
      if (dayOf(r) !== day) {
        day = dayOf(r);
        lines.push(`${formatShortDate(day)}:`);
      }
      lines.push(`- ${formatTime(r.at)}: ${readingParts(r).join('; ')}${r.note ? ` (${r.note})` : ''}`);
    }
  }
  lines.push('', VISIT_CLOSING);
  return lines.join('\n');
}
