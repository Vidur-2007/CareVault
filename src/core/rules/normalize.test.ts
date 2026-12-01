// Ingredient names, units and strengths: how two medicines are compared.
import { describe, expect, it } from 'vitest';
import {
  describeStrength,
  fromBaseUnit,
  ingredientKey,
  isMassUnit,
  normalizeIngredientName,
  normalizeIngredients,
  round3,
  sameMedicine,
  strengthSignature,
  toBaseUnit,
} from './normalize';
import type { Ingredient } from '../../contract/types';

const ing = (name: string, strength: number, unit: Ingredient['unit'] = 'mg'): Ingredient => ({ name, strength, unit });

describe('normalizeIngredientName', () => {
  it.each([
    ['  Paracetamol  ', 'paracetamol'],
    ['Paracetamol IP', 'paracetamol'],
    ['Metformin Hydrochloride USP', 'metformin'],
    ['Metformin HCl', 'metformin'],
    ['Amlodipine Besylate', 'amlodipine'],
    ['Amlodipine Besilate BP', 'amlodipine'],
    ['Atorvastatin Calcium Trihydrate', 'atorvastatin'],
    ['Pantoprazole Sodium Sesquihydrate', 'pantoprazole'],
    ['Losartan Potassium', 'losartan'],
    ['Metoprolol Succinate', 'metoprolol'],
    ['Amlodipine (as besylate)', 'amlodipine'],
    ['Metformin Ph. Eur.', 'metformin'],
    ['Acetaminophen', 'paracetamol'],
    ['ACETAMINOPHEN USP', 'paracetamol'],
    ['Vitamin D3', 'cholecalciferol'],
    ['Acetylsalicylic Acid', 'aspirin'],
    ['Omega-3  Fatty   Acids', 'omega-3 fatty acids'],
  ])('%s -> %s', (raw, name) => {
    expect(normalizeIngredientName(raw)).toBe(name);
  });

  it('keeps mineral salts whole, because their last word is part of the name', () => {
    expect(normalizeIngredientName('Ferrous Sulphate')).toBe('ferrous sulphate');
    expect(normalizeIngredientName('Ferrous Fumarate')).toBe('ferrous fumarate');
    expect(normalizeIngredientName('Calcium Carbonate IP')).toBe('calcium carbonate');
    expect(normalizeIngredientName('Sodium')).toBe('sodium');
  });

  it('never strips a name down to nothing', () => {
    expect(normalizeIngredientName('Hydrochloride')).toBe('hydrochloride');
    expect(normalizeIngredientName('(Paracetamol)')).toBe('paracetamol');
    expect(normalizeIngredientName('')).toBe('');
    expect(normalizeIngredientName(' *** ')).toBe('');
    expect(normalizeIngredientName('()')).toBe('');
  });

  it('does not treat object property names as synonyms', () => {
    expect(normalizeIngredientName('toString')).toBe('tostring');
    expect(normalizeIngredientName('constructor')).toBe('constructor');
  });

  it('normalizes a list without touching strengths', () => {
    expect(normalizeIngredients([ing('Acetaminophen', 0.5, 'g'), ing('Caffeine IP', 30)])).toEqual([
      ing('paracetamol', 0.5, 'g'),
      ing('caffeine', 30),
    ]);
  });
});

describe('units', () => {
  it('converts mass to micrograms', () => {
    expect(toBaseUnit(0.5, 'g')).toEqual({ value: 500_000, unit: 'mcg' });
    expect(toBaseUnit(250, 'mg')).toEqual({ value: 250_000, unit: 'mcg' });
    expect(toBaseUnit(500, 'mcg')).toEqual({ value: 500, unit: 'mcg' });
  });

  it('leaves volume and international units alone', () => {
    expect(toBaseUnit(5, 'ml')).toEqual({ value: 5, unit: 'ml' });
    expect(toBaseUnit(60_000, 'IU')).toEqual({ value: 60_000, unit: 'IU' });
    expect(isMassUnit('mg')).toBe(true);
    expect(isMassUnit('ml')).toBe(false);
    expect(isMassUnit('IU')).toBe(false);
  });

  it('removes floating point noise', () => {
    expect(1.005 * 1000).not.toBe(1005);
    expect(toBaseUnit(1.005, 'mg').value).toBe(1005);
    expect(fromBaseUnit(1500, 'mg')).toBe(1.5);
    expect(fromBaseUnit(750_000, 'g')).toBe(0.75);
    expect(fromBaseUnit(5, 'ml')).toBe(5);
  });

  it('rounds to at most three decimals', () => {
    expect(round3(0.1 + 0.2)).toBe(0.3);
    expect(round3(1.0005)).toBe(1.001);
    expect(round3(2.34567)).toBe(2.346);
    expect(round3(3450)).toBe(3450);
  });
});

describe('sameMedicine', () => {
  it('matches on ingredients, whatever the brand, order, salt or spelling', () => {
    expect(sameMedicine([ing('Paracetamol IP', 650)], [ing('acetaminophen', 500)])).toBe(true);
    expect(sameMedicine([ing('amlodipine', 5), ing('telmisartan', 40)], [ing('Telmisartan', 80), ing('Amlodipine Besylate', 10)])).toBe(true);
  });

  it('needs the full set of a combination to match', () => {
    expect(sameMedicine([ing('amlodipine', 5), ing('telmisartan', 40)], [ing('amlodipine', 5)])).toBe(false);
    expect(sameMedicine([ing('paracetamol', 500)], [ing('paracetamol', 500), ing('caffeine', 30)])).toBe(false);
    expect(sameMedicine([ing('atorvastatin', 10)], [ing('rosuvastatin', 10)])).toBe(false);
  });

  it('ignores an ingredient listed twice', () => {
    expect(ingredientKey([ing('paracetamol', 500), ing('Paracetamol', 125)])).toBe('paracetamol');
  });

  it('describes and compares strengths', () => {
    expect(describeStrength([ing('amoxicillin', 500), ing('clavulanic acid', 125)])).toBe('500 mg + 125 mg');
    expect(strengthSignature([ing('paracetamol', 0.5, 'g')])).toBe(strengthSignature([ing('Paracetamol IP', 500)]));
    expect(strengthSignature([ing('paracetamol', 500)])).not.toBe(strengthSignature([ing('paracetamol', 650)]));
  });
});
