import { describe, expect, it } from 'vitest';
import { samplePrescribers } from '../../../contract/fixtures/sampleCase';
import type { ExtractedLine, FieldEvidence } from '../../../contract/types';
import { lineReviewed } from '../../../contract/review';
import {
  carryDecisions, checkCounts, checkRows, editRow, groupFields, isPack, lineCheck, lineChecks, linesWithChecks, matchPrescriber, lineTitle, needsCheck, parseCorrection, rowPrinted, rowText,
} from './checkText';

function ev(field: FieldEvidence['field'], status: FieldEvidence['status'], value: string | null, extra: Partial<FieldEvidence> = {}): FieldEvidence {
  return {
    id: `${field}-${extra.lineIndex ?? 0}-${status}`, profileId: 'p', documentId: 'd', field, lineIndex: 0, ingredientIndex: field === 'strength' || field === 'unit' || field === 'ingredient' ? 0 : null,
    page: 1, raw: value, value, status, reasons: [], source: 'ocr', confidence: null, region: null, reviewedAt: null, ...extra,
  };
}

const aspirin: ExtractedLine = {
  lineIndex: 0, productName: 'Aspirin 7? mg', ingredients: [{ name: 'aspirin', strength: 0, unit: 'mg' }], form: 'tablet',
  dosesPerDay: 1, instruction: '1 tablet, afternoon', warnings: ['Strength could not be read: "7? mg"'],
};

describe('check helpers', () => {
  const read = [
    ev('medicine_name', 'extracted', 'Aspirin 7? mg'), ev('ingredient', 'extracted', 'aspirin'),
    ev('strength', 'needs_verification', null, { raw: '7? mg' }), ev('unit', 'extracted', 'mg'),
    ev('frequency', 'extracted', '1', { raw: '0-1-0' }), ev('instruction', 'extracted', '1 tablet, afternoon'),
  ];

  it('makes one row per thing a person compares, in their words, with what is printed beside it', () => {
    const rows = checkRows(read);
    expect(rows.map((r) => r.label)).toEqual(['Name', 'Contains', 'How it is taken']);
    expect(rows.map((r) => rowText(r, {}))).toEqual(['Aspirin 7? mg', 'Aspirin, strength not clear', '1 tablet, afternoon (once a day)']);
    expect(rows.map(rowPrinted)).toEqual([null, '7? mg', '0-1-0']);
    const strength = read[2];
    const decisions = { [strength.id]: { action: 'correct' as const, value: '75' } };
    expect(rowText(rows[1], decisions)).toBe('Aspirin 75 mg');
    expect(lineTitle(0, read, decisions)).toBe('Aspirin 75 mg');
  });

  it('an edited row confirms what was left as it was, and an emptied ingredient stays unknown', () => {
    const contains = checkRows(read)[1];
    const [name, strength, unit] = contains.fields;
    expect(editRow(contains, { [name.id]: 'aspirin', [strength.id]: '75', [unit.id]: 'mg' }, '2026-11-14')).toEqual({
      decisions: { [name.id]: { action: 'confirm' }, [strength.id]: { action: 'correct', value: '75' }, [unit.id]: { action: 'confirm' } },
    });
    expect(editRow(contains, { [name.id]: '', [strength.id]: '75', [unit.id]: 'mg' }, '2026-11-14')).toMatchObject({ decisions: { [name.id]: { action: 'leave_unknown' } } });
    expect(editRow(contains, { [name.id]: 'aspirin', [strength.id]: '', [unit.id]: 'mg' }, '2026-11-14')).toMatchObject({ error: { id: strength.id } });
  });

  it('parses corrections per field', () => {
    expect(parseCorrection('strength', ' 7,5 ', '2026-11-14')).toEqual({ value: '7.5' });
    expect(parseCorrection('strength', 'abc', '2026-11-14')).toHaveProperty('error');
    expect(parseCorrection('frequency', '0', '2026-11-14')).toHaveProperty('error');
    expect(parseCorrection('document_date', '2026-12-01', '2026-11-14')).toEqual({ error: 'The date on the document cannot be in the future.' });
    expect(parseCorrection('ingredient', 'Aspirin', '2026-11-14')).toEqual({ value: 'aspirin' });
    expect(parseCorrection('unit', 'kg', '2026-11-14')).toHaveProperty('error');
  });

  it('applies corrections to the lines, including the strength inside the name', () => {
    const corrected = ev('strength', 'user_corrected', '75', { raw: '7? mg' });
    const [line] = linesWithChecks([aspirin], [corrected, ev('frequency', 'user_corrected', '2')]);
    expect(line).toMatchObject({ productName: 'Aspirin 75 mg', ingredients: [{ name: 'aspirin', strength: 75, unit: 'mg' }], dosesPerDay: 2, warnings: [] });
    // Unknown leaves the line as read.
    expect(linesWithChecks([aspirin], [ev('strength', 'unknown', null, { raw: '7? mg' })])[0].productName).toBe('Aspirin 7? mg');
  });

  it('carries decisions to a retaken photo', () => {
    const earlier = [
      ev('strength', 'user_corrected', '500'),
      ev('unit', 'user_confirmed', 'mg'),
      ev('ingredient', 'user_confirmed', 'paracetamol'),
      ev('medicine_name', 'unknown', null),
    ];
    const fresh = [
      ev('strength', 'needs_verification', '650', { id: 'n1' }),
      ev('unit', 'needs_verification', 'mg', { id: 'n2' }),
      ev('ingredient', 'extracted', 'paracetamal', { id: 'n3' }),
      ev('medicine_name', 'extracted', 'Dolo 650', { id: 'n4' }),
      ev('instruction', 'extracted', '1 tablet', { id: 'n5' }),
    ];
    expect(carryDecisions(earlier, fresh)).toEqual([
      { evidenceId: 'n1', action: 'correct', value: '500' },
      { evidenceId: 'n2', action: 'confirm' },
      { evidenceId: 'n4', action: 'leave_unknown' },
    ]);
  });

  it('groups document fields first, and knows a pack and a flagged record', () => {
    const fields = [ev('strength', 'needs_verification', null, { lineIndex: 1 }), ev('document_date', 'extracted', '2026-11-13', { lineIndex: null })];
    expect(groupFields(fields).map((g) => g.lineIndex)).toEqual([null, 1]);
    expect(needsCheck(fields)).toBe(true);
    // A medicine nobody compared with the paper still has to be checked, however clearly it was read.
    expect(needsCheck([ev('unit', 'extracted', 'mg')])).toBe(true);
    expect(needsCheck([ev('unit', 'user_confirmed', 'mg')])).toBe(false);
    expect(needsCheck([ev('document_date', 'extracted', '2026-11-13', { lineIndex: null })])).toBe(false);
    expect(isPack('medicine_pack', [aspirin])).toBe(true);
    // An 'other' record is no longer guessed to be a pack.
    expect(isPack('other', [aspirin])).toBe(false);
    expect(isPack('prescription', [aspirin])).toBe(false);
  });

  it('matches a doctor read on a document by surname', () => {
    expect(matchPrescriber('Dr. K. Rao', samplePrescribers)?.name).toBe('Dr. Kavita Rao');
    expect(matchPrescriber('Dr. Iqbal', samplePrescribers)).toBeNull();
    expect(matchPrescriber(null, samplePrescribers)).toBeNull();
  });
});

