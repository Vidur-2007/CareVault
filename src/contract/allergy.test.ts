import { describe, expect, it } from 'vitest';
import { allergyMatches, allergyWarning, recordedAllergies } from './allergy';

const med = (productName: string, ...ingredients: string[]) => ({ productName, ingredients: ingredients.map((name) => ({ name })) });

describe('a medicine against the allergies on record', () => {
  it('finds sulfamethoxazole under a sulfa allergy', () => {
    const [m] = allergyMatches(med('Septran DS', 'sulfamethoxazole', 'trimethoprim'), ['Sulfa drugs: rash']);
    expect(m).toEqual({ allergy: 'Sulfa drugs: rash', ingredient: 'sulfamethoxazole', group: 'sulfa medicines' });
    expect(allergyWarning('Septran DS', m)).toBe('Septran DS contains sulfamethoxazole, one of the sulfa medicines. Recorded allergy: Sulfa drugs: rash.');
  });

  it('finds the substance named, and members of a group named by one of them', () => {
    expect(allergyMatches(med('Mox 500', 'amoxicillin'), ['Amoxicillin (hives)'])).toEqual([{ allergy: 'Amoxicillin (hives)', ingredient: 'amoxicillin', group: null }]);
    expect(allergyMatches(med('Augmentin 625', 'amoxicillin', 'clavulanic acid'), ['Penicillin: swelling'])[0]).toMatchObject({ ingredient: 'amoxicillin', group: 'penicillins' });
    expect(allergyMatches(med('Brufen 400', 'ibuprofen'), ['Aspirin – wheezing'])[0]).toMatchObject({ ingredient: 'ibuprofen', group: 'NSAID pain relievers' });
    expect(allergyMatches(med('Bactrim', 'sulfamethoxazole'), ['Co-trimoxazole'])[0]).toMatchObject({ group: 'sulfa medicines' });
  });

  it('uses the product name when its ingredients are not known', () => {
    const [m] = allergyMatches(med('Sulfamethoxazole 400'), ['Sulpha: rash']);
    expect(m).toMatchObject({ ingredient: 'Sulfamethoxazole 400', group: 'sulfa medicines' });
    expect(allergyWarning('Sulfamethoxazole 400', m)).toMatch(/^Sulfamethoxazole 400 may be one of the sulfa medicines\./);
  });

  it('finds nothing for unrelated medicines or allergies', () => {
    expect(allergyMatches(med('Dolo 650', 'paracetamol'), ['Sulfa drugs: rash', 'Peanuts', 'Dust'])).toEqual([]);
    expect(allergyMatches(med('Telma 40', 'telmisartan'), ['ACE inhibitors: cough'])).toEqual([]);
    expect(allergyMatches(med('Septran', 'sulfamethoxazole'), [])).toEqual([]);
  });

  it('reads only the allergies recorded, not "No known allergies" or other history', () => {
    expect(recordedAllergies([
      { kind: 'allergy', text: 'Sulfa drugs: rash', noneKnown: false },
      { kind: 'allergy', text: '', noneKnown: true },
      { kind: 'condition', text: 'Diabetes', noneKnown: false },
    ])).toEqual(['Sulfa drugs: rash']);
  });
});
