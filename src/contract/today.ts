// CareVault contract v2: "today" for each profile.
// FROZEN after Phase 0. Copied from docs/specs/00-overview.spec.md, section 8; change only
// through docs/contract-requests-<side>.md. The v1 contract is in ./legacy until the merge checkpoint.

import type { ID, ISODate, ISODateTime } from './types';

/**
 * "Today" for a profile: the device's date, for every profile. One clock: the sample profiles no
 * longer keep a calendar of their own; their dates are moved to the day they are loaded instead
 * (./sampleDates.ts). The profile is kept in the signature so callers need not change.
 */
export function todayFor(_profileId: ID | null, deviceToday: ISODate): ISODate {
  return deviceToday;
}

/**
 * The calendar day the user would say. A value with an offset ('+05:30') carries the day written in
 * it; an instant recorded on the device ends in 'Z' and is read in the device's time zone, so
 * 23:40 in New York or 00:30 in Kolkata is never the day before or after.
 */
export function localDay(iso: ISODate | ISODateTime): ISODate {
  if (!iso.endsWith('Z')) return iso.slice(0, 10);
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