describe('checked and kept as unknown are counted apart', () => {
  const line = (i: number, strength: FieldEvidence['status']) => [
    ev('medicine_name', 'user_confirmed', 'Aspirin', { lineIndex: i, id: `n${i}` }),
    ev('ingredient', 'user_confirmed', 'aspirin', { lineIndex: i, id: `i${i}` }),
    ev('strength', strength, strength === 'unknown' ? null : '75', { lineIndex: i, id: `s${i}` }),
    ev('unit', 'user_confirmed', 'mg', { lineIndex: i, id: `u${i}` }),
  ];

  it('an answered but unknown strength stays unknown, never checked', () => {
    expect(lineCheck(line(0, 'user_confirmed'))).toEqual({ state: 'checked' });
    expect(lineCheck(line(0, 'unknown'))).toEqual({ state: 'unknown', what: 'strength' });
    expect(lineCheck(line(0, 'needs_verification'))).toEqual({ state: 'waiting' });
    // The answers on screen count before they are saved.
    expect(lineCheck(line(0, 'needs_verification'), { s0: { action: 'leave_unknown' } })).toEqual({ state: 'unknown', what: 'strength' });
    expect(lineCheck(line(0, 'needs_verification'), { s0: { action: 'correct', value: '75' } })).toEqual({ state: 'checked' });
    // An ingredient left unknown is reviewed (the medicine keeps its printed name), as lineReviewed says.
    const noIngredient = line(0, 'user_confirmed').map((e) => (e.field === 'ingredient' ? { ...e, status: 'unknown' as const, value: null } : e));
    expect(lineCheck(noIngredient)).toEqual({ state: 'checked' });
    expect(lineReviewed(noIngredient, 0)).toBe(true);
    // More than one kind of value kept as unknown.
    const both = line(0, 'unknown').map((e) => (e.field === 'medicine_name' ? { ...e, status: 'unknown' as const, value: null } : e));
    expect(lineCheck(both)).toEqual({ state: 'unknown', what: 'other' });
  });

  it('says "3 checked · 1 strength unknown", and agrees with lineReviewed once saved', () => {
    const fields = [...line(0, 'user_confirmed'), ...line(1, 'user_corrected'), ...line(2, 'user_confirmed'), ...line(3, 'unknown')];
    const checks = lineChecks([0, 1, 2, 3, 4].map((lineIndex) => ({ lineIndex })), fields);
    expect(checks.has(4)).toBe(false); // nothing to check on it
    expect(checkCounts([...checks.values()]).map((c) => c.label)).toEqual(['3 checked', '1 strength unknown']);
    for (const [i, c] of checks) expect(c.state === 'checked').toBe(lineReviewed(fields, i));
    expect(checkCounts([{ state: 'waiting' }, { state: 'unknown', what: 'strength' }, { state: 'unknown', what: 'strength' }, { state: 'unknown', what: 'name' }]).map((c) => c.label))
      .toEqual(['2 strengths unknown', '1 name unknown', '1 not checked yet']);
    expect(checkCounts([])).toEqual([]);
  });
});
