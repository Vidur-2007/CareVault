// The bundled medicine list: the medicines testers looked for are there, every entry is well formed,
// and the allergy and duplicate checks work from it without ingredients typed by hand.
import { describe, expect, it } from 'vitest';
import { allergyMatches } from '../../contract/allergy';
import { normalizeIngredientName } from '../rules/normalize';
import { DRUG_TABLE, lookupProduct, normalizeProductName, searchProducts } from './lookup';

const ingredientsOf = (name: string) => lookupProduct(name)?.entry.ingredients.map((i) => [i.name, i.strength, i.unit]);

describe('the medicine list', () => {
  it('is several hundred products, with warfarin, insulin and sulfamethoxazole', () => {
    expect(DRUG_TABLE.length).toBeGreaterThan(800);
    expect(new Set(DRUG_TABLE.flatMap((p) => p.ingredients.map((i) => i.name))).size).toBeGreaterThan(250);
    expect(ingredientsOf('Warfarin 5 mg')).toEqual([['warfarin', 5, 'mg']]);
    expect(ingredientsOf('Insulin glargine 100 IU/mL')).toEqual([['insulin glargine', 100, 'IU']]);
    expect(ingredientsOf('Septran')).toEqual([['sulfamethoxazole', 400, 'mg'], ['trimethoprim', 80, 'mg']]);
    expect(ingredientsOf('Sepmax DS')).toEqual([['sulfamethoxazole', 800, 'mg'], ['trimethoprim', 160, 'mg']]);
    expect(ingredientsOf('Co-trimoxazole DS 800 mg + 160 mg')).toEqual([['sulfamethoxazole', 800, 'mg'], ['trimethoprim', 160, 'mg']]);
    expect(searchProducts('warfarin').map((p) => p.productName)).toEqual(expect.arrayContaining(['Warfarin 1 mg', 'Warfarin 5 mg']));
    expect(searchProducts('insulin').length).toBeGreaterThanOrEqual(4);
  });

  it('has common Indian brands with their makers\' compositions', () => {
    expect(ingredientsOf('Nexito 10')).toEqual([['escitalopram', 10, 'mg']]);
    expect(ingredientsOf('Encorate 500')).toEqual([['valproate', 500, 'mg']]);
    expect(ingredientsOf('Rozavel A 10/150')).toEqual([['rosuvastatin', 10, 'mg'], ['aspirin', 150, 'mg']]);
    expect(lookupProduct('Nexito 10')?.entry).toMatchObject({ source: 'sun', evidence: 'manufacturer' });
  });

  it('every entry is well formed: normalized ingredient names, positive strengths, unique names', () => {
    const names = new Set<string>();
    const unnormalized = DRUG_TABLE.flatMap((p) => p.ingredients.filter((i) => normalizeIngredientName(i.name) !== i.name).map((i) => `${p.productName}: ${i.name}`));
    expect(unnormalized).toEqual([]);
    for (const p of DRUG_TABLE) {
      expect(p.ingredients.length, p.productName).toBeGreaterThan(0);
      for (const i of p.ingredients) {
        expect(i.strength, p.productName).toBeGreaterThan(0);
        expect(['mg', 'mcg', 'g', 'ml', 'IU']).toContain(i.unit);
      }
      // One name never stands for two entries.
      const own = new Set([p.productName, ...p.aliases].map(normalizeProductName));
      for (const key of own) expect(names.has(key), key).toBe(false);
      for (const key of own) names.add(key);
    }
  });

  it('a sulfa allergy is caught on a brand picked from the list, with no ingredients typed', () => {
    for (const name of ['Septran', 'Sepmax DS', 'Co-trimoxazole 400 mg + 80 mg', 'Sulfasalazine 500 mg']) {
      const entry = lookupProduct(name)!.entry;
      expect(allergyMatches(entry, ['Sulfa drugs: rash']).length, name).toBeGreaterThan(0);
    }
    expect(allergyMatches(lookupProduct('Warfarin 5 mg')!.entry, ['Sulfa drugs: rash'])).toEqual([]);
  });
});
