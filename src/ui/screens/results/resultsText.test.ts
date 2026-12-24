import { describe, expect, it } from 'vitest';
import { sampleLabResults } from '../../../contract/fixtures/sampleCase';
import type { LabResult } from '../../../contract/types';
import { completenessChecks, completenessSummary, recordsNeeding, suggestedReports } from '../passport/completeness';
import { baselineOf, baselineText } from './baseline';
import { againstPrintedRange, buildSeries, changeText, formatResult, hasLimits, lastMeasured, rangeLabel, recentSeries, waitingForCheck } from './resultsText';

const ramesh = sampleLabResults.filter((r) => r.profileId === 'sample-profile-ramesh');

describe('buildSeries', () => {
  it('builds one series per test from checked, dated results only, oldest point first', () => {
    const series = buildSeries(ramesh);
    expect(series.map((s) => `${s.analyte} ${s.points.map((p) => p.value).join('→')}`)).toEqual([
      'HbA1c 7.9→7.6→7.3',
      'HDL cholesterol 44→46',
      'LDL cholesterol 128→112',
      'Total cholesterol 205→186',
      'Triglycerides 162→140',
    ]);
    // The emailed HbA1c (read, undated) is waiting, not drawn.
    expect(waitingForCheck(ramesh).map((r) => r.id)).toEqual(['sample-lab-hba1c-email']);
  });

  it('never mixes units: the same test in another unit is its own series, and says so', () => {
    const mmol: LabResult = { ...ramesh.find((r) => r.analyteKey === 'ldl_cholesterol')!, id: 'x', value: 2.9, unit: 'mmol/L', takenOn: '2026-08-01' };
    const ldl = buildSeries([...ramesh, mmol]).filter((s) => s.analyte === 'LDL cholesterol');
    expect(ldl.map((s) => [s.unit, s.points.length, s.otherUnits])).toEqual([['mg/dL', 2, ['mmol/L']], ['mmol/L', 1, ['mg/dL']]]);
  });

  it('describes the change and the place against the printed range, without judging it', () => {
    const [hba1c, , ldl] = buildSeries(ramesh);
    expect(changeText(hba1c)).toBe('Down 0.3 % since 10 Feb 2026');
    expect(changeText(ldl)).toBe('Down 16 mg/dL since 20 Apr 2026');
    expect(againstPrintedRange(ldl.latest)).toBe('above');
    expect(againstPrintedRange({ value: 46, low: 40, high: null })).toBe('within');
    expect(againstPrintedRange({ value: 3, low: null, high: null })).toBeNull();
    expect(lastMeasured('2026-11-12', '2026-11-14')).toBe('Last measured 12 Nov 2026, 2 days ago');
    expect(lastMeasured('2026-04-20', '2026-11-14')).toBe('Last measured 20 Apr 2026, 7 months ago');
    expect(recentSeries(buildSeries(ramesh), '2027-06-10').map((s) => s.analyte)).toEqual(['HDL cholesterol', 'LDL cholesterol', 'Total cholesterol', 'Triglycerides']);
  });
});

