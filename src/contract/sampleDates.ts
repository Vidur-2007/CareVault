// CareVault contract v2: the sample family's dates, relative to the day the sample is loaded.
// The fixtures are written on their own calendar (SAMPLE_TODAY, 14 Nov 2026). When the sample is
// loaded, every date in it moves by the days from that calendar to the load day, so the demo is
// as fresh on the day it is loaded as it was written, and every screen uses the device's clock.
// Dates printed on the sample's papers (a document's date, the day a test was taken) stay as
// printed: the sample PDFs cannot change, and a record must match its original. Ids never move.
// See docs/contract-requests-ui.md, v2-9.

import { SAMPLE_TODAY } from './fixtures/sampleCase';
import type { ISODate } from './types';

/** Fields that hold a date printed on a sample paper. */
const PRINTED = new Set(['clinicalDate', 'takenOn']);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A local time with its offset: the calendar day moves, the time and offset are kept as written. */
const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?[+-]\d{2}:\d{2})$/;
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z$/;

const DAY_MS = 86_400_000;

/** Adds days to a calendar date (UTC arithmetic, so no time zone moves the day). */
function addDays(day: ISODate, days: number): ISODate {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`, both calendar dates. */
export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * The days the sample moves when it is loaded on `loadDay`. Never negative: on a device whose
 * clock is before the sample's own calendar the sample keeps its written dates, so nothing in it
 * is dated in the future.
 */
export function sampleShiftDays(loadDay: ISODate): number {
  return DAY.test(loadDay) ? Math.max(0, daysBetween(SAMPLE_TODAY, loadDay)) : 0;
}

/** One value moved by `days` when it is a date or a time; any other string is kept. */
export function shiftDateValue(value: string, days: number): string {
  if (days === 0) return value;
  if (DAY.test(value)) return addDays(value, days);
  const local = LOCAL_TIME.exec(value);
  if (local) return `${addDays(local[1], days)}${local[2]}`;
  if (UTC_TIME.test(value)) return new Date(Date.parse(value) + days * DAY_MS).toISOString();
  return value;
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

function walk(value: unknown, days: number, original: unknown, compare: boolean, key: string | null): unknown {
  if (typeof value === 'string') {
    if (key !== null && PRINTED.has(key)) return value;
    // A value the family changed since the sample was loaded is theirs: it stays.
    if (compare && original !== value) return value;
    return shiftDateValue(value, days);
  }
  if (Array.isArray(value)) {
    const was = Array.isArray(original) ? original : [];
    return value.map((v, i) => walk(v, days, was[i], compare, key));
  }
  if (isPlain(value)) {
    const was = isPlain(original) ? original : {};
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, days, was[k], compare, k)]));
  }
  return value;
}

/**
 * A copy of sample rows with every date moved by `days`, apart from the dates printed on paper.
 * With `original` (the fixture rows as written), only values still equal to the fixture move, so
 * what the family changed on a sample profile is kept exactly.
 */
export function shiftSampleDates<T>(rows: T, days: number, original?: T): T {
  if (days === 0) return rows;
  return walk(rows, days, original, original !== undefined, null) as T;
}
