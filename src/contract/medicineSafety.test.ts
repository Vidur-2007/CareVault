// The medicine cautions: same kind twice, high-risk pairs, older adults and kidney limits.
// Synthetic data only.
import { describe, expect, it } from 'vitest';
import type { DoseUnit, LabResult, RoutineMedicine } from './types';
import { ageOn, interactionsOnAdding, KIDNEY_RULES, OLDER_ADULT_RULES, PAIRS, PHARMACIST_ADVICE, safetyItems, SAME_CLASS } from './medicineSafety';

let n = 0;
const med = (productName: string, parts: [string, number, DoseUnit?][], over: Partial<RoutineMedicine> = {}): RoutineMedicine => ({
  id: `m${(n += 1)}`, profileId: 'p', productName,
  ingredients: parts.map(([name, strength, unit]) => ({ name, strength, unit: unit ?? 'mg' })),
  form: 'tablet', dosesPerDay: 1, instruction: '1 tablet, morning', status: 'taking', source: 'caregiver_reported',
  prescriberId: null, sourceDocumentId: null, replacedByMedicineId: null, lastConfirmedAt: null, legacyStatus: null, legacyReviewPending: false,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...over,
});
const lab = (analyteKey: string, value: number, over: Partial<LabResult> = {}): LabResult => ({
  id: `l${(n += 1)}`, profileId: 'p', documentId: null, analyte: analyteKey, analyteKey, value, qualifier: null,
  unit: analyteKey === 'egfr' ? 'mL/min/1.73m²' : 'mg/dL', referenceText: null, referenceLow: null, referenceHigh: null,
  takenOn: '2026-11-01', raw: null, status: 'checked', source: 'user', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', ...over,
});
const check = (routine: RoutineMedicine[], age: number | null = 40, labs: LabResult[] = []) => safetyItems({ routine, age, labs });
const cautions = (items: ReturnType<typeof check>) => items.map((i) => i.caution);

describe('same kind of medicine', () => {
  it('two statins are one caution, with the WHO ATC class and the advice', () => {
    const items = check([med('Atorvas 10', [['atorvastatin', 10]]), med('Rosuvas 10', [['rosuvastatin', 10]])]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'medicine_caution', caution: 'same_class', title: 'Atorvas 10 and Rosuvas 10: two statins', documentId: null });
    expect(items[0].body).toContain('Atorvastatin and rosuvastatin are both statins (WHO ATC C10AA).');
    expect(items[0].body).toContain(PHARMACIST_ADVICE);
    expect(items[0].source).toEqual({ name: 'WHO ATC classification', url: 'https://atcddd.fhi.no/atc_ddd_index/' });
  });
  it('is not said for the same ingredient twice, for a stopped medicine, or for one medicine', () => {
    expect(check([med('A', [['atorvastatin', 10]]), med('B', [['atorvastatin', 20]])])).toEqual([]);
    expect(check([med('A', [['atorvastatin', 10]]), med('B', [['rosuvastatin', 10]], { status: 'stopped' })])).toEqual([]);
    expect(check([med('A', [['atorvastatin', 10]]), med('B', [['rosuvastatin', 10]], { status: 'not_started' })])).toEqual([]);
    // A medicine whose use is not confirmed still counts.
    expect(check([med('A', [['atorvastatin', 10]]), med('B', [['rosuvastatin', 10]], { status: 'uncertain' })])).toHaveLength(1);
  });
  it('keeps the same id while the cause lasts', () => {
    const routine = [med('A', [['omeprazole', 20]]), med('B', [['pantoprazole', 40]])];
    expect(check(routine)[0].id).toBe(check([...routine].reverse())[0].id);
  });
});

