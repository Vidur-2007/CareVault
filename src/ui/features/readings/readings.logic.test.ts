import { afterEach, describe, expect, it } from 'vitest';
import { forgetFeatureData } from '../forget';
import type { Reading, ReadingDraft } from './readings';
import {
  checkDraft, dangerousParts, emptyDraft, forgetReadings, fromJson, groupByDay, inLastDays, loadReadings, mergeReadings, readingsKey,
  saveReadings, seriesByKind, toCsv, toJson,
} from './readings';
import { visitSummary, visitText } from './visit';

const NOW = new Date(2026, 11, 23, 9, 30);
const draft = (over: Partial<ReadingDraft>): ReadingDraft => ({ ...emptyDraft(NOW), ...over });
const check = (over: Partial<ReadingDraft>) => checkDraft(draft(over), 'id-1', NOW);
const r = (id: string, at: string, rest: Partial<Reading>): Reading => ({ id, at, ...rest });

afterEach(() => localStorage.clear());

describe('checking a reading', () => {
  it('keeps blood pressure with pulse, sugar with its context, weight, temperature and a note', () => {
    const out = check({ systolic: '138', diastolic: '86', pulse: '72', sugar: '118', sugarContext: 'fasting', weight: '68,4', temperature: '98.6', note: '  after a walk ' });
    expect(out.errors).toBeNull();
    expect(out.reading).toMatchObject({
      id: 'id-1', bp: { systolic: 138, diastolic: 86, pulse: 72 }, sugar: { value: 118, context: 'fasting' }, weightKg: 68.4,
      temperature: { value: 98.6, unit: 'F' }, note: 'after a walk',
    });
    expect(out.reading!.at).toMatch(/^2026-12-23T09:30:00[+-]\d{2}:\d{2}$/);
  });

  it('gives a plain message for each number outside what a home machine shows', () => {
    const out = check({ systolic: '400', diastolic: '20', pulse: '10', sugar: '900', weight: '0.5', temperature: '120', tempUnit: 'F' });
    expect(out.reading).toBeNull();
    expect(out.errors).toMatchObject({
      systolic: 'The upper number should be between 50 and 300. Check what the machine shows.',
      diastolic: 'The lower number should be between 30 and 200. Check what the machine shows.',
      pulse: 'The pulse should be between 30 and 220. Check what the machine shows.',
      sugar: 'Blood sugar should be between 20 and 700 mg/dL. Check what the meter shows.',
      sugarContext: 'Choose when the sugar was taken.',
      weight: 'Weight should be between 2 and 300 kg.',
      temperature: 'Temperature in °F should be between 90 and 110. Check the unit too.',
    });
    expect(check({ temperature: '98.6', tempUnit: 'C' }).errors?.temperature).toMatch(/°C should be between 32 and 43/);
    expect(check({ sugar: 'abc', sugarContext: 'random' }).errors?.sugar).toMatch(/between 20 and 700/);
  });

  it('asks for both BP numbers, the right way round, at least one number, and a time that has come', () => {
    expect(check({ systolic: '130' }).errors?.diastolic).toBe('Add the lower number too. The machine shows two numbers.');
    expect(check({ diastolic: '80' }).errors?.systolic).toBe('Add the upper number too. The machine shows two numbers.');
    expect(check({ systolic: '80', diastolic: '130' }).errors?.diastolic).toMatch(/right way round/);
    expect(check({}).errors?.form).toBe('Add at least one number: blood pressure, sugar, weight or temperature.');
    expect(check({ sugar: '100', sugarContext: 'random', date: '2026-12-24' }).errors?.when).toMatch(/still to come/);
  });

  it('notices only a clearly dangerous number, without judging any other', () => {
    expect(dangerousParts(r('a', '2026-12-23T08:00:00+05:30', { sugar: { value: 53, context: 'fasting' } }))).toEqual(['blood sugar 53 mg/dL']);
    expect(dangerousParts(r('a', '2026-12-23T08:00:00+05:30', { sugar: { value: 401, context: 'random' } }))).toEqual(['blood sugar 401 mg/dL']);
    expect(dangerousParts(r('a', '2026-12-23T08:00:00+05:30', { bp: { systolic: 180, diastolic: 90 } }))).toEqual(['blood pressure 180/90 mmHg']);
    expect(dangerousParts(r('a', '2026-12-23T08:00:00+05:30', { bp: { systolic: 160, diastolic: 120 } }))).toHaveLength(1);
    expect(dangerousParts(r('a', '2026-12-23T08:00:00+05:30', { bp: { systolic: 179, diastolic: 119 }, sugar: { value: 54, context: 'fasting' } }))).toEqual([]);
    expect(dangerousParts(r('a', '2026-12-23T08:00:00+05:30', { sugar: { value: 400, context: 'after_meal' } }))).toEqual([]);
  });
});

