// The drug reference: lookups, synonyms and the strength cross-check.
import { describe, expect, it } from 'vitest';
import { crossCheck, DRUG_TABLE, findProductsInText, isKnownIngredient, lookupProduct, normalizeProductName, searchProducts } from './lookup';

describe('drug reference', () => {
  it('has the sample case, about forty common products and five paracetamol combinations', () => {
    expect(DRUG_TABLE.length).toBeGreaterThanOrEqual(48);
    for (const name of ['Dolo 650', 'Crocin Advance 500', 'Amlodipine 5 mg', 'Rosuvastatin 10 mg', 'Metformin 500 mg', 'Pantoprazole 40 mg']) {
      expect(lookupProduct(name)?.score).toBe(1);
    }
    const combinations = DRUG_TABLE.filter((e) => e.ingredients.length > 1 && e.ingredients.some((i) => i.name === 'paracetamol'));
    expect(combinations.length).toBeGreaterThanOrEqual(5);
    expect(new Set(DRUG_TABLE.map((e) => normalizeProductName(e.productName))).size).toBe(DRUG_TABLE.length);
    for (const entry of DRUG_TABLE) {
      expect(entry.source).toBeTruthy();
      expect(entry.ingredients.length).toBeGreaterThan(0);
      for (const i of entry.ingredients) expect(i.strength).toBeGreaterThan(0);
    }
  });

  it('matches names whatever the case and punctuation, and by alias', () => {
    expect(lookupProduct('dolo-650')?.entry.productName).toBe('Dolo 650');
    expect(lookupProduct('DOLO  650 ')).toMatchObject({ score: 1 });
    expect(lookupProduct('Crocin Advance')?.entry.productName).toBe('Crocin Advance 500');
    expect(lookupProduct('PAN-D')?.entry.productName).toBe('Pan D');
    expect(lookupProduct('Cardivas 6.25')?.entry.ingredients).toEqual([{ name: 'carvedilol', strength: 6.25, unit: 'mg' }]);
  });

  it('finds near matches from OCR, but never across different numbers', () => {
    const near = lookupProduct('Rosuvaz 10');
    expect(near?.entry.productName).toBe('Rosuvas 10');
    expect(near!.score).toBeLessThan(1);
    expect(near!.score).toBeGreaterThanOrEqual(0.8);
    expect(lookupProduct('Combifiam')?.entry.productName).toBe('Combiflam');
    expect(lookupProduct('Rosuvas 30')).toBeNull();
    expect(lookupProduct('Rosuvas')).toBeNull();
    expect(lookupProduct('Aspirin 81')).toBeNull();
    expect(lookupProduct('Warfarin 4')).toBeNull();
    expect(lookupProduct('  ')).toBeNull();
  });

  it('suggests partial and misspelled pack names without changing the typed strength', () => {
    const names = (query: string) => searchProducts(query).map((match) => match.productName);
    expect(names('')).toEqual([]);
    expect(names('650')).toEqual([]);
    expect(names('Amlodpine')).toEqual(['Amlodipine 2.5 mg', 'Amlodipine 5 mg', 'Amlodipine 10 mg']);
    expect(names('Amlodpine 10')).toEqual(['Amlodipine 10 mg']);
    expect(names('Rosuvaz 10')).toContain('Rosuvas 10');
    expect(names('Rosuvas 30')).toEqual([]);
    expect(names('Dloo')).toContain('Dolo 650');
    expect(names('Pan D')).not.toContain('Pan 40');
    expect(names('Dolo500')).not.toContain('Dolo 650');
    expect(names('doLo-650')).toEqual(['Dolo 650']);
    expect(names('crocin')).toEqual(expect.arrayContaining(['Crocin 500', 'Crocin 650']));
    expect(names('cardivas 6.25')).toEqual(['Cardivas 6.25']);
  });

  it('finds product names in text, preferring the longer name', () => {
    expect(findProductsInText('COMBIFLAM PLUS\nstrip of 10').map((m) => [m.entry.productName, m.lineIndex])).toEqual([['Combiflam Plus', 0]]);
    expect(findProductsInText('Tab. Telma 40 1-0-0')[0].entry.productName).toBe('Telma 40');
    expect(findProductsInText('D0LO 650 tablets')[0]).toMatchObject({ entry: { productName: 'Dolo 650' } });
    expect(findProductsInText('Sunrise Heart and Diabetes Clinic\n\nReview after 3 months')).toEqual([]);
  });

  it('knows the common metformin, aspirin and levothyroxine brands, at the strength in the name only', () => {
    expect(lookupProduct('Glycomet 500')?.entry.ingredients).toEqual([{ name: 'metformin', strength: 500, unit: 'mg' }]);
    expect(lookupProduct('GLYCOMET-850')?.entry.ingredients).toEqual([{ name: 'metformin', strength: 850, unit: 'mg' }]);
    expect(lookupProduct('Glycomet 1gm')?.entry.productName).toBe('Glycomet 1 g');
    expect(lookupProduct('Ecosprin 75')?.entry.ingredients).toEqual([{ name: 'aspirin', strength: 75, unit: 'mg' }]);
    expect(lookupProduct('Thyronorm 50 mcg')?.entry.ingredients).toEqual([{ name: 'levothyroxine', strength: 50, unit: 'mcg' }]);
    for (const name of ['Glycomet 500', 'Ecosprin 75', 'Thyronorm 25']) expect(lookupProduct(name)?.entry.evidence).toBe('secondary');
    expect(lookupProduct('Glycomet')).toBeNull();
    expect(lookupProduct('Ecosprin AV 75')).toBeNull();
    expect(lookupProduct('Thyronorm 75')).toBeNull();
    expect(findProductsInText('Tab. Glycomet 500 1-0-1 after food')[0].entry.productName).toBe('Glycomet 500');
  });

  it('knows ingredients through synonyms and salts', () => {
    expect(isKnownIngredient('Acetaminophen')).toBe(true);
    expect(isKnownIngredient('Amlodipine Besylate IP')).toBe(true);
    expect(isKnownIngredient('Allopurinol')).toBe(true);
    expect(isKnownIngredient('Tirzepatide')).toBe(false);
  });

  it('cross-checks without correcting', () => {
    expect(crossCheck('Dolo 650', [{ name: 'paracetamol', strength: 650, unit: 'mg' }])).toEqual([]);
    expect(crossCheck('Dolo 650', [{ name: 'paracetamol', strength: 0.65, unit: 'g' }])).toEqual([]);
    expect(crossCheck('Dolo 650', [])).toEqual([]);
    expect(crossCheck('Dolo 650', [{ name: 'paracetamol', strength: 500, unit: 'mg' }])).toEqual([
      'What was read does not match the drug reference for Dolo 650 (paracetamol 650 mg). Please check against the pack.',
    ]);
    expect(crossCheck('Amlodipine 2.5 mg', [{ name: 'amlodipine', strength: 2.5, unit: 'mg' }])).toEqual([]);
    expect(crossCheck('Zyloric 100', [{ name: 'allopurinol', strength: 100, unit: 'mg' }])).toEqual([]);
    expect(crossCheck('Mounjaro 5', [{ name: 'tirzepatide', strength: 5, unit: 'mg' }])).toHaveLength(1);
    expect(crossCheck('Mystery', [])).toHaveLength(1);
  });
});
