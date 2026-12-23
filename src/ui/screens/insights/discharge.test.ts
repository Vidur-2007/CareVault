// Discharge mode: the list before admission rebuilt from its history, and the three lists matched.
import { describe, expect, it } from 'vitest';
import type { RoutineEvent, RoutineMedicine } from '../../../contract/types';
import { dischargeRows, dischargeSummary, listAsOf, type MedicineLine } from './discharge';

const entry = (id: string, productName: string, name: string, strength: number, over: Partial<RoutineMedicine> = {}): RoutineMedicine => ({
  id, profileId: 'p', productName, ingredients: [{ name, strength, unit: 'mg' }], form: 'tablet', dosesPerDay: 1, instruction: '1 tablet, morning',
  status: 'taking', source: 'caregiver_reported', prescriberId: null, sourceDocumentId: null, replacedByMedicineId: null, lastConfirmedAt: null,
  legacyStatus: null, legacyReviewPending: false, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over,
});
let seq = 0;
const event = (medicineId: string, type: RoutineEvent['type'], at: string, before: RoutineMedicine | null, after: RoutineMedicine | null): RoutineEvent =>
  ({ id: `e${(seq += 1)}`, profileId: 'p', medicineId, type, at, documentId: null, proposalId: null, before, after, undoesEventId: null, detail: '', seq });
const line = (productName: string, name: string, strength: number, over: Partial<MedicineLine> = {}): MedicineLine =>
  ({ productName, ingredients: [{ name, strength, unit: 'mg' }], form: 'tablet', dosesPerDay: 1, instruction: '1 tablet, morning', ...over });

describe('the list before admission', () => {
  it('is the list as its history recorded it at the cutoff, not as it is now', () => {
    const telma40 = entry('t', 'Telma 40', 'telmisartan', 40);
    const telma80 = { ...telma40, productName: 'Telma 80', ingredients: [{ name: 'telmisartan', strength: 80, unit: 'mg' as const }] };
    const pan = entry('p', 'Pan 40', 'pantoprazole', 40);
    const amlo = entry('a', 'Amlong 5', 'amlodipine', 5);
    const events = [
      event('t', 'added', '2026-03-01T09:00:00Z', null, telma40),
      event('a', 'added', '2026-03-01T09:00:00Z', null, amlo),
      // After the summary was added: the dose changed, a medicine started, another stopped.
      event('t', 'changed', '2026-11-12T10:00:00Z', telma40, telma80),
      event('p', 'added', '2026-11-12T10:00:00Z', null, pan),
      event('a', 'stopped', '2026-11-12T10:00:00Z', amlo, { ...amlo, status: 'stopped' }),
    ];
    const now = [telma80, pan, { ...amlo, status: 'stopped' as const }];
    expect(listAsOf(now, events, '2026-11-11T08:00:00Z').map((m) => m.productName)).toEqual(['Amlong 5', 'Telma 40']);
    expect(listAsOf(now, events, '2026-12-01T00:00:00Z').map((m) => m.productName)).toEqual(['Pan 40', 'Telma 80']);
  });
  it('leaves out stopped and not-started entries, keeps not-confirmed ones, and counts an entry with no history as it is', () => {
    const a = entry('a', 'A', 'atorvastatin', 10, { status: 'uncertain' });
    const b = entry('b', 'B', 'aspirin', 75, { status: 'not_started' });
    const c = entry('c', 'C', 'metformin', 500, { createdAt: '2026-12-05T00:00:00Z' });
    expect(listAsOf([a, b, c], [], '2026-12-01T00:00:00Z').map((m) => m.id)).toEqual(['a']);
  });
});

describe('the three lists', () => {
  it('started, stopped, changed and the same, matched by ingredient, with what differs', () => {
    const rows = dischargeRows(
      [line('Telma 40', 'telmisartan', 40), line('Amlong 5', 'amlodipine', 5), line('Glycomet 500', 'metformin', 500)],
      [line('Inj. Pantop 40', 'pantoprazole', 40), line('Amlong 5', 'amlodipine', 5)],
      [line('Telmikind 80', 'telmisartan', 80), line('Glycomet 500', 'metformin', 500), line('Ecosprin 75', 'aspirin', 75)],
    );
    expect(rows.map((r) => [r.change, (r.after ?? r.before ?? r.hospital)!.productName])).toEqual([
      ['started', 'Ecosprin 75'], ['stopped', 'Amlong 5'], ['changed', 'Telmikind 80'], ['same', 'Glycomet 500'], ['hospital_only', 'Inj. Pantop 40'],
    ]);
    expect(rows[2].differences).toEqual(['Strength: 40 mg → 80 mg']);
    expect(rows[1].hospital?.productName).toBe('Amlong 5');
    expect(dischargeSummary(rows)).toBe('1 started, 1 stopped, 1 changed, 1 the same, 1 given in hospital only.');
  });
  it('keeps two products with the same ingredient', () => {
    const rows = dischargeRows([line('Dolo 650', 'paracetamol', 650), line('Crocin 500', 'paracetamol', 500)], [], [line('Dolo 650', 'paracetamol', 650)]);
    expect(rows.map((r) => r.change)).toEqual(['stopped', 'same']);
    expect(dischargeSummary([])).toBe('None of the lists has any medicine.');
  });
});
