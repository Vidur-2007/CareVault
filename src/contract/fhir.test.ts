import { describe, expect, it } from 'vitest';
import { IDS, sampleHealthEntries, sampleLabResults, sampleProfiles, sampleRoutine } from './fixtures/sampleCase';
import { fhirBundle, fhirFileName, type FhirBundle } from './fhir';

const NOW = '2026-11-14T10:00:00+05:30';
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`;
const ramesh = sampleProfiles.find((p) => p.id === IDS.ramesh)!;
const lakshmi = sampleProfiles.find((p) => p.id === IDS.lakshmi)!;
const build = (profile = ramesh) => fhirBundle({ profile, medicines: sampleRoutine, health: sampleHealthEntries, labs: sampleLabResults, now: NOW, uuid });
// The tests read the resources as plain FHIR JSON, any shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ofType = (b: FhirBundle, t: string) => b.entry.map((e) => e.resource).filter((r) => r.resourceType === t) as Record<string, any>[];

/** FHIR JSON rules the R4 validator checks on any resource: no nulls, no empty strings, arrays or objects. */
function emptyPaths(value: unknown, path = '$'): string[] {
  if (value === null || value === undefined) return [path];
  if (typeof value === 'string') return value.trim() === '' ? [path] : [];
  if (Array.isArray(value)) return value.length === 0 ? [path] : value.flatMap((v, i) => emptyPaths(v, `${path}[${i}]`));
  if (typeof value === 'object') {
    const keys = Object.keys(value);
    return keys.length === 0 ? [path] : keys.flatMap((k) => emptyPaths((value as Record<string, unknown>)[k], `${path}.${k}`));
  }
  return [];
}
function references(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(references);
  const own = typeof (value as { reference?: unknown }).reference === 'string' ? [(value as { reference: string }).reference] : [];
  return [...own, ...Object.values(value).flatMap(references)];
}

describe('FHIR R4 export', () => {
  it('is a collection Bundle whose entries keep the R4 JSON rules and resolve every reference', () => {
    const { bundle } = build();
    expect(bundle).toMatchObject({ resourceType: 'Bundle', type: 'collection', timestamp: NOW });
    expect(emptyPaths(bundle)).toEqual([]);
    const urls = bundle.entry.map((e) => e.fullUrl);
    expect(new Set(urls).size).toBe(urls.length);
    for (const e of bundle.entry) {
      expect(e.fullUrl).toBe(`urn:uuid:${e.resource.id}`);
      expect(e.resource.id).toMatch(/^[A-Za-z0-9\-.]{1,64}$/);
      const contained = ((e.resource.contained as { id: string }[] | undefined) ?? []).map((c) => `#${c.id}`);
      for (const ref of references(e.resource)) expect([...urls, ...contained]).toContain(ref);
    }
    expect(JSON.parse(JSON.stringify(bundle))).toEqual(bundle);
  });

  it('Patient: the name, the birth year as a partial date, and the emergency contact', () => {
    const [patient] = ofType(build().bundle, 'Patient');
    expect(patient).toMatchObject({ name: [{ text: 'Ramesh Iyer' }], birthDate: '1955' });
    expect(patient.contact[0].relationship[0].coding[0]).toMatchObject({ code: 'C' });
    expect(patient.contact[0].name.text).toBe('Anjali Iyer, +91 90000 00000');
  });

  it("MedicationStatement for each of the person's medicines, with status, ingredients in UCUM and the instruction", () => {
    const { bundle, counts } = build();
    const statements = ofType(bundle, 'MedicationStatement');
    const mine = sampleRoutine.filter((m) => m.profileId === IDS.ramesh);
    expect(statements).toHaveLength(mine.length);
    expect(counts.medicines).toBe(mine.length);
    const metformin = statements.find((s) => s.medicationReference.display === 'Metformin 500 mg')!;
    expect(metformin.status).toBe('active');
    expect(metformin.medicationReference.reference).toBe('#medication');
    expect(metformin.contained[0]).toMatchObject({ resourceType: 'Medication', code: { text: 'Metformin 500 mg' }, form: { text: 'tablet' } });
    expect(metformin.contained[0].ingredient[0]).toEqual({
      itemCodeableConcept: { text: 'metformin' },
      strength: { numerator: { value: 500, unit: 'mg', system: 'http://unitsofmeasure.org', code: 'mg' }, denominator: { value: 1, unit: 'tablet' } },
    });
    expect(metformin.dosage[0].text).toBeTruthy();
    for (const s of statements) expect(['active', 'not-taken', 'unknown', 'stopped']).toContain(s.status);
    const statuses = new Set(mine.map((m) => m.status));
    if (statuses.has('stopped')) expect(statements.some((s) => s.status === 'stopped')).toBe(true);
  });

  it('AllergyIntolerance and Condition as recorded; "No known allergies" is coded', () => {
    const r = build().bundle;
    const [allergy] = ofType(r, 'AllergyIntolerance');
    expect(allergy).toMatchObject({ code: { text: 'Sulfa drugs: rash' }, clinicalStatus: { coding: [{ code: 'active' }] } });
    expect(ofType(r, 'Condition').map((c) => c.code.text)).toEqual(['High blood pressure', 'Type 2 diabetes']);

    const l = build(lakshmi).bundle;
    const [none] = ofType(l, 'AllergyIntolerance');
    expect(none.code.coding[0]).toMatchObject({ system: 'http://snomed.info/sct', code: '716186003' });
    expect(none.verificationStatus.coding[0].code).toBe('confirmed');
    expect(ofType(l, 'Condition')).toEqual([]);
  });

  it('Observation for each checked result and the blood group; unchecked results are counted and left out', () => {
    const { bundle, counts, uncheckedResults } = build();
    const observations = ofType(bundle, 'Observation');
    const labs = observations.filter((o) => o.category);
    expect(labs).toHaveLength(counts.results);
    expect(uncheckedResults).toBe(1);
    expect(labs.some((o) => o.valueQuantity.value === 7.1)).toBe(false);
    const ldl = labs.find((o) => o.code.text === 'LDL cholesterol' && o.effectiveDateTime === '2026-11-12')!;
    expect(ldl).toMatchObject({ status: 'final', valueQuantity: { value: 112, unit: 'mg/dL' }, referenceRange: [{ high: { value: 100, unit: 'mg/dL' }, text: 'Below 100 mg/dL' }] });
    expect(ldl.referenceRange[0].low).toBeUndefined();
    const blood = observations.find((o) => o.code.coding?.[0].code === '882-1')!;
    expect(blood.valueString).toBe('B+');
    // Nothing of another person.
    expect(observations.some((o) => o.code.text === 'TSH')).toBe(false);
  });

  it('a limit value keeps its comparator, and a result without a unit has no unit', () => {
    const lab = { ...sampleLabResults[0], value: 8, qualifier: '≥' as const, unit: '', referenceLow: 1, referenceHigh: null, referenceText: null };
    const { bundle } = fhirBundle({ profile: ramesh, medicines: [], health: [], labs: [lab], now: NOW, uuid });
    const [obs] = ofType(bundle, 'Observation').filter((o) => o.category);
    expect(obs.valueQuantity).toEqual({ value: 8, comparator: '>=' });
    expect(obs.referenceRange).toEqual([{ low: { value: 1 } }]);
    expect(emptyPaths(bundle)).toEqual([]);
  });

  it('names the file after the person and the day', () => {
    expect(fhirFileName(ramesh, '2026-11-14')).toBe('carevault-ramesh-iyer-2026-11-14.fhir.json');
    expect(fhirFileName({ ...ramesh, name: 'श्री' }, '2026-11-14')).toBe('carevault-profile-2026-11-14.fhir.json');
  });
});
