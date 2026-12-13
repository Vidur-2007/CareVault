// What families call a test, and what the report is called. Shared by the core and the mock
// (like labs.ts). Pure. Recorded in docs/contract-requests-core.md, request 4.

/** [what people type, what the record says]. The names on the right are matched inside titles and test names. */
const HOUSEHOLD: readonly (readonly [RegExp, readonly string[]])[] = [
  [/^(?:(?:blood |fasting |random )?(?:sugar|glucose)|diabetes|hb ?a1c|a1c|glycated ha?emoglobin)$/, ['HbA1c', 'Blood sugar', 'Glucose']],
  [/^(?:(?:bad |good |total )?cholesterol|lipids?|lipid profile|ldl|hdl|triglycerides?)$/, ['Lipid', 'Cholesterol']],
  [/^(?:thyroid|tsh|t3|t4)$/, ['Thyroid', 'TSH']],
  [/^(?:kidneys?|renal|creatinine|urea|kft|rft)$/, ['Kidney', 'Renal', 'Creatinine']],
  [/^(?:liver|lft|sgpt|sgot|bilirubin)$/, ['Liver']],
  [/^(?:ha?emoglobin|hb|cbc|blood count|anaemia|anemia|platelets?)$/, ['Complete blood count', 'CBC', 'Haemoglobin', 'Hemoglobin']],
  [/^(?:ecg|ekg|heart|heart trace|heart tracing)$/, ['ECG', 'Echo']],
  [/^(?:x ?ray|xrays?)$/, ['X-ray', 'Xray']],
];

// Words around the name of a test that say nothing about which test it is.
const FILLER = new Set(['my', 'the', 'a', 'test', 'tests', 'report', 'reports', 'result', 'results', 'level', 'levels', 'latest', 'last', 'recent', 'newest', 'profile', 'check', 'of', 'for']);

/** The test names meant by everyday words ('sugar test' → HbA1c, blood sugar), or null when it names no test. */
export function householdTests(text: string): readonly string[] | null {
  const words = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w && !FILLER.has(w));
  const said = words.join(' ');
  return HOUSEHOLD.find(([pattern]) => pattern.test(said))?.[1] ?? null;
}
