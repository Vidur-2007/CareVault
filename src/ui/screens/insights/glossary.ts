// A fixed glossary of abbreviations and terms found on prescriptions and lab reports. Each entry
// says what the term stands for or what is measured, in plain words. It never says what a value
// means for the patient: that is for the doctor. No model is involved.
export interface GlossaryEntry {
  term: string;
  /** Other spellings matched in text. */
  aliases: string[];
  meaning: string;
  group: 'Prescriptions' | 'Lab tests' | 'Units' | 'Reports';
}

export const GLOSSARY: GlossaryEntry[] = [
  // How often and when (prescriptions)
  { term: 'OD', aliases: ['o.d.', 'once daily'], meaning: 'Once a day.', group: 'Prescriptions' },
  { term: 'BD', aliases: ['b.d.', 'BID', 'b.i.d.', 'twice daily'], meaning: 'Twice a day.', group: 'Prescriptions' },
  { term: 'TDS', aliases: ['t.d.s.', 'TID', 't.i.d.'], meaning: 'Three times a day.', group: 'Prescriptions' },
  { term: 'QID', aliases: ['q.i.d.', 'QDS'], meaning: 'Four times a day.', group: 'Prescriptions' },
  { term: 'HS', aliases: ['h.s.'], meaning: 'At bedtime.', group: 'Prescriptions' },
  { term: 'AC', aliases: ['a.c.'], meaning: 'Before meals.', group: 'Prescriptions' },
  { term: 'PC', aliases: ['p.c.'], meaning: 'After meals.', group: 'Prescriptions' },
  { term: 'SOS', aliases: ['PRN', 'p.r.n.'], meaning: 'Only when needed, as the prescription says.', group: 'Prescriptions' },
  { term: '1-0-0', aliases: [], meaning: 'A dose pattern: morning – afternoon – night. 1-0-0 is one in the morning; 0-0-1 is one at night.', group: 'Prescriptions' },
  { term: 'Tab.', aliases: ['Tab'], meaning: 'Tablet.', group: 'Prescriptions' },
  { term: 'Cap.', aliases: ['Cap'], meaning: 'Capsule.', group: 'Prescriptions' },
  { term: 'Syp.', aliases: ['Syp', 'Syr.'], meaning: 'Syrup.', group: 'Prescriptions' },
  { term: 'Inj.', aliases: ['Inj'], meaning: 'Injection.', group: 'Prescriptions' },
  { term: 'Rx', aliases: [], meaning: 'The start of the list of prescribed medicines.', group: 'Prescriptions' },
  // Lab tests
  { term: 'HbA1c', aliases: ['Hb A1c', 'A1c', 'glycated haemoglobin', 'glycated hemoglobin'], meaning: 'A blood test that reflects the average blood sugar over roughly the past 2 to 3 months, given as a percentage.', group: 'Lab tests' },
  { term: 'Estimated average glucose', aliases: ['eAG'], meaning: 'The average blood sugar worked out from the HbA1c result.', group: 'Lab tests' },
  { term: 'Fasting glucose', aliases: ['FBS', 'fasting blood sugar', 'FPG'], meaning: 'Blood sugar measured after not eating, usually overnight.', group: 'Lab tests' },
  { term: 'PPBS', aliases: ['post prandial blood sugar', 'postprandial glucose'], meaning: 'Blood sugar measured about two hours after a meal.', group: 'Lab tests' },
  { term: 'Lipid profile', aliases: ['lipid panel'], meaning: 'A group of blood tests of fats in the blood: total cholesterol, LDL, HDL and triglycerides.', group: 'Lab tests' },
  { term: 'Total cholesterol', aliases: [], meaning: 'All the cholesterol measured in the blood sample.', group: 'Lab tests' },
  { term: 'LDL', aliases: ['LDL cholesterol', 'LDL-C'], meaning: 'Low-density lipoprotein cholesterol, one part of the cholesterol in the blood.', group: 'Lab tests' },
  { term: 'HDL', aliases: ['HDL cholesterol', 'HDL-C'], meaning: 'High-density lipoprotein cholesterol, one part of the cholesterol in the blood.', group: 'Lab tests' },
  { term: 'Triglycerides', aliases: ['TG'], meaning: 'A type of fat measured in the blood.', group: 'Lab tests' },
  { term: 'TSH', aliases: ['thyroid stimulating hormone'], meaning: 'Thyroid-stimulating hormone, measured to look at how the thyroid gland is working.', group: 'Lab tests' },
  { term: 'Free T4', aliases: ['FT4'], meaning: 'The thyroid hormone thyroxine that is not bound to proteins in the blood.', group: 'Lab tests' },
  { term: 'Creatinine', aliases: ['serum creatinine'], meaning: 'A waste product filtered by the kidneys, measured in the blood.', group: 'Lab tests' },
  { term: 'eGFR', aliases: ['estimated GFR'], meaning: 'Estimated glomerular filtration rate: a calculation from creatinine of how much blood the kidneys filter.', group: 'Lab tests' },
  { term: 'Urea', aliases: ['blood urea', 'BUN'], meaning: 'A waste product measured in the blood.', group: 'Lab tests' },
  { term: 'CBC', aliases: ['complete blood count', 'blood count'], meaning: 'Complete blood count: red cells, white cells, platelets and haemoglobin.', group: 'Lab tests' },
  { term: 'Haemoglobin', aliases: ['Hemoglobin', 'Hb', 'Hgb'], meaning: 'The protein in red blood cells that carries oxygen, measured in the blood.', group: 'Lab tests' },
  { term: 'Platelets', aliases: ['PLT'], meaning: 'Blood cells involved in clotting, counted in the blood sample.', group: 'Lab tests' },
  { term: 'ECG', aliases: ['EKG', 'electrocardiogram'], meaning: 'A recording of the electrical activity of the heart.', group: 'Lab tests' },
  { term: 'PR interval', aliases: [], meaning: 'A timing measured on an ECG, in milliseconds.', group: 'Lab tests' },
  { term: 'QRS duration', aliases: ['QRS'], meaning: 'A timing measured on an ECG, in milliseconds.', group: 'Lab tests' },
  // Units
  { term: 'mg/dL', aliases: [], meaning: 'Milligrams per decilitre: how much of a substance is in a tenth of a litre of blood.', group: 'Units' },
  { term: 'mmol/L', aliases: [], meaning: 'Millimoles per litre: another unit for the amount of a substance in blood. It is not the same scale as mg/dL.', group: 'Units' },
  { term: 'μIU/mL', aliases: ['µIU/mL', 'uIU/mL'], meaning: 'Micro international units per millilitre, used for hormones such as TSH.', group: 'Units' },
  { term: 'ng/dL', aliases: [], meaning: 'Nanograms per decilitre.', group: 'Units' },
  { term: 'g/dL', aliases: [], meaning: 'Grams per decilitre, used for haemoglobin.', group: 'Units' },
  { term: 'mg', aliases: [], meaning: 'Milligram, a thousandth of a gram.', group: 'Units' },
  { term: 'mcg', aliases: ['µg', 'μg'], meaning: 'Microgram, a thousandth of a milligram.', group: 'Units' },
  { term: 'ms', aliases: [], meaning: 'Milliseconds.', group: 'Units' },
  // Reports
  { term: 'Reference range', aliases: ['reference interval', 'normal range'], meaning: 'The range the laboratory prints beside a result. It depends on the laboratory and the method; the doctor reads a result against it.', group: 'Reports' },
  { term: 'Fasting', aliases: [], meaning: 'The sample was taken after not eating for some hours, usually overnight.', group: 'Reports' },
  { term: 'Specimen', aliases: ['sample'], meaning: 'What was tested, for example serum (the liquid part of blood) or whole blood.', group: 'Reports' },
  { term: 'Serum', aliases: [], meaning: 'The liquid part of blood after it has clotted.', group: 'Reports' },
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const matcher = (word: string) => new RegExp(`(^|[^A-Za-z0-9])${escape(word)}(?=$|[^A-Za-z0-9])`, word.length <= 3 ? '' : 'i');

/** The glossary entries whose term or spelling appears in the texts, in glossary order. Short abbreviations must match their case. */
export function termsIn(texts: readonly string[]): GlossaryEntry[] {
  const text = texts.join('\n');
  return GLOSSARY.filter((e) => [e.term, ...e.aliases].some((w) => matcher(w).test(text)));
}

/** Entries whose term, spelling or meaning contains the query, case ignored. */
export function searchGlossary(query: string): GlossaryEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return GLOSSARY;
  return GLOSSARY.filter((e) => [e.term, ...e.aliases, e.meaning].some((s) => s.toLowerCase().includes(q)));
}
