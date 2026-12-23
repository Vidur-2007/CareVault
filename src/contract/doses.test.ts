// Doses and supply: the shared checks and the run-out and expiry estimates.
import { describe, expect, it } from 'vitest';
import { addDays, checkDose, checkSupply, dosesPerDayOf, estimateSupply, unitsPerDose } from './doses';
import type { MedicineSchedule } from './types';
import { ServiceError } from './types';

const TODAY = '2026-11-14';
const everyDay = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as MedicineSchedule['days'];
const twice: MedicineSchedule = { slots: ['after_breakfast', 'after_dinner'], days: everyDay, asNeeded: false, confirmed: true };
const med = (over: Partial<{ schedule: MedicineSchedule | null; dosesPerDay: number | null; instruction: string }> = {}) =>
  ({ schedule: twice, dosesPerDay: 2, instruction: '1 tablet, twice a day', ...over });
const fails = (fn: () => unknown) => { try { fn(); return null; } catch (e) { return e instanceof ServiceError ? e.message : 'other'; } };

describe('checks', () => {
  it('a dose: a real day up to today, a known time and status', () => {
    expect(checkDose({ day: TODAY, slot: 'bedtime', status: 'late' }, TODAY)).toEqual({ day: TODAY, slot: 'bedtime', status: 'late' });
    expect(checkDose({ day: '2026-11-01', slot: 'as_needed', status: 'taken' }, TODAY).slot).toBe('as_needed');
    expect(fails(() => checkDose({ day: '2026-11-15', slot: 'bedtime', status: 'taken' }, TODAY))).toMatch(/not come yet/);
    expect(fails(() => checkDose({ day: '2026-11-31', slot: 'bedtime', status: 'taken' }, TODAY))).toMatch(/day of the dose/);
    expect(fails(() => checkDose({ day: TODAY, slot: 'lunch', status: 'taken' }, TODAY))).toMatch(/when the dose was due/);
    expect(fails(() => checkDose({ day: TODAY, slot: 'bedtime', status: 'half' }, TODAY))).toMatch(/taken, taken late or skipped/);
  });
  it('a count: whole, not negative, counted today or before; no count means no day', () => {
    expect(checkSupply({ unitsLeft: 30, countedOn: null, expiresOn: '2027-01-31' }, TODAY)).toEqual({ unitsLeft: 30, countedOn: TODAY, expiresOn: '2027-01-31' });
    expect(checkSupply({ unitsLeft: null, countedOn: '2026-11-01', expiresOn: null }, TODAY)).toEqual({ unitsLeft: null, countedOn: null, expiresOn: null });
    expect(fails(() => checkSupply({ unitsLeft: 1.5, countedOn: null, expiresOn: null }, TODAY))).toMatch(/whole number/);
    expect(fails(() => checkSupply({ unitsLeft: 10001, countedOn: null, expiresOn: null }, TODAY))).toMatch(/whole number/);
    expect(fails(() => checkSupply({ unitsLeft: 3, countedOn: '2026-11-20', expiresOn: null }, TODAY))).toMatch(/today or earlier/);
    expect(fails(() => checkSupply({ unitsLeft: 3, countedOn: null, expiresOn: '31/01/2027' }, TODAY))).toMatch(/expiry date/);
  });
});

describe('how much a day', () => {
  it('tablets each time from the instruction', () => {
    expect(unitsPerDose('2 tablets, after breakfast')).toBe(2);
    expect(unitsPerDose('½ tablet, night')).toBe(0.5);
    expect(unitsPerDose('1 cap at bedtime')).toBe(1);
    expect(unitsPerDose('5 ml twice a day')).toBeNull();
  });
  it('doses a day from the schedule, or from how often', () => {
    expect(dosesPerDayOf(med())).toBe(2);
    expect(dosesPerDayOf(med({ schedule: { ...twice, slots: ['bedtime'], days: ['mon', 'wed', 'fri'] } }))).toBeCloseTo(3 / 7);
    expect(dosesPerDayOf(med({ schedule: null, dosesPerDay: 3 }))).toBe(3);
    expect(dosesPerDayOf(med({ schedule: { ...twice, slots: [], asNeeded: true } }))).toBeNull();
  });
});

describe('the estimate', () => {
  it('what is left today and the day of the last one, if taken as scheduled', () => {
    const e = estimateSupply(med(), { unitsLeft: 20, countedOn: '2026-11-10', expiresOn: null }, TODAY);
    // 20 counted on the 10th, 2 a day: 12 left on the 14th; the last ones on the 19th.
    expect(e).toMatchObject({ leftToday: 12, runsOutOn: '2026-11-19', refillSoon: true, expired: false, expiresSoon: false });
    expect(e.basis).toContain('If 2 a day are taken as scheduled, from 20 counted on 2026-11-10.');
    expect(estimateSupply(med(), { unitsLeft: 60, countedOn: TODAY, expiresOn: null }, TODAY)).toMatchObject({ leftToday: 60, runsOutOn: '2026-12-13', refillSoon: false });
  });
  it('never below none, and says when it assumes one each time', () => {
    const e = estimateSupply(med({ instruction: 'twice a day' }), { unitsLeft: 4, countedOn: '2026-11-01', expiresOn: null }, TODAY);
    expect(e.leftToday).toBe(0);
    expect(e.basis).toContain('one each time');
  });
  it('expiry: expired, soon, or neither', () => {
    expect(estimateSupply(med(), { unitsLeft: null, countedOn: null, expiresOn: '2026-11-13' }, TODAY)).toMatchObject({ expired: true, expiresSoon: false, leftToday: null });
    expect(estimateSupply(med(), { unitsLeft: null, countedOn: null, expiresOn: addDays(TODAY, 30) }, TODAY).expiresSoon).toBe(true);
    expect(estimateSupply(med(), { unitsLeft: null, countedOn: null, expiresOn: addDays(TODAY, 31) }, TODAY).expiresSoon).toBe(false);
  });
  it('says what cannot be told', () => {
    expect(estimateSupply(med(), null, TODAY).basis).toBe('How many are left has not been counted.');
    expect(estimateSupply(med({ schedule: { ...twice, slots: [], asNeeded: true } }), { unitsLeft: 10, countedOn: TODAY, expiresOn: null }, TODAY).basis).toMatch(/not taken at set times/);
  });
});
