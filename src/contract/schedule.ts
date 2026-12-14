// When a medicine is taken: the week grid's rows and columns, and a proposal read from the
// instruction. Shared by core, the mock and the UI. A proposal is never confirmed: the user says
// whether it is right before the medicine is placed on the grid.
import type { ISODate, MealSlot, MedicineSchedule, Weekday } from './types';

export const MEAL_SLOTS: readonly MealSlot[] = [
  'before_breakfast', 'after_breakfast', 'before_lunch', 'after_lunch', 'before_dinner', 'after_dinner', 'bedtime',
];

export const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** Alternate days, shown on a fixed week: Monday, Wednesday, Friday, Sunday. */
export const ALTERNATE_DAYS: readonly Weekday[] = ['mon', 'wed', 'fri', 'sun'];

const inOrder = <T extends string>(all: readonly T[], some: Iterable<T>): T[] => {
  const set = new Set(some);
  return all.filter((x) => set.has(x));
};

/** Known values only, in grid order, without repeats. Taken as needed means no fixed slot. */
export function cleanSchedule(s: MedicineSchedule): MedicineSchedule {
  const asNeeded = Boolean(s.asNeeded);
  return {
    slots: asNeeded ? [] : inOrder(MEAL_SLOTS, s.slots ?? []),
    days: inOrder(WEEKDAYS, s.days ?? []),
    asNeeded,
    confirmed: Boolean(s.confirmed),
  };
}

/** The schedule places the medicine on the week grid: confirmed, at a fixed time, on known days. */
export const onGrid = (s: MedicineSchedule | null | undefined): s is MedicineSchedule =>
  !!s && s.confirmed && !s.asNeeded && s.slots.length > 0 && s.days.length > 0;

/** Confirmed as taken only when needed. */
export const asNeededOnly = (s: MedicineSchedule | null | undefined): boolean => !!s && s.confirmed && s.asNeeded;

/** Same slots, days and as-needed answer, whether or not each was confirmed. */
export function sameTiming(a: MedicineSchedule | null | undefined, b: MedicineSchedule | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const x = cleanSchedule(a);
  const y = cleanSchedule(b);
  return x.asNeeded === y.asNeeded && x.slots.join() === y.slots.join() && x.days.join() === y.days.join();
}

/** The weekday of a date, by the calendar, whatever the device's time zone. */
export function weekdayOf(date: ISODate): Weekday {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 is Sunday
  return WEEKDAYS[(day + 6) % 7];
}

const DAY_WORDS: [RegExp, Weekday][] = [
  [/\bmon(day)?s?\b/, 'mon'], [/\btue(s|sday)?s?\b/, 'tue'], [/\bwed(nesday)?s?\b/, 'wed'], [/\bthu(r|rs|rsday)?s?\b/, 'thu'],
  [/\bfri(day)?s?\b/, 'fri'], [/\bsat(urday)?s?\b/, 'sat'], [/\bsun(day)?s?\b/, 'sun'],
];

const AS_NEEDED = /\b(sos|s\.o\.s|prn|as needed|as required|when required|if required|when needed|if needed|as and when|only if|if (?:there is )?(?:pain|fever))\b/;
const BEFORE = /\b(before (?:food|meals?)|empty stomach|a\.?c\.?(?=\s|$)|ac\b)/;
const AFTER = /\b(after (?:food|meals?)|with (?:food|meals?)|p\.?c\.?(?=\s|$)|pc\b)/;

/**
 * A proposal read from the instruction ('1-0-1 after food', 'at bedtime', 'SOS', 'alternate days').
 * Null when it says nothing about the time. Where the paper does not say before or after food,
 * after food is proposed; the user checks it.
 */
