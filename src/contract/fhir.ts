// FHIR R4 export: one profile as a Bundle of type "collection" with Patient, MedicationStatement
// (each with its contained Medication), AllergyIntolerance, Condition and Observation resources.
// Built on the device from what is stored; nothing is sent anywhere. Pure and unit-tested.
//
// What is said and what is not:
// - Names are free text (`code.text`): CareVault stores no RxNorm, SNOMED or LOINC codes for them,
//   and guessing one would claim more than the family recorded. Only fixed facts get a code: the
//   "No known allergy" entry (SNOMED CT 716186003) and the blood group (LOINC 882-1).
// - Lab results the family has not checked against the report (status 'read') are left out.
// - Birth year only, as FHIR allows (`birthDate: "1956"`).
import type { DoseUnit, HealthEntry, ISODateTime, LabQualifier, LabResult, MedicineForm, Profile, RoutineMedicine, RoutineStatus } from './types';

export const FHIR_VERSION = '4.0.1';
export const FHIR_MIME = 'application/fhir+json';

type Json = Record<string, unknown>;

export interface FhirBundle {
  resourceType: 'Bundle';
  id: string;
  type: 'collection';
  timestamp: ISODateTime;
  meta: { lastUpdated: ISODateTime };
  entry: { fullUrl: string; resource: Json & { resourceType: string; id: string } }[];
}

export interface FhirExportInput {
  profile: Profile;
  medicines: readonly RoutineMedicine[];
  health: readonly HealthEntry[];
  labs: readonly LabResult[];
  now: ISODateTime;
  /** A new UUID for each resource; crypto.randomUUID by default. */
  uuid?: () => string;
}

export interface FhirExport {
  bundle: FhirBundle;
  counts: { medicines: number; allergies: number; conditions: number; results: number };
  /** Lab results read from a report but not checked yet: not exported. */
  uncheckedResults: number;
}

/** MedicationStatement.status for what the family said. */
export const MEDICATION_STATUS: Record<RoutineStatus, 'active' | 'not-taken' | 'unknown' | 'stopped'> = {
  taking: 'active',
  not_started: 'not-taken',
  uncertain: 'unknown',
  stopped: 'stopped',
};

const UCUM = 'http://unitsofmeasure.org';
const UCUM_UNIT: Record<DoseUnit, string> = { mcg: 'ug', mg: 'mg', g: 'g', ml: 'mL', IU: '[iU]' };
const PER: Record<MedicineForm, string> = { tablet: 'tablet', capsule: 'capsule', syrup: 'dose', other: 'dose' };
const COMPARATOR: Record<LabQualifier, '<' | '>' | '<=' | '>='> = { '<': '<', '>': '>', '≤': '<=', '≥': '>=' };
const ALLERGY_CLINICAL = 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical';
const ALLERGY_VERIFICATION = 'http://terminology.hl7.org/CodeSystem/allergyintolerance-verification';
const OBSERVATION_CATEGORY = 'http://terminology.hl7.org/CodeSystem/observation-category';
const SNOMED = 'http://snomed.info/sct';
const LOINC = 'http://loinc.org';
const CONTACT_ROLE = 'http://terminology.hl7.org/CodeSystem/v2-0131';

const text = (t: string) => ({ text: t });

