// The text helpers the v2 reader builds on: dates, document types, doses, forms, ingredients
// and strengths, and the prescriber.
import { describe, expect, it } from 'vitest';
import { findDate, findDocumentType, findDose, findForm, findIngredients, findPrescriber, findStrengths } from './parse';

const PACK_LABEL = `DOLO 650
Paracetamol Tablets IP 650 mg
Each uncoated tablet contains:
Paracetamol IP 650 mg
Dosage: As directed by the physician.
Store in a cool dry place. Keep out of reach of children.
Mfg. Lic. No. KTK/25/000  B. No. DOB0000
Mfd. 06/2026  Exp. 05/2029
Manufactured by: MICRO LABS LIMITED`;

const PRINTED_PRESCRIPTION = `Sunrise Heart and Diabetes Clinic
Dr. Kavita Rao MD, DM            Date: 28/10/2026
Patient: Ramesh Iyer  Age: 71 years
Rx
1. Tab. Amlodipine 10 mg   1-0-0   30 days
2. Tab. Telma 40           1-0-1   30 days
3. Cap. Pan-D              1-0-0 before food
4. Tab. Zyloric 100 mg     once daily
Review after 4 weeks.`;

const LAB_REPORT = `Lakeside Diagnostics
Lab report: Lipid profile
Patient: Ramesh Iyer   DOB: 02/03/1955
Date: 12 Nov 2026      Referred by: Dr. Kavita Rao
Total cholesterol 186 mg/dL  Reference range: below 200 mg/dL
LDL cholesterol 112 mg/dL`;

