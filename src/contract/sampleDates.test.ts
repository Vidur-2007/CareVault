// @vitest-environment node
// The sample's dates move to the day it is loaded; dates printed on its papers and ids never move.
import { describe, expect, it } from 'vitest';
import { IDS, SAMPLE_TODAY, sampleCase } from './fixtures/sampleCase';
import { daysBetween, sampleShiftDays, shiftDateValue, shiftSampleDates } from './sampleDates';

describe('sample dates', () => {
  it('moves by the days from the sample calendar to the load day, never back', () => {
    expect(sampleShiftDays(SAMPLE_TODAY)).toBe(0);
    expect(sampleShiftDays('2026-12-24')).toBe(40);
    expect(sampleShiftDays('2027-03-01')).toBe(107);
    expect(sampleShiftDays('2026-01-01')).toBe(0);
    expect(sampleShiftDays('not a date')).toBe(0);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });

  it('moves a date, and the day of a time with its time of day and offset kept', () => {
    expect(shiftDateValue('2026-11-12', 40)).toBe('2026-12-22');
    expect(shiftDateValue('2026-11-18T10:30:00+05:30', 40)).toBe('2026-12-28T10:30:00+05:30');
    expect(shiftDateValue('2026-12-30T23:00:00+05:30', 3)).toBe('2027-01-02T23:00:00+05:30');
    expect(shiftDateValue('2026-11-14T03:00:00.000Z', 1)).toBe('2026-11-15T03:00:00.000Z');
    // Ids, file names and text that hold a date are not dates.
    expect(shiftDateValue('sample-doc-lipid-2026-11-12', 40)).toBe('sample-doc-lipid-2026-11-12');
    expect(shiftDateValue('rx-rao-2026-10-28.pdf', 40)).toBe('rx-rao-2026-10-28.pdf');
    expect(shiftDateValue('Sulfa drugs: rash', 40)).toBe('Sulfa drugs: rash');
  });

  it('keeps the dates printed on the papers, and every id', () => {
    const moved = shiftSampleDates(structuredClone({ documents: sampleCase.documents, labResults: sampleCase.labResults, visits: sampleCase.visits }), 40);
    moved.documents.forEach((d, i) => {
      const was = sampleCase.documents[i];
      expect(d.id).toBe(was.id);
      expect(d.clinicalDate).toBe(was.clinicalDate);
      expect(d.addedAt).toBe(shiftDateValue(was.addedAt, 40));
    });
    moved.labResults.forEach((l, i) => {
      expect(l.takenOn).toBe(sampleCase.labResults[i].takenOn);
      expect(l.createdAt).toBe(shiftDateValue(sampleCase.labResults[i].createdAt, 40));
    });
    expect(moved.visits[0].at).toBe('2026-12-28T10:30:00+05:30');
    expect(moved.visits[0].questions.map((q) => q.id)).toEqual(sampleCase.visits[0].questions.map((q) => q.id));
  });

  it('nothing in the sample is dated after the load day, apart from the next visit', () => {
    const tables = shiftSampleDates(structuredClone({
      documents: sampleCase.documents, routine: sampleCase.routine, routineEvents: sampleCase.routineEvents,
      healthEntries: sampleCase.healthEntries, labResults: sampleCase.labResults,
    }), 40);
    const dates = JSON.stringify(tables).match(/\d{4}-\d{2}-\d{2}(?=T|")/g) ?? [];
    expect(dates.length).toBeGreaterThan(50);
    expect(dates.every((d) => d <= '2026-12-24')).toBe(true);
  });

  it('the tour prescription, dated 13 Nov 2026 on paper, still follows Dr. Rao’s latest stored one', () => {
    const rao = shiftSampleDates(structuredClone(sampleCase.documents), 400).find((d) => d.id === IDS.documents.raoLatest)!;
    expect(rao.clinicalDate! < '2026-11-13').toBe(true);
  });

  it('with the fixture to compare, moves only what is still as the fixture wrote it', () => {
    const written = sampleCase.visits[0];
    const changed = { ...structuredClone(written), at: '2026-11-20T09:00:00+05:30' };
    expect(shiftSampleDates(changed, 40, written).at).toBe('2026-11-20T09:00:00+05:30');
    const asWritten = structuredClone(written);
    expect(shiftSampleDates(asWritten, 40, written).at).toBe('2026-12-28T10:30:00+05:30');
  });
});