/** The FHIR Bundle for one profile. */
export function fhirBundle(input: FhirExportInput): FhirExport {
  const uuid = input.uuid ?? (() => crypto.randomUUID());
  const entry: FhirBundle['entry'] = [];
  const add = (resource: Json & { resourceType: string }) => {
    const id = uuid();
    entry.push({ fullUrl: `urn:uuid:${id}`, resource: { ...resource, id } });
    return `urn:uuid:${id}`;
  };
  const p = input.profile;

  const patient = add({
    resourceType: 'Patient',
    name: [text(p.name.trim() || 'Not recorded')],
    ...(p.birthYear ? { birthDate: String(p.birthYear) } : {}),
    ...(p.emergencyContact?.trim()
      ? { contact: [{ relationship: [{ coding: [{ system: CONTACT_ROLE, code: 'C', display: 'Emergency Contact' }] }], name: text(p.emergencyContact.trim()) }] }
      : {}),
  });
  const subject = { reference: patient };

  if (p.bloodGroup?.trim()) {
    add({
      resourceType: 'Observation',
      status: 'final',
      code: { coding: [{ system: LOINC, code: '882-1', display: 'ABO and Rh group [Type] in Blood' }], text: 'Blood group' },
      subject,
      valueString: p.bloodGroup.trim(),
      note: [text('As recorded by the family.')],
    });
  }

  const medicines = input.medicines.filter((m) => m.profileId === p.id);
  for (const m of medicines) {
    const status = m.legacyReviewPending ? 'unknown' : MEDICATION_STATUS[m.status];
    add({
      resourceType: 'MedicationStatement',
      contained: [{
        resourceType: 'Medication',
        id: 'medication',
        code: text(m.productName),
        ...(m.form !== 'other' ? { form: text(m.form) } : {}),
        ...(m.ingredients.length
          ? {
              ingredient: m.ingredients.map((i) => ({
                itemCodeableConcept: text(i.name),
                strength: {
                  numerator: { value: i.strength, unit: i.unit, system: UCUM, code: UCUM_UNIT[i.unit] },
                  denominator: { value: 1, unit: PER[m.form] },
                },
              })),
            }
          : {}),
      }],
      status,
      medicationReference: { reference: '#medication', display: m.productName },
      subject,
      dateAsserted: m.lastConfirmedAt ?? m.updatedAt,
      ...(m.reason?.trim() ? { reasonCode: [text(m.reason.trim())] } : {}),
      ...(m.instruction.trim() || m.schedule?.asNeeded
        ? { dosage: [{ ...(m.instruction.trim() ? { text: m.instruction.trim() } : {}), ...(m.schedule?.asNeeded ? { asNeededBoolean: true } : {}) }] }
        : {}),
    });
  }

  const entries = input.health.filter((h) => h.profileId === p.id);
  const allergies = entries.filter((h) => h.kind === 'allergy' && (h.noneKnown || h.text.trim()));
  for (const a of allergies) {
    add({
      resourceType: 'AllergyIntolerance',
      clinicalStatus: { coding: [{ system: ALLERGY_CLINICAL, code: 'active' }] },
      ...(a.noneKnown ? { verificationStatus: { coding: [{ system: ALLERGY_VERIFICATION, code: 'confirmed' }] } } : {}),
      code: a.noneKnown ? { coding: [{ system: SNOMED, code: '716186003', display: 'No known allergy' }], text: 'No known allergies' } : text(a.text.trim()),
      patient: subject,
      recordedDate: a.recordedAt,
    });
  }
  const conditions = entries.filter((h) => h.kind === 'condition' && h.text.trim());
  for (const c of conditions) {
    add({ resourceType: 'Condition', code: text(c.text.trim()), subject, recordedDate: c.recordedAt });
  }

  const labs = input.labs.filter((l) => l.profileId === p.id);
  const checked = labs.filter((l) => l.status !== 'read');
  for (const l of checked) {
    // FHIR strings are never empty: a result printed without a unit has none here.
    const unit = l.unit.trim() ? { unit: l.unit.trim() } : {};
    const range = {
      ...(l.referenceLow !== null ? { low: { value: l.referenceLow, ...unit } } : {}),
      ...(l.referenceHigh !== null ? { high: { value: l.referenceHigh, ...unit } } : {}),
      ...(l.referenceText?.trim() ? { text: l.referenceText.trim() } : {}),
    };
    add({
      resourceType: 'Observation',
      status: 'final',
      category: [{ coding: [{ system: OBSERVATION_CATEGORY, code: 'laboratory', display: 'Laboratory' }] }],
      code: text(l.analyte.trim() || l.analyteKey),
      subject,
      ...(l.takenOn ? { effectiveDateTime: l.takenOn } : {}),
      valueQuantity: { value: l.value, ...unit, ...(l.qualifier ? { comparator: COMPARATOR[l.qualifier] } : {}) },
      ...(Object.keys(range).length ? { referenceRange: [range] } : {}),
    });
  }

  return {
    bundle: { resourceType: 'Bundle', id: uuid(), type: 'collection', timestamp: input.now, meta: { lastUpdated: input.now }, entry },
    counts: { medicines: medicines.length, allergies: allergies.length, conditions: conditions.length, results: checked.length },
    uncheckedResults: labs.length - checked.length,
  };
}

/** 'carevault-ramesh-iyer-2026-11-14.fhir.json' */
export function fhirFileName(profile: Profile, day: string): string {
  const slug = profile.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile';
  return `carevault-${slug}-${day}.fhir.json`;
}