export function proposeSchedule(instruction: string, dosesPerDay: number | null = null): MedicineSchedule | null {
  const text = ` ${instruction.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ')} `;
  const result = (slots: MealSlot[], days: Weekday[], asNeeded: boolean): MedicineSchedule | null => {
    const s = cleanSchedule({ slots, days, asNeeded, confirmed: false });
    const knowsDays = s.days.length > 0 && s.days.length < 7;
    return s.asNeeded || s.slots.length > 0 || knowsDays ? s : null;
  };

  // Days of the week.
  let days: Weekday[] = [...WEEKDAYS];
  if (/\b(alternate days?|every other day|every second day|every 2(?:nd)? days?)\b/.test(text)) days = [...ALTERNATE_DAYS];
  else {
    const named = DAY_WORDS.filter(([re]) => re.test(text)).map(([, d]) => d);
    if (named.length > 0) days = named;
    else if (/\b(weekly|once a week|once in a week|every week)\b/.test(text)) days = [];
  }

  if (AS_NEEDED.test(text)) return result([], days.length ? days : [...WEEKDAYS], true);

  const before = BEFORE.test(text);
  const after = AFTER.test(text);
  const meal = (m: 'breakfast' | 'lunch' | 'dinner'): MealSlot => `${before && !after ? 'before' : 'after'}_${m}`;

  const slots: MealSlot[] = [];
  // Explicit meals.
  for (const m of ['breakfast', 'lunch', 'dinner'] as const) {
    const re = new RegExp(`\\b(before|after|with) ${m}\\b`, 'g');
    for (const hit of text.matchAll(re)) slots.push(`${hit[1] === 'before' ? 'before' : 'after'}_${m}`);
    if (!slots.some((s) => s.endsWith(m)) && new RegExp(`\\b${m}\\b`).test(text)) slots.push(meal(m));
  }
  if (/\b(bed ?time|at bed|before (?:sleep|bed)|at sleep|h\.?s\.?(?=\s|$))/.test(text)) slots.push('bedtime');
  if (/\bempty stomach\b/.test(text) && !slots.some((s) => s.endsWith('breakfast'))) slots.push('before_breakfast');

  // '1-0-1' (morning, afternoon, night), with an optional fourth place for bedtime.
  const pattern = text.match(/(?:^|[^\d.])([0-9½¼¾]+(?:\.\d+)?)\s?-\s?([0-9½¼¾]+(?:\.\d+)?)\s?-\s?([0-9½¼¾]+(?:\.\d+)?)(?:\s?-\s?([0-9½¼¾]+(?:\.\d+)?))?(?![\d.])/);
  if (pattern && slots.length === 0) {
    const taken = (v: string | undefined) => v !== undefined && v !== '0' && Number(v.replace(/[½¼¾]/g, '1')) !== 0;
    if (taken(pattern[1])) slots.push(meal('breakfast'));
    if (taken(pattern[2])) slots.push(meal('lunch'));
    if (taken(pattern[3])) slots.push(meal('dinner'));
    if (taken(pattern[4])) slots.push('bedtime');
  }

  // Parts of the day.
  if (slots.length === 0) {
    if (/\bmorning\b/.test(text)) slots.push(meal('breakfast'));
    if (/\b(afternoon|noon|midday)\b/.test(text)) slots.push(meal('lunch'));
    if (/\b(night|evening)\b/.test(text)) slots.push(meal('dinner'));
  }

  // How many times a day.
  if (slots.length === 0) {
    const times =
      /\b(four times|4 times|qid|q\.i\.d)\b/.test(text) ? 4
        : /\b(three times|thrice|3 times|tds|tid|t\.d\.s|t\.i\.d)\b/.test(text) ? 3
          : /\b(twice|two times|2 times|bd|bid|b\.d|b\.i\.d)\b/.test(text) ? 2
            : dosesPerDay ?? 0;
    if (times === 2) slots.push(meal('breakfast'), meal('dinner'));
    else if (times === 3) slots.push(meal('breakfast'), meal('lunch'), meal('dinner'));
    else if (times === 4) slots.push(meal('breakfast'), meal('lunch'), meal('dinner'), 'bedtime');
  }
  return result(slots, days, false);
}

export const SLOT_LABEL: Record<MealSlot, string> = {
  before_breakfast: 'Before breakfast', after_breakfast: 'After breakfast',
  before_lunch: 'Before lunch', after_lunch: 'After lunch',
  before_dinner: 'Before dinner', after_dinner: 'After dinner',
  bedtime: 'Bedtime',
};

export const DAY_LABEL: Record<Weekday, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

/** 'After breakfast and bedtime, every day'; 'Only when needed'; '' when nothing is known. */
export function describeSchedule(s: MedicineSchedule | null | undefined): string {
  if (!s) return '';
  if (s.asNeeded) return 'Only when needed';
  const c = cleanSchedule(s);
  const when = c.slots.map((x, i) => (i === 0 ? SLOT_LABEL[x] : SLOT_LABEL[x].toLowerCase()));
  const whenText = when.length <= 1 ? when.join('') : `${when.slice(0, -1).join(', ')} and ${when[when.length - 1]}`;
  const days = c.days.length === 7 ? 'every day' : c.days.length === 0 ? 'days not known' : c.days.map((d) => DAY_LABEL[d]).join(', ');
  return whenText ? `${whenText}, ${days}` : days.charAt(0).toUpperCase() + days.slice(1);
}
