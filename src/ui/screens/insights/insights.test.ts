import { describe, expect, it } from 'vitest';
import { IDS, sampleCase, sampleLabResults } from '../../../contract/fixtures/sampleCase';
import type { DocumentRecord, LabResult, PrescriptionLine, RoutineMedicine } from '../../../contract/types';
import { baselineOf, baselineText } from '../results/baseline';
import { buildSeries } from '../results/resultsText';
import { comparePrescriptions, compareSummary, lineKey, previousPrescription } from './compare';
import { findConflicts } from './conflicts';
import { searchGlossary, termsIn } from './glossary';
import { buildJourney } from './journey';

const line = (lineIndex: number, productName: string, name: string, strength: number, dosesPerDay: number | null, instruction = ''): PrescriptionLine => ({
  id: `l${lineIndex}-${productName}`, documentId: 'd', lineIndex, productName, ingredients: name ? [{ name, strength, unit: 'mg' }] : [], form: 'tablet', dosesPerDay, instruction, verified: true,
});

describe('comparePrescriptions', () => {
  it('matches by active ingredient and lists changed, added, no longer listed and same, with what changed', () => {
    const earlier = [line(0, 'Amlodipine 5 mg', 'amlodipine', 5, 1, '1-0-0'), line(1, 'Telmisartan 40 mg', 'telmisartan', 40, 1, '1-0-0'), line(2, 'Atorvastatin 10 mg', 'atorvastatin', 10, 1, '0-0-1')];
    const later = [line(0, 'Amlodac 10', 'amlodipine', 10, 1, '1-0-0'), line(1, 'Telmisartan 40 mg', 'telmisartan', 40, 1, '1-0-0'), line(2, 'Rosuvastatin 10 mg', 'rosuvastatin', 10, 1, '0-0-1')];
    const result = comparePrescriptions(earlier, later);
    expect(result.map((c) => [c.change, c.earlier?.productName ?? null, c.later?.productName ?? null])).toEqual([
      ['changed', 'Amlodipine 5 mg', 'Amlodac 10'],
      ['added', null, 'Rosuvastatin 10 mg'],
      ['removed', 'Atorvastatin 10 mg', null],
      ['same', 'Telmisartan 40 mg', 'Telmisartan 40 mg'],
    ]);
    expect(result[0].differences).toEqual(['Strength: 5 mg → 10 mg']);
    expect(compareSummary(result)).toBe('1 changed, 1 added, 1 no longer listed, 1 the same.');
    expect(lineDiff(line(0, 'X', 'x', 1, 1, '1-0-0'), line(0, 'X', 'x', 1, 2, '1-0-1'))).toEqual(['How often: 1 a day → 2 a day', 'Instruction: 1-0-0 → 1-0-1']);
    // No ingredient read: matched by the first word of the name.
    expect(lineKey(line(0, 'Shelcal 500', '', 0, 1))).toBe('name:shelcal');
  });

  it('finds the same doctor’s previous prescription by date on the document', () => {
    const docs = sampleCase.documents as unknown as DocumentRecord[];
    const latest = docs.find((d) => d.id === IDS.documents.raoLatest)!;
    expect(previousPrescription(latest, docs)?.id).toBe(IDS.documents.raoPrevious);
    expect(previousPrescription(docs.find((d) => d.id === IDS.documents.menon)!, docs)).toBeNull();
  });
});

function linesByDocument(lines: readonly PrescriptionLine[]): Record<string, PrescriptionLine[]> {
  const out: Record<string, PrescriptionLine[]> = {};
  for (const l of lines) (out[l.documentId] ??= []).push(l);
  return out;
}

function lineDiff(a: PrescriptionLine, b: PrescriptionLine) {
  return comparePrescriptions([a], [b])[0].differences;
}

describe('buildJourney', () => {
  it('puts records, medicine changes, typed results and the visit in one chronology, and the undated apart', () => {
    const { months, undated } = buildJourney({
      documents: sampleCase.documents as unknown as DocumentRecord[], events: sampleCase.routineEvents as never, labs: sampleLabResults,
      snapshots: [], visit: sampleCase.visits[0] as never, prescribers: sampleCase.prescribers as never,
    });
    expect(months[0].label).toBe('November 2026');
    expect(months[0].items.map((x) => x.title)).toContain('Visit with Dr. Kavita Rao');
    expect(months[0].items.map((x) => x.title)).toContain('Lipid profile');
    expect(months.map((m) => m.key)).toEqual([...months.map((m) => m.key)].sort().reverse());
    const typed = months.flatMap((m) => m.items).filter((x) => x.kind === 'result');
    expect(typed.find((x) => x.date === '2026-04-20')!.detail).toBe('HDL cholesterol 44 mg/dL, LDL cholesterol 128 mg/dL, Total cholesterol 205 mg/dL, Triglycerides 162 mg/dL');
    expect(undated.map((x) => x.title)).toEqual(['HbA1c report']);
    expect(undated[0].detail).toContain('no date on the document; added 12 Nov 2026 from email');
  });
});

