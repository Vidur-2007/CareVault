import { MEAL_SLOTS, proposeSchedule, weekdayOf } from '../../contract/schedule';
import type { ISODate, MealSlot, RoutineMedicine } from '../../contract/types';

export interface TodaySlot { slot: MealSlot; medicines: RoutineMedicine[] }

/** Project the active routine onto a date without recording inferred times as user decisions. */
export function medicinesOn(current: readonly RoutineMedicine[], date: ISODate) {
  const day = weekdayOf(date);
  const scheduled: RoutineMedicine[] = [];
  const asNeeded: RoutineMedicine[] = [];
  const unset: RoutineMedicine[] = [];
  for (const m of current) {
    const schedule = m.schedule ?? proposeSchedule(m.instruction, m.dosesPerDay);
    const entry = schedule === m.schedule ? m : { ...m, schedule };
    if (schedule?.asNeeded) asNeeded.push(entry);
    else if (schedule?.slots.length && schedule.days.length) scheduled.push(entry);
    else unset.push(entry);
  }

  const slots: TodaySlot[] = MEAL_SLOTS
    .map((slot) => ({ slot, medicines: scheduled.filter((m) => m.schedule!.slots.includes(slot) && m.schedule!.days.includes(day)) }))
    .filter((s) => s.medicines.length > 0);
  return { slots, asNeeded, unset, hasSchedule: scheduled.length > 0 };
}

/** A time at a set slot that was suggested from the instruction and not yet confirmed by the family. */
export const isSuggestedTime = (m: RoutineMedicine) => Boolean(m.schedule && !m.schedule.confirmed && !m.schedule.asNeeded);