describe('keeping the readings', () => {
  it('per profile, read back checked, and forgotten for one profile or all', () => {
    localStorage.setItem('carevault.other', 'keep');
    saveReadings('a', [r('1', '2026-12-23T08:00:00+05:30', { sugar: { value: 110, context: 'fasting' } })]);
    saveReadings('b', [r('2', '2026-12-22T08:00:00+05:30', { weightKg: 70 })]);
    expect(localStorage.getItem(readingsKey('a'))).toContain('"value":110');
    expect(loadReadings('a')).toHaveLength(1);
    localStorage.setItem(readingsKey('c'), '[{"id":"x","at":"nonsense"},{"id":"y","at":"2026-12-01T08:00:00+05:30","sugar":{"value":5000,"context":"fasting"}}]');
    expect(loadReadings('c')).toEqual([]);
    forgetReadings('a');
    expect(localStorage.getItem(readingsKey('a'))).toBeNull();
    expect(loadReadings('b')).toHaveLength(1);
    forgetFeatureData(null);
    expect(localStorage.getItem(readingsKey('b'))).toBeNull();
    expect(localStorage.getItem(readingsKey('c'))).toBeNull();
    expect(localStorage.getItem('carevault.other')).toBe('keep');
  });
});

const SAMPLE: Reading[] = [
  r('1', '2026-12-23T08:10:00+05:30', { bp: { systolic: 150, diastolic: 90, pulse: 70 }, sugar: { value: 120, context: 'fasting' } }),
  r('2', '2026-12-23T20:00:00+05:30', { sugar: { value: 160, context: 'after_meal' }, note: '=SUM(A1), "quoted"' }),
  r('3', '2026-12-20T08:00:00+05:30', { bp: { systolic: 130, diastolic: 80 }, sugar: { value: 100, context: 'fasting' }, weightKg: 68.4 }),
  r('4', '2026-10-01T08:00:00+05:30', { temperature: { value: 99.1, unit: 'F' } }),
];

describe('days, charts and the summary', () => {
  it('groups by day, newest first, and picks the last days', () => {
    expect(groupByDay(SAMPLE).map((g) => [g.day, g.readings.map((x) => x.id)])).toEqual([
      ['2026-12-23', ['2', '1']], ['2026-12-20', ['3']], ['2026-10-01', ['4']],
    ]);
    expect(inLastDays(SAMPLE, 7, '2026-12-23').map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(inLastDays(SAMPLE, 3, '2026-12-23').map((x) => x.id)).toEqual(['1', '2']);
  });

  it('makes a chart per kind, sugar with a line per context', () => {
    const kinds = seriesByKind(SAMPLE);
    expect(kinds.map((k) => k.kind)).toEqual(['bp', 'pulse', 'sugar', 'weight', 'temperature']);
    expect(kinds[2].series.map((s) => [s.label, s.points.map((p) => p.v)])).toEqual([['Fasting', [100, 120]], ['After a meal (2 h)', [160]]]);
  });

  it('the visit text has the range as recorded and the average, and no judgement', () => {
    const s = visitSummary(SAMPLE, '2026-12-23');
    const text = visitText('Ramesh Iyer', s);
    expect(text).toContain('Home readings: Ramesh Iyer\nLast 30 days, 24 Nov 2026 to 23 Dec 2026');
    expect(text).toContain('Blood pressure, upper (systolic): 2 readings, from 130 to 150, average 140 mmHg');
    expect(text).toContain('Blood sugar, fasting: 2 readings, from 100 to 120, average 110 mg/dL');
    expect(text).toContain('Blood sugar, after a meal (2 h): 1 reading, 160 mg/dL');
    expect(text).toContain('23 Dec:\n- 8:00 pm: Sugar 160 mg/dL (after a meal (2 h))');
    expect(text).not.toContain('99.1'); // 1 October: older than 30 days
    expect(text).not.toMatch(/\b(high|low|normal|target)\b/i);
  });
});

describe('files', () => {
  it('CSV: one row per reading, oldest first, safe for spreadsheets', () => {
    const lines = toCsv(SAMPLE).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Date,Time,Upper BP (systolic) mmHg,Lower BP (diastolic) mmHg,Pulse per minute,Sugar mg/dL,Sugar taken,Weight kg,Temperature,Temperature unit,Note');
    expect(lines.slice(1)).toEqual([
      '2026-10-01,08:00,,,,,,,99.1,°F,',
      '2026-12-20,08:00,130,80,,100,Fasting,68.4,,,',
      '2026-12-23,08:10,150,90,70,120,Fasting,,,,',
      `2026-12-23,20:00,,,,160,After a meal (2 h),,,,"'=SUM(A1), ""quoted"""`,
    ]);
  });

  it('JSON: saved and added back, without doubles', () => {
    const back = fromJson(toJson(SAMPLE));
    expect(back).toEqual([...SAMPLE].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
    expect(fromJson('{"hello":1}')).toBeNull();
    expect(fromJson('not json')).toBeNull();
    const copy = { ...SAMPLE[0], id: 'other-id' };
    const merged = mergeReadings(SAMPLE.slice(1), [SAMPLE[1], copy, SAMPLE[0]]);
    expect(merged).toMatchObject({ added: 1, skipped: 2 });
    expect(merged.readings).toHaveLength(4);
  });
});