describe('results printed as a limit (>8, <0.01)', () => {
  it('says above or below the printed range only when that is certain', () => {
    // T3 range 0.60 - 1.81
    expect(againstPrintedRange({ value: 8, qualifier: '>', low: 0.6, high: 1.81 })).toBe('above');
    expect(againstPrintedRange({ value: 1.81, qualifier: '>', low: 0.6, high: 1.81 })).toBe('above');
    expect(againstPrintedRange({ value: 1.81, qualifier: '≥', low: 0.6, high: 1.81 })).toBeNull();
    expect(againstPrintedRange({ value: 1, qualifier: '>', low: 0.6, high: 1.81 })).toBeNull();
    expect(againstPrintedRange({ value: 0.3, qualifier: '>', low: 0.6, high: 1.81 })).toBeNull();
    // TSH range 0.35 - 5.50
    expect(againstPrintedRange({ value: 0.01, qualifier: '<', low: 0.35, high: 5.5 })).toBe('below');
    expect(againstPrintedRange({ value: 5, qualifier: '<', low: 2, high: 10 })).toBeNull();
    // One-sided ranges: '<5' against 'Below 100' is within; '>90' against 'Above 60' is within.
    expect(againstPrintedRange({ value: 5, qualifier: '<', low: null, high: 100 })).toBe('within');
    expect(againstPrintedRange({ value: 90, qualifier: '>', low: 60, high: null })).toBe('within');
    expect(againstPrintedRange({ value: 90, qualifier: '>', low: null, high: null })).toBeNull();
    expect(rangeLabel({ value: 5, qualifier: '<', low: 2, high: 10 })).toBeNull();
    expect(rangeLabel({ value: 8, qualifier: '>', low: 0.6, high: 1.81 })).toBe('Above the range printed on the report');
  });

  it('shows the qualifier with the value, carries it into the series, and makes no change or baseline claim', () => {
    const t3 = (id: string, takenOn: string, value: number, qualifier: LabResult['qualifier']): LabResult => ({
      ...ramesh[0], id, analyte: 'T3', analyteKey: 't3', value, qualifier, unit: 'ng/mL', takenOn, status: 'checked',
      referenceText: '0.60 - 1.81', referenceLow: 0.6, referenceHigh: 1.81,
    });
    const [s] = buildSeries([t3('a', '2026-01-10', 1.2, null), t3('b', '2026-04-10', 1.4, null), t3('c', '2026-08-10', 8, '>')]);
    expect(s.points.map(formatResult)).toEqual(['1.2', '1.4', '>8']);
    expect(hasLimits(s)).toBe(true);
    expect(changeText(s)).toBeNull();
    expect(baselineOf(s)).toBeNull();
    expect(baselineText(s)).toMatch(/^Not compared with earlier results/);
    expect(againstPrintedRange(s.latest)).toBe('above');
    const [plain] = buildSeries([t3('a', '2026-01-10', 1.2, null), t3('b', '2026-04-10', 1.4, null)]);
    expect(hasLimits(plain)).toBe(false);
    expect(changeText(plain)).toBe('Up 0.2 ng/mL since 10 Jan 2026');
  });
});