describe('high-risk pairs', () => {
  it('warfarin with an NSAID, at any age, from the FDA label', () => {
    const items = check([med('Warf 5', [['warfarin', 5]]), med('Brufen 400', [['ibuprofen', 400]])], 30);
    expect(cautions(items)).toEqual(['interaction']);
    expect(items[0].title).toBe('Warf 5 with Brufen 400');
    expect(items[0].body).toMatch(/^Warfarin with ibuprofen \(an NSAID pain reliever\)\. Taken together they raise the risk of bleeding\./);
    expect(items[0].source?.name).toBe('US FDA label for warfarin (section 7.3)');
    expect(items[0].source?.url).toMatch(/^https:\/\/dailymed\.nlm\.nih\.gov\//);
    expect(items[0].medicineIds).toHaveLength(2);
  });
  it('clopidogrel with omeprazole; sildenafil with a nitrate; simvastatin with clarithromycin', () => {
    expect(check([med('Clopilet', [['clopidogrel', 75]]), med('Omez', [['omeprazole', 20]])])[0].body).toContain('avoid using them together');
    expect(check([med('Viagra', [['sildenafil', 50]]), med('Isordil', [['isosorbide dinitrate', 5]])])[0].body).toContain('must not be used with nitrates');
    expect(check([med('Zocor', [['simvastatin', 20]]), med('Claribid', [['clarithromycin', 500]])])[0].caution).toBe('interaction');
  });
  it('the Beers pairs only for people 65 or older', () => {
    const routine = [med('Warf 5', [['warfarin', 5]]), med('Ciplox 500', [['ciprofloxacin', 500]])];
    expect(check(routine, 50)).toEqual([]);
    expect(check(routine, null)).toEqual([]);
    const older = check(routine, 70);
    expect(cautions(older)).toEqual(['interaction']);
    expect(older[0].source?.name).toBe('2023 AGS Beers Criteria, Table 5');
  });
  it('two medicines on the renin-angiotensin system: by kidney function when it is known', () => {
    const routine = [med('Telma 40', [['telmisartan', 40]]), med('Cardace 5', [['ramipril', 5]])];
    expect(check(routine, 70)[0].body).toContain('No eGFR result is recorded');
    expect(check(routine, 70, [lab('egfr', 75)])).toEqual([]);
    expect(check(routine, 70, [lab('egfr', 48)])[0].body).toContain('The latest eGFR is 48 (1 Nov 2026).');
    // One pair, not two.
    expect(check(routine, 70)).toHaveLength(1);
  });
  it('a combination product alone is not a pair', () => {
    expect(check([med('Combo', [['telmisartan', 40], ['ramipril', 5]])], 70)).toEqual([]);
  });
});

describe('older adults', () => {
  it('a sleeping tablet over 65, not under', () => {
    const z = [med('Zolfresh 5', [['zolpidem', 5]])];
    expect(check(z, 64)).toEqual([]);
    const items = check(z, 71);
    expect(items[0]).toMatchObject({ caution: 'older_adult', title: 'Zolfresh 5: a caution for people over 65' });
    expect(items[0].source?.name).toBe('2023 AGS Beers Criteria, Table 2');
  });
  it('aspirin: low dose is the prevention caution; above 325 mg a day is the bleeding one', () => {
    expect(check([med('Ecosprin 75', [['aspirin', 75]])], 70)[0].id).toContain('aspirin-prevention');
    const high = check([med('Disprin', [['aspirin', 325]], { dosesPerDay: 3 })], 70);
    expect(high.map((i) => i.id)).toEqual([expect.stringContaining('aspirin-high')]);
  });
  it('digoxin only above 0.125 mg a day, and asked about when the dose is not known', () => {
    expect(check([med('Lanoxin 0.0625', [['digoxin', 62.5, 'mcg']])], 70)).toEqual([]);
    expect(check([med('Lanoxin 0.25', [['digoxin', 0.25]])], 70)).toHaveLength(1);
    expect(check([med('Lanoxin', [['digoxin', 0.25]], { dosesPerDay: null })], 70)[0].body).toContain('How much is taken a day is not known here.');
  });
});

describe('kidney function', () => {
  const metformin = () => [med('Glycomet 500', [['metformin', 500]], { dosesPerDay: 2 })];
  it('metformin by the latest checked eGFR, the strictest limit that applies', () => {
    expect(check(metformin(), 50, [lab('egfr', 60)])).toEqual([]);
    const mid = check(metformin(), 50, [lab('egfr', 40)]);
    expect(mid[0]).toMatchObject({ caution: 'kidney', title: 'Glycomet 500 and kidney function' });
    expect(mid[0].body).toContain('weigh the benefit and risk');
    expect(mid[0].source?.name).toBe('US FDA label for metformin (section 2.3)');
    expect(check(metformin(), 50, [lab('egfr', 25)])[0].body).toContain('not to use metformin below an eGFR of 30');
  });
  it('uses the newest checked result, never one that was only read', () => {
    const labs = [lab('egfr', 25, { takenOn: '2026-01-01' }), lab('egfr', 70, { takenOn: '2026-10-01' }), lab('egfr', 20, { takenOn: '2026-12-01', status: 'read' })];
    expect(check(metformin(), 50, labs)).toEqual([]);
  });
  it('a high creatinine with no eGFR is said as such', () => {
    const items = check(metformin(), 50, [lab('creatinine', 2.1, { referenceHigh: 1.3 })]);
    expect(items[0].body).toContain('above the range printed on the report');
    expect(items[0].body).toContain('No eGFR is recorded, so the limits could not be checked.');
    expect(check(metformin(), 50, [lab('creatinine', 1.0, { referenceHigh: 1.3 })])).toEqual([]);
  });
  it('the Beers kidney limits for people 65 or older, with the creatinine clearance note', () => {
    const gaba = [med('Gabapin 300', [['gabapentin', 300]])];
    expect(check(gaba, 50, [lab('egfr', 40)])).toEqual([]);
    const items = check(gaba, 70, [lab('egfr', 40)]);
    expect(items[0].body).toContain('Lower the dose below 60.');
    expect(items[0].body).toContain('creatinine clearance');
  });
});

describe('every rule', () => {
  it('names a source with a link, and every item asks to check with the pharmacist', () => {
    for (const rule of [...PAIRS, ...KIDNEY_RULES]) expect(rule.source.url).toMatch(/^https:\/\//);
    expect(SAME_CLASS.every((c) => c.members.length > 1 && c.atc)).toBe(true);
    expect(OLDER_ADULT_RULES.every((r) => r.members.length > 0)).toBe(true);
    const routine = [med('W', [['warfarin', 5]]), med('I', [['ibuprofen', 400]]), med('N', [['naproxen', 250]]), med('Z', [['zolpidem', 5]])];
    const items = check(routine, 75, [lab('egfr', 20)]);
    expect(new Set(cautions(items))).toEqual(new Set(['same_class', 'interaction', 'older_adult', 'kidney']));
    for (const i of items) {
      expect(i.body.endsWith(PHARMACIST_ADVICE)).toBe(true);
      expect(i.source?.url).toMatch(/^https:\/\//);
    }
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });
  it('age from the birth year', () => {
    expect(ageOn(1955, '2026-12-22')).toBe(71);
    expect(ageOn(null, '2026-12-22')).toBeNull();
  });
});

describe('before a medicine is saved', () => {
  const warfarin = med('Warf 5', [['warfarin', 5]]);
  const candidate = (productName: string, parts: [string, number][]) => ({ productName, ingredients: parts.map(([name, strength]) => ({ name, strength, unit: 'mg' as DoseUnit })), dosesPerDay: 2 });

  it('names the serious interaction the new medicine would make with the list: warfarin with ibuprofen', () => {
    const items = interactionsOnAdding(candidate('Brufen 400', [['ibuprofen', 400]]), { routine: [warfarin], age: 50, labs: [] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'medicine_caution', caution: 'interaction', medicineIds: [warfarin.id] });
    expect(items[0].title).toMatch(/Brufen 400|Warf 5/);
    expect(items[0].body).toContain('raise the risk of bleeding');
    expect(items[0].body).toContain(PHARMACIST_ADVICE);
    expect(items[0].source?.name).toBe('US FDA label for warfarin (section 7.3)');
  });

  it('only the pairs the new medicine makes: not those already on the list, and not with a stopped medicine', () => {
    const aspirin = med('Ecosprin 75', [['aspirin', 75]]);
    // Warfarin with aspirin is already on the list; adding paracetamol makes no pair.
    expect(interactionsOnAdding(candidate('Dolo 650', [['paracetamol', 650]]), { routine: [warfarin, aspirin], age: 50, labs: [] })).toEqual([]);
    expect(interactionsOnAdding(candidate('Brufen 400', [['ibuprofen', 400]]), { routine: [{ ...warfarin, status: 'stopped' }], age: 50, labs: [] })).toEqual([]);
    // Two pairs at once: warfarin with both the antiplatelet and the NSAID on the list.
    const both = interactionsOnAdding(candidate('Warfarin 5 mg', [['warfarin', 5]]), { routine: [aspirin, med('Brufen 400', [['ibuprofen', 400]])], age: 50, labs: [] });
    expect(both).toHaveLength(2);
    expect(both.map((i) => i.body).join(' ')).toMatch(/antiplatelet[\s\S]*NSAID|NSAID[\s\S]*antiplatelet/);
  });
});
