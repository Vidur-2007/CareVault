// CareVault contract v2: "today" for each profile.
// FROZEN after Phase 0. Copied from docs/specs/00-overview.spec.md, section 8; change only
// through docs/contract-requests-<side>.md. The v1 contract is in ./legacy until the merge checkpoint.

import { SAMPLE_PROFILE_IDS, SAMPLE_TODAY } from './fixtures/sampleCase';
import type { ID, ISODate, ISODateTime } from './types';

/** "Today" for a profile. The sample profiles keep their own calendar so the demo never ages. */
export function todayFor(profileId: ID | null, deviceToday: ISODate): ISODate {
  return profileId !== null && (SAMPLE_PROFILE_IDS as readonly string[]).includes(profileId)
    ? SAMPLE_TODAY
    : deviceToday;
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
