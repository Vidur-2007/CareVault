import { describe, expect, it } from 'vitest';
import { labelsSchema, percent, scorePhoto, strengthKey, totals } from './handwritingScore.ts';
import { checkHandwritingReply } from './readHandwriting.ts';

const f = (text: string | null, unsure = false) => ({ text, unsure });
const line = (name: string | null, strength: string | null, unsure: { name?: boolean; strength?: boolean } = {}) => ({
  rawText: `${name ?? '?'} ${strength ?? ''}`, name: f(name, unsure.name), strength: f(strength, unsure.strength),
  form: f(null), dosePattern: f(null), duration: f(null),
});
const reply = (...lines: ReturnType<typeof line>[]) => checkHandwritingReply({ documentDate: f(null), prescriberName: f(null), lines });

describe('scoring the handwriting reader', () => {
  it('counts right names and strengths, ignoring case, spaces and "5mg" against "5 mg"', () => {
    const s = scorePhoto('a.jpg', [{ name: 'Amlodipine', strength: '5 mg' }, { name: 'Septran DS', strength: null }],
      reply(line('AMLODIPINE', '5mg'), line('Septran-DS', null)));
    expect(s).toMatchObject({ lines: 2, namesRight: 2, strengths: 1, strengthsRight: 1, silentErrors: 0, blanks: 0, extraLines: 0 });
  });

  it('a wrong value counts as a silent error only when it was not marked unsure; a blank is never one', () => {
    const s = scorePhoto('b.jpg', [
      { name: 'Amlodipine', strength: '5 mg' },
      { name: 'Pantoprazole', strength: '40 mg' },
      { name: 'Thyronorm', strength: '50 mcg' },
    ], reply(
      line('Amlodipin', '5 mg'), // name wrong, not marked: silent
      line('Pantoprazole', '4 mg', { strength: true }), // strength wrong, marked unsure: not silent
      line('Thyronorm', '50 mg'), // mg for mcg, not marked: silent
    ));
    expect(s).toMatchObject({ namesRight: 2, strengthsRight: 1, silentErrors: 2, blanks: 0 });
    const blank = scorePhoto('c.jpg', [{ name: 'Pantoprazole', strength: '40 mg' }], reply(line('Pantoprazole', null)));
    expect(blank).toMatchObject({ namesRight: 1, strengthsRight: 0, silentErrors: 0, blanks: 1 });
  });

  it('a line not read is wrong and blank; a line read that is not on the paper is extra; order does not matter', () => {
    const s = scorePhoto('d.jpg', [{ name: 'Metformin', strength: '500 mg' }, { name: 'Amlodipine', strength: '5 mg' }],
      reply(line('Amlodipine', '5 mg'), line('Paracetamol', '650 mg')));
    expect(s).toMatchObject({ namesRight: 1, strengthsRight: 1, blanks: 2, extraLines: 1, silentErrors: 0 });
  });

  it('a strength the paper does not give, read without doubt, is a silent error', () => {
    expect(scorePhoto('e.jpg', [{ name: 'Septran DS' }], reply(line('Septran DS', '480 mg'))).silentErrors).toBe(1);
  });

  it('totals add up, and no lines means no percentage rather than a made-up one', () => {
    const a = scorePhoto('a.jpg', [{ name: 'Amlodipine', strength: '5 mg' }], reply(line('Amlodipine', '5 mg')));
    const t = totals([a, a], 1);
    expect(t).toMatchObject({ photos: 2, failed: 1, lines: 2, namesRight: 2, strengthsRight: 2 });
    expect(percent(0, 0)).toBe('n/a');
    expect(percent(1, 4)).toBe('25.0% (1 of 4)');
    expect(totals([], 0).lines).toBe(0);
  });

  it('reads strengths as a number and a unit, or not at all', () => {
    expect(strengthKey('0.50 mg')).toBe('0.5mg');
    expect(strengthKey('50 µg')).toBe('50mcg');
    expect(strengthKey('4O mg')).toBeNull();
    expect(strengthKey(null)).toBeNull();
  });

  it('labels must be in the documented form', () => {
    expect(labelsSchema.safeParse([{ file: 'a.jpg', lines: [{ name: 'Amlodipine', strength: '5 mg' }] }]).success).toBe(true);
    expect(labelsSchema.safeParse([{ file: 'a.jpg', lines: [{ name: 'Amlodipine', dose: '5 mg' }] }]).success).toBe(false);
  });
});
