// Pure helpers of the week grid (WeekGrid.tsx). Unit-tested.
import { WEEKDAYS } from '../../contract/schedule';
import type { ISODate, Weekday } from '../../contract/types';

/** Runs of consecutive days, as [first, last] column indexes. */
export function dayRuns(days: readonly Weekday[]): [number, number][] {
  const idx = WEEKDAYS.map((d, i) => (days.includes(d) ? i : -1)).filter((i) => i >= 0);
  const runs: [number, number][] = [];
  for (const i of idx) {
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  }
  return runs;
}

/** '1 tablet', '½ tablet', '5 ml': the amount at the start of an instruction, if any. */
export function amountOf(instruction: string): string | null {
  const m = instruction.trim().match(/^([\d½¼¾]+(?:\.\d+)?\s*(?:tablets?|tabs?|capsules?|caps?|ml|drops?|puffs?|doses?|units?|sachets?))\b/i);
  return m ? m[1].replace(/\s+/g, ' ') : null;
}

const parse = (d: ISODate) => {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The date n days after (or before, when negative) a date. */
export function addDays(date: ISODate, n: number): ISODate {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}

/** The Monday of the week a date falls in. */
export function weekStartOf(date: ISODate): ISODate {
  return addDays(date, -((parse(date).getUTCDay() + 6) % 7));
}

/** The seven dates of the week starting on a Monday. */
export const weekDates = (monday: ISODate): ISODate[] => WEEKDAYS.map((_, i) => addDays(monday, i));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '14 – 20 Dec 2026', '28 Dec 2026 – 3 Jan 2027'. */
export function weekRangeLabel(monday: ISODate): string {
  const a = parse(monday);
  const b = parse(addDays(monday, 6));
  const day = (d: Date) => d.getUTCDate();
  const mon = (d: Date) => MONTHS[d.getUTCMonth()];
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return `${day(a)} ${mon(a)} ${a.getUTCFullYear()} – ${day(b)} ${mon(b)} ${b.getUTCFullYear()}`;
  if (a.getUTCMonth() !== b.getUTCMonth()) return `${day(a)} ${mon(a)} – ${day(b)} ${mon(b)} ${b.getUTCFullYear()}`;
  return `${day(a)} – ${day(b)} ${mon(b)} ${b.getUTCFullYear()}`;
}

/** The day of the month, '14'. */
export const dayOfMonth = (date: ISODate) => String(parse(date).getUTCDate());