describe('parse helpers', () => {
  it('reads strengths, and leaves concentrations and lab values alone', () => {
    expect(findStrengths('Paracetamol 650 mg, Caffeine 50mg, D3 60000 IU, 0.25 mcg, 5 ml, 1 gm').map((s) => [s.value, s.unit])).toEqual([
      [650, 'mg'], [50, 'mg'], [60000, 'IU'], [0.25, 'mcg'], [5, 'ml'], [1, 'g'],
    ]);
    expect(findStrengths('Total cholesterol 186 mg/dL, 250 mg/5 ml, 30 days, 160 ms')).toEqual([expect.objectContaining({ value: 5, unit: 'ml' })]);
  });

  it('reads composition lines', () => {
    expect(findIngredients('Each uncoated tablet contains: Paracetamol IP 650 mg')).toEqual([{ name: 'paracetamol', strength: 650, unit: 'mg' }]);
    expect(findIngredients('Each film coated tablet contains Ibuprofen I.P. 400 mg, Paracetamol I.P. 325 mg')).toEqual([
      { name: 'ibuprofen', strength: 400, unit: 'mg' },
      { name: 'paracetamol', strength: 325, unit: 'mg' },
    ]);
    expect(findIngredients('Pantoprazole Sodium IP equivalent to Pantoprazole 40 mg and Domperidone IP 30 mg')).toEqual([
      { name: 'pantoprazole', strength: 40, unit: 'mg' },
      { name: 'domperidone', strength: 30, unit: 'mg' },
    ]);
    expect(findIngredients('Amlodipine Besylate IP eq. to Amlodipine 5 mg')).toEqual([{ name: 'amlodipine', strength: 5, unit: 'mg' }]);
    expect(findIngredients('Acetaminophen USP 500 mg + Paracetamol 125 mg')).toEqual([{ name: 'paracetamol', strength: 500, unit: 'mg' }]);
    expect(findIngredients('Net content 10 mg')).toEqual([]);
    expect(findIngredients('Take 5 ml; 650 mg')).toEqual([]);
  });

  it('reads the form', () => {
    expect(findForm('Tab. Amlodipine')).toBe('tablet');
    expect(findForm('Hard gelatin capsules')).toBe('capsule');
    expect(findForm('Paracetamol oral suspension')).toBe('syrup');
    expect(findForm('Apply twice')).toBeNull();
  });

  it('reads dose patterns', () => {
    const dose = (text: string) => { const { dosesPerDay, when } = findDose(text); return { dosesPerDay, when }; };
    expect(dose('1-0-0')).toEqual({ dosesPerDay: 1, when: 'morning' });
    expect(dose('0-1-0')).toEqual({ dosesPerDay: 1, when: 'afternoon' });
    expect(dose('0 - 0 - 1')).toEqual({ dosesPerDay: 1, when: 'night' });
    expect(dose('1-0-1')).toEqual({ dosesPerDay: 2, when: 'twice a day' });
    expect(dose('1-1-1 after food')).toEqual({ dosesPerDay: 3, when: 'three times a day, after food' });
    expect(dose('2-0-1')).toEqual({ dosesPerDay: 3, when: '2 morning, 1 night' });
    expect(dose('½-0-½')).toEqual({ dosesPerDay: 1, when: '½ morning, ½ night' });
    expect(dose('0-0-0')).toEqual({ dosesPerDay: null, when: '' });
    expect(dose('BD')).toEqual({ dosesPerDay: 2, when: 'twice a day' });
    expect(dose('TDS x 5 days')).toEqual({ dosesPerDay: 3, when: 'three times a day' });
    expect(dose('OD before breakfast')).toEqual({ dosesPerDay: 1, when: 'once a day, before breakfast' });
    expect(dose('twice a day')).toEqual({ dosesPerDay: 2, when: 'twice a day' });
    expect(dose('QID')).toEqual({ dosesPerDay: 4, when: 'four times a day' });
    expect(dose('HS')).toEqual({ dosesPerDay: 1, when: 'night' });
    expect(dose('as directed, before food')).toEqual({ dosesPerDay: null, when: 'before food' });
    expect(dose('phone 080-555-0142, 2026-10-28')).toEqual({ dosesPerDay: null, when: '' });
  });

  it('reads dates day first, and skips manufacturing, expiry and birth dates', () => {
    expect(findDate('Date: 28/10/2026')).toBe('2026-10-28');
    expect(findDate('Date: 5-8-26')).toBe('2026-08-05');
    expect(findDate('Dated 28 Oct 2026')).toBe('2026-10-28');
    expect(findDate('5th August, 2026')).toBe('2026-08-05');
    expect(findDate('November 12, 2026')).toBe('2026-11-12');
    expect(findDate('2026-07-14')).toBe('2026-07-14');
    expect(findDate('Mfd. 06/2026 Exp. 05/2029\nDOB: 02/03/1955')).toBeNull();
    expect(findDate('31/02/2026')).toBeNull();
    expect(findDate('12 Foo 2026\n45/13/2026\n2026-13-40\nFoo 12, 2026')).toBeNull();
    expect(findDate('no date here')).toBeNull();
  });

  it('reads a date with the month as a word between slashes', () => {
    expect(findDate('Collected : 08/Jul/2026 09:58AM')).toBe('2026-07-08');
    expect(findDate('Report date: 03-Dec-2026')).toBe('2026-12-03');
  });

  it('does not read a reference range or a result line as a date', () => {
    expect(findDate('THYROXINE (T4, TOTAL) 7.08 μg/dL 5.1-14.1 ECLIA')).toBeNull();
    expect(findDate('Range 5.1-14.1')).toBeNull();
    expect(findDate('Urea 25 mg/dL 10-12-40\nCollected : 08/Jul/2026')).toBe('2026-07-08');
    expect(findDate('Date: 3.12.2026')).toBe('2026-12-03');
  });

  it('dates a discharge summary by the day of discharge', () => {
    expect(findDate('Patient: Joseph Mathew, 58 M Admitted: 18/11/2026\nIP No: 2026/11/0457 Discharged: 24/11/2026')).toBe('2026-11-24');
    expect(findDate('Admitted: 18/11/2026 Discharged: 24/11/2026')).toBe('2026-11-24');
    expect(findDate('Date of admission 18/11/2026\nDate of discharge 24/11/2026')).toBe('2026-11-24');
    expect(findDate('Admitted: 18/11/2026')).toBe('2026-11-18');
  });

  it('reads the prescriber', () => {
    expect(findPrescriber('Dr. Kavita Rao MD, DM   Date: 28/10/2026')).toBe('Dr. Kavita Rao');
    expect(findPrescriber('Referred by: Dr Suresh Menon')).toBe('Dr. Suresh Menon');
    expect(findPrescriber('Referred by the clinic\nDr. A. K. Sharma,')).toBe('Dr. A. K. Sharma');
    expect(findPrescriber('Dr. MBBS')).toBeNull();
    expect(findPrescriber('Dolo 650')).toBeNull();
  });

  it('classifies documents', () => {
    expect(findDocumentType(PRINTED_PRESCRIPTION)).toBe('prescription');
    expect(findDocumentType(LAB_REPORT)).toBe('lab_report');
    expect(findDocumentType('ECG report\nImpression: sinus rhythm')).toBe('test');
    expect(findDocumentType('ECG and lipid profile results')).toBe('lab_report');
    expect(findDocumentType('Discharge summary\nRx on discharge')).toBe('discharge_summary');
    expect(findDocumentType(PACK_LABEL)).toBe('other');
  });
});
