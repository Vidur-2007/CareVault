import { describe, expect, it } from 'vitest';
import type { ProposalRow } from '../../../contract/types';
import { pendingText } from './prescriptionCalendar';

const ing = (strength: number) => [{ name: 'telmisartan', strength, unit: 'mg' as const }];

function row(kind: ProposalRow['kind'], extra: Partial<ProposalRow> = {}): ProposalRow {
  return {
    id: 'r', kind, line: null, medicine: null, asked: true, blockedByVerification: false, choices: [], decision: null, decidedAt: null, note: '', ...extra,
  };
}

const line = (productName: string, strength: number) => ({
  id: 'l', documentId: 'd', lineIndex: 3, productName, ingredients: ing(strength), form: 'tablet' as const, dosesPerDay: 1, instruction: '1 tablet, morning', verified: true,
});
const medicine = (productName: string, strength: number) => ({
  id: 'm', profileId: 'p', productName, ingredients: ing(strength), form: 'tablet' as const, dosesPerDay: 1, instruction: '1 tablet, morning', status: 'taking' as const,
  source: 'from_prescription' as const, prescriberId: null, sourceDocumentId: null, replacedByMedicineId: null, lastConfirmedAt: null, legacyStatus: null,
  legacyReviewPending: false, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
});

describe('the changes that wait at Done', () => {
  it('names a strength change with both strengths', () => {
    expect(pendingText(row('changed', { line: line('Telmisartan 80 mg', 80), medicine: medicine('Telmisartan 40 mg', 40) }), { state: 'checked' }))
      .toBe('Telmisartan: 40 mg on the list, 80 mg on this prescription.');
    expect(pendingText(row('changed', { line: line('Telmisartan 40 mg', 40), medicine: medicine('Telmisartan 40 mg', 40) }), { state: 'checked' }))
      .toBe('Telmisartan: different instructions on this prescription.');
  });

  it('says what is unknown on a line that is not checked, and that it stays off the calendar', () => {
    const blocked = row('new', { line: { ...line('Aspirin 7? mg', 0), verified: false }, blockedByVerification: true });
    expect(pendingText(blocked, { state: 'unknown', what: 'strength' })).toBe('Aspirin: strength unknown. It stays off the medicine list and the calendar until it is checked.');
    expect(pendingText(blocked, { state: 'waiting' })).toBe('Aspirin: not checked yet. It stays off the medicine list and the calendar until it is checked.');
  });

  it('names the other rows', () => {
    expect(pendingText(row('not_mentioned', { medicine: medicine('Atorvastatin 10 mg', 10) }), undefined)).toBe('Atorvastatin: on the list, not on this prescription.');
    expect(pendingText(row('new', { line: line('Amlodipine 5 mg', 5) }), { state: 'checked' })).toBe('Amlodipine: new on this prescription.');
  });
});
