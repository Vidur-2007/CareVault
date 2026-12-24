import { describe, expect, it } from 'vitest';
import type { DoseLog, RoutineMedicine } from '../../contract/types';
import { scheduleSpeech } from './scheduleSpeech';

const med = (id: string, productName: string, instruction = ''): RoutineMedicine => ({ id, productName, instruction } as RoutineMedicine);
const log = (medicineId: string, slot: DoseLog['slot'], status: DoseLog['status']): DoseLog =>
  ({ id: `${medicineId}-${slot}-${status}`, profileId: 'p', medicineId, day: '2026-11-14', slot, status, recordedAt: '2026-11-14T08:00:00Z' });

const metformin = med('m1', 'Metformin 500 mg', '1 tablet after breakfast');
const amlodipine = med('m2', 'Amlodipine 5 mg', 'once daily');
const paracetamol = med('m3', 'Paracetamol 650 mg');
const vitamin = med('m4', 'Vitamin D3');

describe('scheduleSpeech', () => {
  it('says each time, then each medicine with its amount, then as-needed and unset ones', () => {
    expect(scheduleSpeech("Today's medicines.", {
      slots: [{ slot: 'after_breakfast', medicines: [metformin, amlodipine] }, { slot: 'bedtime', medicines: [metformin] }],
      asNeeded: [paracetamol],
      unset: [vitamin],
    })).toEqual([
      "Today's medicines.",
      'After breakfast.', 'Metformin 500 mg, 1 tablet.', 'Amlodipine 5 mg.',
      'Bedtime.', 'Metformin 500 mg, 1 tablet.',
      'Only when needed: Paracetamol 650 mg.',
      'Time not set: Vitamin D3.',
    ]);
  });

  it('with logs, says what was logged for each dose', () => {
    const logs = [log('m1', 'after_breakfast', 'late'), log('m3', 'as_needed', 'taken'), log('m3', 'as_needed', 'taken')];
    expect(scheduleSpeech('Today.', { slots: [{ slot: 'after_breakfast', medicines: [metformin, amlodipine] }], asNeeded: [paracetamol], unset: [] }, logs)).toEqual([
      'Today.', 'After breakfast.', 'Metformin 500 mg, 1 tablet, taken late.', 'Amlodipine 5 mg, not logged yet.',
      'Only when needed: Paracetamol 650 mg: taken 2 times.',
    ]);
  });

  it('when asked, says which times are only suggested, logged or not; otherwise it says nothing of it', () => {
    const suggested = { ...med('m5', 'Dolo 650', '1 tablet, three times a day'), schedule: { slots: ['after_breakfast'], days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], asNeeded: false, confirmed: false } } as RoutineMedicine;
    const confirmed = { ...metformin, schedule: { ...suggested.schedule!, confirmed: true } } as RoutineMedicine;
    const day = { slots: [{ slot: 'after_breakfast' as const, medicines: [confirmed, suggested] }], asNeeded: [], unset: [] };
    expect(scheduleSpeech('Today.', day, [log('m5', 'after_breakfast', 'taken')], { suggested: true })).toEqual([
      'Today.', 'After breakfast.', 'Metformin 500 mg, 1 tablet, not logged yet.', 'Dolo 650, 1 tablet, suggested time, taken.',
    ]);
    expect(scheduleSpeech('Today.', day, [], { suggested: true })).toContain('Dolo 650, 1 tablet, suggested time, not logged yet.');
    expect(scheduleSpeech('Today.', day)).toEqual(['Today.', 'After breakfast.', 'Metformin 500 mg, 1 tablet.', 'Dolo 650, 1 tablet.']);
  });

  it('says when nothing is listed or nothing is at a set time', () => {
    expect(scheduleSpeech('Today.', { slots: [], asNeeded: [], unset: [] })).toEqual(['Today.', 'No medicines listed.']);
    expect(scheduleSpeech('Today.', { slots: [], asNeeded: [paracetamol, vitamin], unset: [] })).toEqual([
      'Today.', 'None at set times.', 'Only when needed: Paracetamol 650 mg and Vitamin D3.',
    ]);
  });
});
