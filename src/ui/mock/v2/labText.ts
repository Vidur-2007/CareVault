// The text layer the mock "reads" from a lab report, chosen by file name like the other reading
// scenarios (./reading.ts). The lines are those printed on the shipped sample reports, so the mock
// and the real reader find the same results. A file with no match has no readable results.
const TEXTS: [RegExp, string][] = [
  [/lipid/i, `Test Result Reference range
Total cholesterol 186 mg/dL Below 200 mg/dL
LDL cholesterol 112 mg/dL Below 100 mg/dL
HDL cholesterol 46 mg/dL Above 40 mg/dL
Triglycerides 140 mg/dL Below 150 mg/dL`],
  [/hba1c/i, `Test | Result | Reference range
HbA1c | 7.1 % | Below 5.7 %
Estimated average glucose | 157 mg/dL`],
  [/thyroid/i, `Test Result Reference range
TSH 2.8 μIU/mL 0.4 to 4.0 μIU/mL
Free T4 1.2 ng/dL 0.8 to 1.8 ng/dL`],
  [/ecg/i, `Measurement Value
Heart rate 72 per minute
PR interval 160 ms
QRS duration 92 ms`],
  [/kidney/i, `Test Result Reference range
Creatinine 1.1 mg/dL 0.7 to 1.3 mg/dL
Urea 32 mg/dL 15 to 40 mg/dL
eGFR 68 mL/min/1.73 m² Above 60`],
  [/cbc|blood.count/i, `Test Result Reference range
Haemoglobin 13.4 g/dL 13.0 to 17.0 g/dL
Platelets 2.4 lakh/µL 1.5 to 4.0 lakh/µL`],
];

export function mockLabText(fileName: string): string {
  return TEXTS.find(([re]) => re.test(fileName))?.[1] ?? '';
}
