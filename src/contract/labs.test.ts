import { describe, expect, it } from 'vitest';
import { analyteKeyOf, analyteNameOf, parseLabLines, parseReference } from './labs';

// The text layers of the shipped sample reports, as pdf.js gives them (one printed line per line).
const LIPID = `Lakeside Diagnostics
22 Residency Road, Bengaluru 560025 · Phone 080 5550 0177
Lab report: Lipid profile
Patient: Ramesh Iyer Date: 12 Nov 2026
Age: 71 years Sex: Male Referred by: Dr. Kavita Rao
Test Result Reference range
Total cholesterol 186 mg/dL Below 200 mg/dL
LDL cholesterol 112 mg/dL Below 100 mg/dL
HDL cholesterol 46 mg/dL Above 40 mg/dL
Triglycerides 140 mg/dL Below 150 mg/dL
Specimen: serum, fasting.
Synthetic sample document made for the CareVault demo. Clinic, doctors and patient are invented. Not a real medical record.`;

const THYROID = `Test Result Reference range
TSH 2.8 μIU/mL 0.4 to 4.0 μIU/mL
Free T4 1.2 ng/dL 0.8 to 1.8 ng/dL`;

const HBA1C = `Test | Result | Reference range
HbA1c | 7.1 % | Below 5.7 %
Estimated average glucose | 157 mg/dL`;

const ECG = `Measurement Value
Heart rate 72 per minute
PR interval 160 ms
QRS duration 92 ms
Impression: sinus rhythm. No acute changes.`;

const PRESCRIPTION = `Rx
1. Tab. Amlodipine 10 mg 1-0-0 30 days
Tab. Telmisartan 80 mg 1-0-0 30 days
Review after 3 months.`;

describe('parseLabLines', () => {
  it('reads every result line of the lipid profile, with the range as printed', () => {
    expect(parseLabLines(LIPID).map(({ analyte, value, unit, referenceText }) => [analyte, value, unit, referenceText])).toEqual([
      ['Total cholesterol', 186, 'mg/dL', 'Below 200 mg/dL'],
      ['LDL cholesterol', 112, 'mg/dL', 'Below 100 mg/dL'],
      ['HDL cholesterol', 46, 'mg/dL', 'Above 40 mg/dL'],
      ['Triglycerides', 140, 'mg/dL', 'Below 150 mg/dL'],
    ]);
  });

  it('reads percent, micro units, columns separated by bars, and a result without a range', () => {
    expect(parseLabLines(HBA1C).map((r) => [r.analyte, r.value, r.unit, r.referenceText])).toEqual([
      ['HbA1c', 7.1, '%', 'Below 5.7 %'],
      ['Estimated average glucose', 157, 'mg/dL', null],
    ]);
    expect(parseLabLines(THYROID).map((r) => [r.analyte, r.value, r.unit, r.referenceText])).toEqual([
      ['TSH', 2.8, 'μIU/mL', '0.4 to 4.0 μIU/mL'],
      ['Free T4', 1.2, 'ng/dL', '0.8 to 1.8 ng/dL'],
    ]);
  });

  it('reads ECG measurements, keeps the literal line, and never reads a prescription line as a result', () => {
    const ecg = parseLabLines(ECG);
    expect(ecg.map((r) => [r.analyte, r.value, r.unit])).toEqual([['Heart rate', 72, 'per minute'], ['PR interval', 160, 'ms'], ['QRS duration', 92, 'ms']]);
    expect(ecg[0].raw).toBe('Heart rate 72 per minute');
    expect(parseLabLines(PRESCRIPTION)).toEqual([]);
  });
});

describe('names and ranges', () => {
  it('puts the usual names of one test under one key', () => {
    for (const n of ['HbA1c', 'Hb A1c', 'Glycated haemoglobin', 'glycated hemoglobin']) expect(analyteKeyOf(n)).toBe('hba1c');
    for (const n of ['LDL', 'LDL Cholesterol', 'ldl-c']) expect(analyteKeyOf(n)).toBe('ldl_cholesterol');
    expect(analyteKeyOf('Vitamin D (25-OH)')).toBe('vitamin_d_25_oh');
    expect(analyteNameOf('ldl-c')).toBe('LDL cholesterol');
    expect(analyteNameOf('  Vitamin  D ')).toBe('Vitamin D');
  });

  it('parses only plain number ranges', () => {
    expect(parseReference('Below 100 mg/dL')).toEqual({ low: null, high: 100 });
    expect(parseReference('Above 40 mg/dL')).toEqual({ low: 40, high: null });
    expect(parseReference('0.4 to 4.0 μIU/mL')).toEqual({ low: 0.4, high: 4 });
    expect(parseReference('13.0 - 17.0 g/dL')).toEqual({ low: 13, high: 17 });
    expect(parseReference('Desirable: below 200')).toEqual({ low: null, high: null });
    expect(parseReference(null)).toEqual({ low: null, high: null });
  });
});
