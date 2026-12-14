// The draft behind ScheduleEditor: what is on screen, and the schedule it saves. Pure.
import { WEEKDAYS } from '../../contract/schedule';
import type { MealSlot, MedicineSchedule, Weekday } from '../../contract/types';

export type ScheduleMode = 'times' | 'as_needed' | 'unknown';

export interface ScheduleDraft {
  mode: ScheduleMode;
  slots: MealSlot[];
  days: Weekday[];
}

export const EMPTY_DRAFT: ScheduleDraft = { mode: 'unknown', slots: [], days: [...WEEKDAYS] };

/** A stored or proposed schedule as a draft to edit. */
export function draftFrom(s: MedicineSchedule | null | undefined): ScheduleDraft {
  if (!s) return EMPTY_DRAFT;
  if (s.asNeeded) return { mode: 'as_needed', slots: [], days: [...WEEKDAYS] };
  return { mode: s.slots.length ? 'times' : 'unknown', slots: [...s.slots], days: s.days.length ? [...s.days] : [] };
}

/** The schedule to save: confirmed, since the user set it. Null when not known. */
export function scheduleFrom(d: ScheduleDraft): MedicineSchedule | null {
  if (d.mode === 'unknown') return null;
  if (d.mode === 'as_needed') return { slots: [], days: [...WEEKDAYS], asNeeded: true, confirmed: true };
  return { slots: d.slots, days: d.days, asNeeded: false, confirmed: true };
}

/** What is missing before the draft can be saved, or null. */
export function draftError(d: ScheduleDraft): string | null {
  if (d.mode !== 'times') return null;
  if (d.slots.length === 0) return 'Choose at least one time, or "Only when needed".';
  if (d.days.length === 0) return 'Choose at least one day.';
  return null;
}