describe('findConflicts', () => {
  const med = (id: string, productName: string, name: string, strength: number, status: RoutineMedicine['status'] = 'taking') =>
    ({ id, productName, ingredients: [{ name, strength, unit: 'mg' }], status, dosesPerDay: 1 }) as RoutineMedicine;
  const doc = (id: string, patch: Partial<DocumentRecord>) =>
    ({ id, kind: 'prescription', title: 'Prescription', clinicalDate: '2026-10-01', prescriberId: null, testNames: [], sha256: id, addedAt: '2026-10-01T10:00:00Z', ...patch }) as DocumentRecord;
  const lab = (id: string, value: number, patch: Partial<LabResult> = {}) =>
    ({ id, analyte: 'LDL cholesterol', analyteKey: 'ldl_cholesterol', value, unit: 'mg/dL', takenOn: '2026-11-12', status: 'checked', documentId: null, ...patch }) as LabResult;
  const prescribers = [{ id: 'p1', name: 'Dr. A' }, { id: 'p2', name: 'Dr. B' }];

  it('finds the same medicine listed twice with different strengths, but not two brands of one ingredient', () => {
    const conflicts = findConflicts({
      routine: [med('a', 'Amlodipine 5 mg', 'amlodipine', 5), med('b', 'Amlodipine 10 mg', 'amlodipine', 10, 'uncertain'), med('c', 'Dolo 650', 'paracetamol', 650), med('d', 'Crocin 500', 'paracetamol', 500), med('e', 'Amlodipine 2.5 mg', 'amlodipine', 2.5, 'stopped')],
      documents: [], lines: {}, labs: [], prescribers,
    });
    expect(conflicts.map((c) => c.title)).toEqual(['Amlodipine 5 mg and Amlodipine 10 mg are both listed as current']);
    expect(conflicts[0].sources.map((s) => s.to)).toEqual(['/passport/medicines/a', '/passport/medicines/b']);
  });

  it('finds a medicine written differently on two doctors’ latest prescriptions', () => {
    const conflicts = findConflicts({
      routine: [], prescribers, labs: [],
      documents: [doc('x', { prescriberId: 'p1' }), doc('old', { prescriberId: 'p2', clinicalDate: '2025-01-01' }), doc('y', { prescriberId: 'p2', clinicalDate: '2026-09-01' })],
      lines: { x: [line(0, 'Metformin 500 mg', 'metformin', 500, 2)], y: [line(0, 'Glycomet 500', 'metformin', 500, 1)], old: [line(0, 'Metformin 1000', 'metformin', 1000, 2)] },
    });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].detail).toBe('Dr. A (1 Oct 2026) and Dr. B (1 Sep 2026): How often: 2 a day → 1 a day. Please verify with the prescribers.');
  });

  it('finds two values for one test on one day, and a report that may be in the records twice', () => {
    const conflicts = findConflicts({
      routine: [], lines: {}, prescribers,
      labs: [lab('1', 112, { documentId: 'r1' }), lab('2', 121), lab('3', 140, { status: 'read' }), lab('4', 112, { takenOn: '2026-10-01' })],
      documents: [doc('r1', { kind: 'lab_report', title: 'Lipid profile', testNames: ['Lipid profile'], clinicalDate: '2026-11-12' }), doc('r2', { kind: 'lab_report', title: 'Lipid Profile', clinicalDate: '2026-11-12' }), doc('r3', { kind: 'lab_report', title: 'Lipid profile', sha256: 'r1', id: 'r3', clinicalDate: '2026-11-12' } as never)],
    });
    expect(conflicts.map((c) => c.kind)).toEqual(['results', 'records', 'records']);
    expect(conflicts[0].title).toBe('Two different LDL cholesterol results on 12 Nov 2026');
    expect(conflicts[0].detail).toBe('112 mg/dL and 121 mg/dL are both recorded. Check them against the reports.');
    expect(conflicts[0].sources.map((s) => s.to)).toEqual(['/records/r1#results', '/passport/results']);
  });

  it('finds nothing in the sample case', () => {
    expect(findConflicts({
      routine: sampleCase.routine as never, documents: sampleCase.documents as never, labs: sampleLabResults,
      lines: linesByDocument(sampleCase.prescriptionLines), prescribers: sampleCase.prescribers as never,
    })).toEqual([]);
  });
});

describe('baseline', () => {
  it('compares the latest result with the patient’s own earlier results, descriptively', () => {
    const hba1c = buildSeries(sampleLabResults.filter((r) => r.profileId === IDS.ramesh)).find((s) => s.analyte === 'HbA1c')!;
    const b = baselineOf(hba1c)!;
    expect([b.count, b.mean, b.min, b.max]).toEqual([2, 7.75, 7.6, 7.9]);
    expect(baselineText(hba1c)).toBe('Compared with 2 earlier results (average 7.75 %, from 7.6 to 7.9): 0.45 % lower, 2.1 times their usual spread.');
    const ldl = buildSeries(sampleLabResults).find((s) => s.analyte === 'LDL cholesterol')!;
    expect(baselineText(ldl)).toBe('Too few earlier results to compare with (2 are needed).');
    const flat = { unit: 'mg/dL', points: [{ value: 10 }, { value: 10 }, { value: 12 }] } as never;
    expect(baselineText(flat)).toBe('Compared with 2 earlier results (average 10 mg/dL, all 10): 2 mg/dL higher.');
  });
});

describe('glossary', () => {
  it('finds the terms on a record, matching short abbreviations by case', () => {
    expect(termsIn(['Lipid profile', 'Tab. Amlodipine 10 mg', '1-0-0']).map((e) => e.term)).toEqual(['1-0-0', 'Tab.', 'Lipid profile', 'mg']);
    expect(termsIn(['The patient is od']).map((e) => e.term)).toEqual([]);
    expect(termsIn(['HbA1c report']).map((e) => e.term)).toEqual(['HbA1c']);
    expect(searchGlossary('three times').map((e) => e.term)).toEqual(['TDS']);
    expect(searchGlossary('')).toHaveLength(searchGlossary('').length);
  });
});
