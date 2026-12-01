// Comparing two lines for the same medicine, and saying what changed in words.
import { describe, expect, it } from 'vitest';
import type { Ingredient } from '../../contract/types';
import { describeChange, linesIdentical, strengthDiffers, type ComparableLine } from './diff';

const mg = (name: string, strength: number, unit: Ingredient['unit'] = 'mg'): Ingredient[] => [{ name, strength, unit }];
const line = (over: Partial<ComparableLine> = {}): ComparableLine => ({ ingredients: mg('telmisartan', 40), dosesPerDay: 1, form: 'tablet', instruction: '1 tablet, morning', ...over });

describe('comparing lines', () => {
  it('the same amounts in any unit, case and spacing in the instruction do not matter', () => {
    expect(linesIdentical(line(), line({ ingredients: mg('Telmisartan', 0.04, 'g'), instruction: ' 1 Tablet,  morning ' }))).toBe(true);
    expect(strengthDiffers(line(), line({ ingredients: mg('telmisartan', 80) }))).toBe(true);
  });

  it('says what changed, in the order strength, doses, form, else the instruction', () => {
    expect(describeChange(line(), line({ ingredients: mg('telmisartan', 80) }))).toBe('40 mg to 80 mg');
    expect(describeChange(line(), line({ dosesPerDay: 2 }))).toBe('1 a day to 2 a day');
    expect(describeChange(line({ dosesPerDay: null }), line())).toBe('not stated to 1 a day');
    expect(describeChange(line(), line({ form: 'capsule' }))).toBe('tablet to capsule');
    expect(describeChange(line(), line({ ingredients: mg('telmisartan', 80), dosesPerDay: 2 }))).toBe('40 mg to 80 mg, 1 a day to 2 a day');
    expect(describeChange(line(), line({ instruction: '1 tablet, night' }))).toBe('"1 tablet, morning" to "1 tablet, night"');
  });
});
