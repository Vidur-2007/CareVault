// @vitest-environment node
// The safety check on a prescription's confirmed lines (attention.check) through the real services:
// a sulfa medicine for Ramesh, whose sulfa allergy is recorded, comes first; a medicine already on
// his list that a line repeats is not a duplicate of itself; nothing is stored.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import type { ExtractedLine } from '../../contract/types';
import { createRealServicesV2 } from './createRealServicesV2';
import { CareVaultDbV2 } from './db/schema';

let counter = 0;
let services: CareVaultServices;
beforeEach(async () => {
  let n = 0;
  services = createRealServicesV2({
    db: new CareVaultDbV2(`prescription-check-${(counter += 1)}`), now: () => new Date('2026-11-14T09:00:00+05:30'), newId: () => `id-${(n += 1)}`,
    fetch: (async () => Response.json({}, { status: 404 })) as typeof fetch,
  });
  await services.profiles.loadSampleProfile();
});

const line = (lineIndex: number, productName: string, ingredients: ExtractedLine['ingredients']): ExtractedLine => ({
  lineIndex, productName, ingredients, form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, morning and night', warnings: [],
});

describe('the safety check on confirmed prescription lines', () => {
  it('a sulfa medicine for a patient with a sulfa allergy comes first, by ingredient or by name', async () => {
    const before = await services.routine.list(IDS.ramesh);
    const found = await services.attention.check(IDS.ramesh, [
      line(0, 'Dolo 650', [{ name: 'paracetamol', strength: 650, unit: 'mg' }]),
      line(1, 'Sulfamethoxazole 800 mg', [{ name: 'sulfamethoxazole', strength: 800, unit: 'mg' }]),
      line(2, 'Septran DS', []),
    ]);
    expect(found[0].kind).toBe('allergy_match');
    const allergies = found.filter((f) => f.kind === 'allergy_match');
    expect(allergies.flatMap((f) => f.medicineIds).sort()).toEqual(['prescription-line:1', 'prescription-line:2']);
    expect(allergies.map((f) => f.title)).toEqual(expect.arrayContaining([expect.stringMatching(/Sulfamethoxazole 800 mg and a recorded allergy/), expect.stringMatching(/Septran DS/)]));
    // Nothing was stored.
    expect(await services.routine.list(IDS.ramesh)).toEqual(before);
  });

  it('a line that repeats a medicine already on the list is that medicine, not a duplicate', async () => {
    const found = await services.attention.check(IDS.ramesh, [line(0, 'Amlodipine 10 mg', [{ name: 'amlodipine', strength: 10, unit: 'mg' }])]);
    expect(found.filter((f) => f.kind === 'possible_duplicate_ingredient')).toEqual([]);
  });

  it('only findings that involve a line are returned', async () => {
    const found = await services.attention.check(IDS.ramesh, [line(0, 'Vitamin D3 60000 IU', [{ name: 'cholecalciferol', strength: 60000, unit: 'IU' }])]);
    expect(found.every((f) => f.medicineIds.some((id) => id.startsWith('prescription-line:')))).toBe(true);
  });
});
