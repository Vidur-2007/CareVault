// Ask: values of a named test, with sources. The agreed cases R05–R08 (docs/audit/ask-cases.md).
import { describe, expect, it } from 'vitest';
import { IDS, sampleDocuments, sampleLabResults } from './fixtures/sampleCase';
import { labResultText, labValues, labValuesText, withLabValues } from './askLabs';
import type { AskAnswer } from './types';

const ramesh = sampleLabResults.filter((r) => r.profileId === IDS.ramesh);
const titles = new Map(sampleDocuments.map((d) => [d.id, d.title]));
const notUnderstood: AskAnswer = { understood: false, kind: 'not_understood', interpretedAs: '', query: null, documents: [], questions: [], medicines: [], text: 'Not understood.' };

describe('values of a named test', () => {
  it('gives the latest checked HbA1c, typed in, and counts the unchecked report without its value (R05)', () => {
    const v = labValues('What was my last HbA1c?', ramesh, titles)!;
    expect(v.results).toEqual([expect.objectContaining({ value: 7.3, unit: '%', takenOn: '2026-06-05', documentId: null })]);
    expect(v.unchecked).toBe(1);
    const text = labValuesText(v);
    expect(text).toBe('Latest checked HbA1c: 7.3% on 5 Jun 2026. One more result was read from a report and not checked yet, so its value is not shown.');
    expect(text).not.toContain('7.1');
    // Asked for all of them, the unchecked value is still only counted.
    const all = labValues('HbA1c results', ramesh, titles)!;
    expect(all.results.map((r) => r.value)).toEqual([7.3, 7.6, 7.9]);
    expect(labValuesText(all)).not.toContain('7.1');
  });

  it('gives the last three in order with their dates and no trend (R06)', () => {
    const v = labValues('Last three HbA1c results', ramesh, titles)!;
    expect(v.results.map((r) => [r.value, r.takenOn])).toEqual([[7.3, '2026-06-05'], [7.6, '2026-02-10'], [7.9, '2025-10-14']]);
    expect(labValuesText(v)).toMatch(/^Last 3 checked HbA1c results: 7\.3% on 5 Jun 2026; 7\.6% on 10 Feb 2026; 7\.9% on 14 Oct 2025\./);
    expect(labValuesText(v)).not.toMatch(/improv|better|worse|down|trend/i);
  });

  it('leaves a question about the reports to the record search: typed-in results are not reports (R07)', () => {
    expect(labValues('Last three HbA1c reports', ramesh, titles)).toBeNull();
  });

  it('gives the latest LDL with its unit and the lipid report it came from (R08)', () => {
    const v = labValues('Latest LDL', ramesh, titles)!;
    expect(v.analyte).toBe('LDL cholesterol');
    expect(v.results).toEqual([expect.objectContaining({ value: 112, unit: 'mg/dL', takenOn: '2026-11-12', documentId: IDS.documents.lipidProfile, documentTitle: 'Lipid profile' })]);
    expect(labValuesText(v)).toBe('Latest checked LDL cholesterol: 112 mg/dL on 12 Nov 2026.');
  });

  it('keeps a date range and an earliest-first order', () => {
    expect(labValues('HbA1c', ramesh, titles, { from: '2026-01-01', to: '2026-12-31' })!.results.map((r) => r.value)).toEqual([7.3, 7.6]);
    // An undated result is outside every range, checked or not.
    expect(labValues('HbA1c', ramesh, titles, { from: '2026-01-01', to: '2026-12-31' })!.unchecked).toBe(0);
    expect(labValues('First HbA1c', ramesh, titles)!.results.map((r) => r.value)).toEqual([7.9]);
  });

  it('says when only unchecked results exist, and never shows their value', () => {
    const onlyRead = ramesh.filter((r) => r.analyteKey === 'hba1c' && r.status === 'read');
    const text = labValuesText(labValues('latest hba1c', onlyRead, titles)!);
    expect(text).toBe('No checked HbA1c result is saved. One more result was read from a report and not checked yet, so its value is not shown.');
  });

  it('finds nothing for a test with no results, or for no test', () => {
    expect(labValues('latest TSH', ramesh.filter((r) => r.analyteKey !== 'tsh'), titles)).toBeNull();
    expect(labValues('what is the weather', ramesh, titles)).toBeNull();
  });

  it('writes a limit and a percentage as printed', () => {
    expect(labResultText({ value: 8, qualifier: '>', unit: '%' })).toBe('>8%');
    expect(labResultText({ value: 0.01, qualifier: '<', unit: 'ng/mL' })).toBe('<0.01 ng/mL');
  });
});

describe('added to an answer', () => {
  it('answers a test the record search does not know from the results', () => {
    const a = withLabValues(notUnderstood, 'Latest LDL', ramesh, titles);
    expect(a).toMatchObject({ understood: true, kind: 'documents', interpretedAs: 'LDL cholesterol results', text: 'Latest checked LDL cholesterol: 112 mg/dL on 12 Nov 2026.' });
  });

  it('leaves the routine, the saved questions and a question asked back as they are', () => {
    for (const kind of ['routine', 'questions', 'clarify'] as const) {
      const a = { ...notUnderstood, understood: true, kind };
      expect(withLabValues(a, 'latest HbA1c', ramesh, titles)).toBe(a);
    }
    expect(withLabValues(notUnderstood, 'hello', ramesh, titles)).toBe(notUnderstood);
  });
});
