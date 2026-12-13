import { describe, expect, it } from 'vitest';
import { ALTERNATE_DAYS, WEEKDAYS, cleanSchedule, onGrid, proposeSchedule, sameTiming, weekdayOf } from './schedule';

const slots = (instruction: string, perDay: number | null = null) => proposeSchedule(instruction, perDay)?.slots ?? null;

describe('proposeSchedule', () => {
  it('reads the parts of the day, after food unless the paper says before', () => {
    expect(slots('1 tablet, morning')).toEqual(['after_breakfast']);
    expect(slots('1 tablet, night')).toEqual(['after_dinner']);
    expect(slots('1 tablet, afternoon')).toEqual(['after_lunch']);
    expect(slots('1 tablet, morning, before food')).toEqual(['before_breakfast']);
  });

  it('reads explicit meals and bedtime', () => {
    expect(slots('1 tablet, before breakfast')).toEqual(['before_breakfast']);
    expect(slots('after lunch and after dinner')).toEqual(['after_lunch', 'after_dinner']);
    expect(slots('1 capsule at bedtime')).toEqual(['bedtime']);
    expect(slots('HS')).toEqual(['bedtime']);
    expect(slots('on an empty stomach')).toEqual(['before_breakfast']);
  });

  it('reads 1-0-1 patterns, with a fourth place for bedtime', () => {
    expect(slots('1-0-1 after food')).toEqual(['after_breakfast', 'after_dinner']);
    expect(slots('1 - 1 - 1 before food')).toEqual(['before_breakfast', 'before_lunch', 'before_dinner']);
    expect(slots('0-0-0-1')).toEqual(['bedtime']);
    expect(slots('½-0-½')).toEqual(['after_breakfast', 'after_dinner']);
  });

  it('reads how many times a day, and the number per day when nothing else is written', () => {
    expect(slots('1 tablet, twice a day')).toEqual(['after_breakfast', 'after_dinner']);
    expect(slots('TDS')).toEqual(['after_breakfast', 'after_lunch', 'after_dinner']);
    expect(slots('1 tablet', 2)).toEqual(['after_breakfast', 'after_dinner']);
    expect(proposeSchedule('1 tablet', 1)).toBeNull();
    expect(proposeSchedule('')).toBeNull();
  });

  it('reads as-needed medicines without a slot', () => {
    for (const text of ['SOS', 'if fever', 'when required', '1 tablet as needed for pain']) {
      expect(proposeSchedule(text)).toEqual({ slots: [], days: [...WEEKDAYS], asNeeded: true, confirmed: false });
    }
  });

  it('reads alternate-day and weekly medicines', () => {
    expect(proposeSchedule('1 tablet, morning, alternate days')?.days).toEqual([...ALTERNATE_DAYS]);
    expect(proposeSchedule('1 capsule weekly on Sunday after breakfast')).toEqual({ slots: ['after_breakfast'], days: ['sun'], asNeeded: false, confirmed: false });
    // Weekly without a day: the day is not known, so the user picks it.
    expect(proposeSchedule('weekly')).toBeNull();
    expect(proposeSchedule('1 tablet weekly, morning')?.days).toEqual([]);
  });

  it('never proposes a confirmed schedule', () => {
    expect(proposeSchedule('1-0-1')?.confirmed).toBe(false);
  });
});

describe('schedule helpers', () => {
  it('cleans the order and drops slots from an as-needed schedule', () => {
    expect(cleanSchedule({ slots: ['bedtime', 'after_breakfast', 'bedtime'], days: ['sun', 'mon'], asNeeded: false, confirmed: true }))
      .toEqual({ slots: ['after_breakfast', 'bedtime'], days: ['mon', 'sun'], asNeeded: false, confirmed: true });
    expect(cleanSchedule({ slots: ['bedtime'], days: [...WEEKDAYS], asNeeded: true, confirmed: true }).slots).toEqual([]);
  });

  it('places only confirmed, fixed-time schedules on the grid', () => {
    const s = { slots: ['bedtime' as const], days: [...WEEKDAYS], asNeeded: false, confirmed: true };
    expect(onGrid(s)).toBe(true);
    expect(onGrid({ ...s, confirmed: false })).toBe(false);
    expect(onGrid({ ...s, days: [] })).toBe(false);
    expect(onGrid({ ...s, asNeeded: true })).toBe(false);
    expect(onGrid(null)).toBe(false);
  });

  it('compares timing whatever was confirmed', () => {
    const s = { slots: ['bedtime' as const], days: [...WEEKDAYS], asNeeded: false, confirmed: true };
    expect(sameTiming(s, { ...s, confirmed: false })).toBe(true);
    expect(sameTiming(s, { ...s, slots: ['after_dinner'] })).toBe(false);
    expect(sameTiming(null, undefined)).toBe(true);
  });

  it('gives the weekday of a date', () => {
    expect(weekdayOf('2026-11-14')).toBe('sat');
    expect(weekdayOf('2026-11-16')).toBe('mon');
    expect(weekdayOf('2026-11-15T23:30:00Z')).toBe('sun');
  });
});
