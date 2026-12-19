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

  // The results a carer most needs are the flagged ones. Each style below is printed by Indian labs.
  const rows = (text: string) => parseLabLines(text).map((r) => [r.analyte, r.value, r.unit, r.referenceText]);

  it('reads a result with a high or low flag after the value, in a flag column, with a star or with an arrow', () => {
    expect(rows('Haemoglobin 10.2 L g/dL 12.0 - 15.0\nHbA1c 8.1 H % 4.0 - 5.6')).toEqual([
      ['Haemoglobin', 10.2, 'g/dL', '12.0 - 15.0'],
      ['HbA1c', 8.1, '%', '4.0 - 5.6'],
    ]);
    expect(rows('Red cell count 1.8 L M/mcL 4.7-6.1\nHaemoglobin 6.5 L** g/dL 14.0-18.0')).toEqual([
      ['Red cell count', 1.8, 'M/mcL', '4.7-6.1'],
      ['Haemoglobin', 6.5, 'g/dL', '14.0-18.0'],
    ]);
    expect(rows('Sodium 131* mmol/L 136 - 145\nTSH 6.8 ↑ μIU/mL 0.27 - 4.2\nVitamin B12 182 ↓ pg/mL 211 - 911')).toEqual([
      ['Sodium', 131, 'mmol/L', '136 - 145'],
      ['TSH', 6.8, 'μIU/mL', '0.27 - 4.2'],
      ['Vitamin B12', 182, 'pg/mL', '211 - 911'],
    ]);
    expect(rows('Potassium 5.9 mmol/L High 3.5 - 5.1')).toEqual([['Potassium', 5.9, 'mmol/L', '3.5 - 5.1']]);
  });

  it('reads a result with the flag before the value under the test name, not as a new test', () => {
    expect(rows('HAEMOGLOBIN H 16 g/dl 12 - 15\nLymphocyte H 45 % 20 - 40\nSerum Creatinine L 0.5 mg/dl 0.6 - 1.1')).toEqual([
      ['Haemoglobin', 16, 'g/dl', '12 - 15'],
      ['Lymphocyte', 45, '%', '20 - 40'],
      ['Creatinine', 0.5, 'mg/dl', '0.6 - 1.1'],
    ]);
  });

  it('keeps the printed line, flag and all, as the raw text', () => {
    expect(parseLabLines('Haemoglobin 10.2 L g/dL 12.0 - 15.0')[0].raw).toBe('Haemoglobin 10.2 L g/dL 12.0 - 15.0');
  });

  it('does not take a unit or a name for a flag', () => {
    expect(rows('Chloride 109 mEq/L 101 - 109\nVitamin D 32 ng/mL 30 - 100\nFree T3 3.1 pg/mL 2.3 - 4.2')).toEqual([
      ['Chloride', 109, 'mEq/L', '101 - 109'],
      ['Vitamin D', 32, 'ng/mL', '30 - 100'],
      ['Free T3', 3.1, 'pg/mL', '2.3 - 4.2'],
    ]);
  });

  it('reads thousands commas, Indian grouping, and the units cumm, Pg, /HPF and mL/min/1.73m2', () => {
    expect(rows('Total Leukocyte Count 12,000 cumm 4,000 - 11,000\nPlatelet count 1,50,000 /cumm 1,50,000 - 4,10,000')).toEqual([
      ['Total Leukocyte Count', 12000, 'cumm', '4,000 - 11,000'],
      ['Platelet count', 150000, '/cumm', '1,50,000 - 4,10,000'],
    ]);
    expect(rows('Mean Cell Haemoglobin, MCH 27.5 Pg 27 - 32\nPus cells 02 /HPF\nGFR Estimated 105 mL/min/1.73m2 >59')).toEqual([
      ['Mean Cell Haemoglobin, MCH', 27.5, 'Pg', '27 - 32'],
      ['Pus cells', 2, '/HPF', null],
      ['GFR Estimated', 105, 'mL/min/1.73m2', '>59'],
    ]);
    expect(rows('P.D.W. 14 fL 9.6 - 15.2\nR.B.C. 01 /HPF')).toEqual([['P.D.W.', 14, 'fL', '9.6 - 15.2'], ['R.B.C.', 1, '/HPF', null]]);
    expect(rows('Vitamin B12; Cyanocobalamin 711.00 pg/mL 211.00 - 911.00')).toEqual([['Vitamin B12; Cyanocobalamin', 711, 'pg/mL', '211.00 - 911.00']]);
  });

  it('does not save a value printed with > or < as a plain number, and does not read a decimal comma', () => {
    // There is no field for "greater than"; saving 8 for ">8.00" would change what the report says.
    expect(parseLabLines('T3, Total >8.00 ng/mL 0.60 - 1.81\nTSH <0.01 μIU/mL 0.35 - 5.50')).toEqual([]);
    expect(parseLabLines('Haemoglobin 12,5 g/dL 12 - 15')).toEqual([]);
  });

  it('skips a note under a table that happens to hold a number and a percent sign', () => {
    expect(parseLabLines('minimum between 6-10 pm . The variation is of the order of 50% . hence time of the day has')).toEqual([]);
    expect(parseLabLines('The test is repeated when the value is between 5 % and 6 %')).toEqual([]);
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
