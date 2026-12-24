// "Today" for display: the device's date, for every profile (src/contract/today.ts). The sample
// profiles' dates are moved to the day they are loaded, so they use the same clock.
import { SAMPLE_PROFILE_IDS } from '../../contract/fixtures/sampleCase';
import { todayFor } from '../../contract/today';
import type { ID, ISODate } from '../../contract/types';

/** The device's local calendar date, as YYYY-MM-DD. */
export function deviceToday(): ISODate {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "Today" for a profile (null: no profile open, so the device's date). */
export function todayForProfile(profileId: ID | null): ISODate {
  return todayFor(profileId, deviceToday());
}

/** One of the two invented people. */
export const isSampleProfile = (profileId: ID) => (SAMPLE_PROFILE_IDS as readonly string[]).includes(profileId);