describe('completeness', () => {
  const base = {
    profile: { emergencyContact: 'Anjali', bloodGroup: 'B+' },
    passport: { allergies: { state: 'listed' as const, items: ['Sulfa'] }, unconfirmed: [] },
    routine: [{ id: 'm1', status: 'taking' as const, dosesPerDay: 1, productName: 'A', legacyReviewPending: false }],
    documents: [{ id: 'd1', title: 'Lipid profile', clinicalDate: '2026-11-12', state: 'filed' as const }],
    attention: [],
    labs: [{ status: 'checked' as const, takenOn: '2026-11-12', documentId: 'd1' }],
    visit: { at: '2026-11-18T10:30:00+05:30' },
    today: '2026-11-14',
  };

  it('is complete when everything is recorded', () => {
    expect(completenessSummary(completenessChecks(base))).toEqual({ done: 10, total: 10, percent: 100 });
  });

  it('names each gap and where to fix it', () => {
    const checks = completenessChecks({
      ...base,
      profile: { emergencyContact: null, bloodGroup: null },
      passport: { allergies: { state: 'not_recorded', items: [] }, unconfirmed: [{ productName: 'B', reason: '' }] },
      routine: [{ id: 'm2', status: 'taking', dosesPerDay: null, productName: 'Dolo 650', legacyReviewPending: false }],
      documents: [{ id: 'd2', title: 'HbA1c report', clinicalDate: null, state: 'pending_review' }],
      labs: [{ status: 'read', takenOn: null, documentId: 'd2' }],
      visit: null,
    });
    const missing = checks.filter((c) => !c.done);
    expect(missing.map((c) => c.id)).toEqual(['allergies', 'emergency', 'blood', 'frequency', 'confirmed', 'checked', 'dated', 'filed', 'results', 'visit']);
    expect(missing.find((c) => c.id === 'frequency')!.detail).toBe('Not entered for Dolo 650.');
    expect(missing.find((c) => c.id === 'checked')!.detail).toBe('1 record has values waiting for a check.');
    expect(completenessSummary(checks).percent).toBe(0);
  });

  it('names each fix for its task and opens the one record at that control', () => {
    const checks = completenessChecks({
      ...base,
      passport: { ...base.passport, unconfirmed: [{ productName: 'Atorvastatin 10 mg', reason: '' }] },
      routine: [
        { id: 'm2', status: 'taking', dosesPerDay: null, productName: 'Dolo 650', legacyReviewPending: false },
        { id: 'm3', status: 'uncertain', dosesPerDay: 1, productName: 'Atorvastatin 10 mg', legacyReviewPending: false },
      ],
      documents: [...base.documents, { id: 'd2', title: 'HbA1c report', clinicalDate: null, state: 'pending_review' }],
      labs: [...base.labs, { status: 'read', takenOn: null, documentId: 'd2' }],
    });
    const link = (id: string) => { const c = checks.find((x) => x.id === id)!; return [c.action, c.to]; };
    expect(link('checked')).toEqual(['Check HbA1c report', '/records/d2#results']);
    expect(link('dated')).toEqual(['Add the date to HbA1c report', '/records/d2#date']);
    expect(link('filed')).toEqual(['Add HbA1c report to the records', '/records/d2#filing']);
    expect(link('confirmed')).toEqual(['Review Atorvastatin 10 mg', '/passport/medicines/m3']);
    expect(link('frequency')).toEqual(['Enter how often Dolo 650 is taken', '/passport/medicines/m2']);
    // No two gaps share the same words.
    const actions = checks.map((c) => c.action);
    expect(new Set(actions).size).toBe(actions.length);
  });

  it('a value that was not clear is checked from the top of its record', () => {
    const checks = completenessChecks({ ...base, attention: [{ kind: 'unverified_fields', documentId: 'd1' }] });
    const c = checks.find((x) => x.id === 'checked')!;
    expect([c.done, c.action, c.to]).toEqual([false, 'Check Lipid profile', '/records/d1']);
  });

  it('several records lead to a list of only those, named by the action alone', () => {
    const documents = [
      { id: 'd1', title: 'Lipid profile', clinicalDate: null, state: 'pending_review' as const },
      { id: 'd2', title: 'HbA1c report', clinicalDate: null, state: 'pending_review' as const },
      { id: 'd3', title: 'ECG report', clinicalDate: '2026-09-15', state: 'filed' as const },
    ];
    const labs = [{ status: 'read' as const, takenOn: null, documentId: 'd2' }, { status: 'checked' as const, takenOn: '2026-11-12', documentId: 'd3' }];
    const attention = [{ kind: 'unverified_fields' as const, documentId: 'd1' }, { kind: 'medicine_caution' as const, documentId: 'd3' }];
    const checks = completenessChecks({ ...base, documents, labs, attention });
    const link = (id: string) => { const c = checks.find((x) => x.id === id)!; return [c.detail, c.action, c.to]; };
    expect(link('checked')).toEqual(['2 records have values waiting for a check.', 'Show the 2 records to check', '/records?needs=check']);
    expect(link('dated')).toEqual(['2 records have no date.', 'Show the 2 records with no date', '/records?needs=date']);
    expect(link('filed')).toEqual(['2 records are not added yet.', 'Show the 2 records not added yet', '/records?needs=filing']);
    expect([...recordsNeeding('check', { documents, labs, attention })].sort()).toEqual(['d1', 'd2']);
    expect([...recordsNeeding('date', { documents, labs, attention })].sort()).toEqual(['d1', 'd2']);
    // A record not in the list given (another profile's, or waiting for an owner) is never named.
    expect([...recordsNeeding('check', { documents: documents.slice(1), labs, attention })]).toEqual(['d2']);
  });

  it('suggests the newest filed report per test from the last 12 months, not already chosen', () => {
    const doc = (id: string, testNames: string[], clinicalDate: string | null, state = 'filed') =>
      ({ id, kind: 'lab_report', title: id, testNames, clinicalDate, state }) as never;
    const docs = [doc('lipid-old', ['Lipid profile'], '2026-04-20'), doc('lipid-new', ['Lipid profile'], '2026-11-12'), doc('ecg', ['ECG'], '2026-09-15'),
      doc('unfiled', ['HbA1c'], null, 'pending_review'), doc('ancient', ['TSH'], '2024-01-01')];
    expect(suggestedReports(docs, '2026-11-14', ['ecg']).map((d) => d.id)).toEqual(['lipid-new']);
  });
});
