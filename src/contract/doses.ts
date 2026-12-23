// Doses and supply: the checks every implementation applies, and the estimates the screens show.
// Shared by core and the mock. Pure, deterministic, nothing leaves the device.
//
// A dose log records what the family says happened. It never changes the medicine list. The
// estimates assume the medicine is taken as scheduled and say so; they are a reminder to count
// and refill, not a measurement.
import { MEAL_SLOTS } from './schedule';
import type { DoseSlot, DoseStatus, ISODate, MedicineSupply, RoutineMedicine } from './types';
import { ServiceError } from './types';

export const DOSE_STATUSES: readonly DoseStatus[] = ['taken', 'late', 'skipped'];
export const DOSE_SLOTS: readonly DoseSlot[] = [...MEAL_SLOTS, 'as_needed'];
export const DOSE_STATUS_LABEL: Record<DoseStatus, string> = { taken: 'Taken', late: 'Taken late', skipped: 'Skipped' };

/** Refill and expiry are said this many days ahead. */
export const REFILL_DAYS = 7;
export const EXPIRY_DAYS = 30;
export const MAX_UNITS = 10000;

const isDay = (value: unknown): value is ISODate =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export function addDays(day: ISODate, days: number): ISODate {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const daysBetween = (from: ISODate, to: ISODate) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** A dose to log: a real day, not after today, a known time and status. Throws a ServiceError otherwise. */
export function checkDose(input: { day: unknown; slot: unknown; status: unknown }, today: ISODate): { day: ISODate; slot: DoseSlot; status: DoseStatus } {
  if (!isDay(input.day)) throw new ServiceError('unknown', 'Please choose the day of the dose.');
  if (input.day > today) throw new ServiceError('unknown', 'A dose cannot be logged for a day that has not come yet.');
  if (!DOSE_SLOTS.includes(input.slot as DoseSlot)) throw new ServiceError('unknown', 'Please choose when the dose was due.');
  if (!DOSE_STATUSES.includes(input.status as DoseStatus)) throw new ServiceError('unknown', 'Please say whether it was taken, taken late or skipped.');
  return { day: input.day, slot: input.slot as DoseSlot, status: input.status as DoseStatus };
}

export interface SupplyInput {
  unitsLeft: number | null;
  countedOn: ISODate | null;
  expiresOn: ISODate | null;
}

/** What is left and the expiry date, checked. A count needs the day it was counted. */
export function checkSupply(input: SupplyInput, today: ISODate): SupplyInput {
  const units = input.unitsLeft;
  if (units !== null && (!Number.isInteger(units) || units < 0 || units > MAX_UNITS)) {
    throw new ServiceError('unknown', `Please enter how many are left as a whole number from 0 to ${MAX_UNITS}.`);
  }
  const countedOn = units === null ? null : input.countedOn ?? today;
  if (countedOn !== null && (!isDay(countedOn) || countedOn > today)) throw new ServiceError('unknown', 'Please choose the day they were counted, today or earlier.');
  if (input.expiresOn !== null && !isDay(input.expiresOn)) throw new ServiceError('unknown', 'Please enter the expiry date printed on the pack.');
  return { unitsLeft: units, countedOn, expiresOn: input.expiresOn };
}

/** '2 tablets, after breakfast' → 2; '½ tablet' → 0.5. Null when the instruction does not say. */
export function unitsPerDose(instruction: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?|½|1\/2)\s*(?:tablets?|tabs?|capsules?|caps?)\b/i.exec(instruction);
  if (!m) return null;
  return m[1] === '½' || m[1] === '1/2' ? 0.5 : Number(m[1]);
}

/** Doses a day by the schedule (an every-other-day medicine counts half), or by "how often". */
export function dosesPerDayOf(m: Pick<RoutineMedicine, 'schedule' | 'dosesPerDay'>): number | null {
  const s = m.schedule;
  if (s?.asNeeded) return null;
  if (s && s.slots.length > 0 && s.days.length > 0) return (s.slots.length * s.days.length) / 7;
  return m.dosesPerDay && m.dosesPerDay > 0 ? m.dosesPerDay : null;
}

export interface SupplyEstimate {
  /** About how many are left today, if taken as scheduled since the count. Null: cannot be told. */
  leftToday: number | null;
  /** The day the last one would be taken. Null: cannot be told. */
  runsOutOn: ISODate | null;
  refillSoon: boolean;
  expired: boolean;
  expiresSoon: boolean;
  /** Why the estimate is what it is, in plain words. */
  basis: string;
}

export function estimateSupply(
  medicine: Pick<RoutineMedicine, 'schedule' | 'dosesPerDay' | 'instruction'>,
  supply: Pick<MedicineSupply, 'unitsLeft' | 'countedOn' | 'expiresOn'> | null,
  today: ISODate,
): SupplyEstimate {
  const expiresOn = supply?.expiresOn ?? null;
  const expired = expiresOn !== null && expiresOn < today;
  const expiresSoon = expiresOn !== null && !expired && daysBetween(today, expiresOn) <= EXPIRY_DAYS;
  const none = (basis: string): SupplyEstimate => ({ leftToday: null, runsOutOn: null, refillSoon: false, expired, expiresSoon, basis });
  if (!supply || supply.unitsLeft === null || supply.countedOn === null) return none('How many are left has not been counted.');
  const doses = dosesPerDayOf(medicine);
  if (doses === null) return none('It is not taken at set times, so when it runs out cannot be told.');
  const each = unitsPerDose(medicine.instruction);
  const perDay = doses * (each ?? 1);
  const since = Math.max(0, daysBetween(supply.countedOn, today));
  const leftToday = Math.max(0, Math.floor(supply.unitsLeft - perDay * since));
  const runsOutOn = addDays(supply.countedOn, Math.max(0, Math.floor(supply.unitsLeft / perDay) - 1));
  const per = Number.isInteger(perDay) ? String(perDay) : perDay.toFixed(1);
  return {
    leftToday,
    runsOutOn,
    refillSoon: daysBetween(today, runsOutOn) <= REFILL_DAYS,
    expired,
    expiresSoon,
    basis: `If ${per} a day are taken as scheduled${each === null ? ' (one each time: the instruction does not say how many)' : ''}, from ${supply.unitsLeft} counted on ${supply.countedOn}.`,
  };
}

/** Logs of one medicine over the days given: how many were taken (on time or late) and skipped. */
export function doseCounts(logs: readonly { status: DoseStatus }[]) {
  return {
    taken: logs.filter((l) => l.status === 'taken').length,
    late: logs.filter((l) => l.status === 'late').length,
    skipped: logs.filter((l) => l.status === 'skipped').length,
  };
}
