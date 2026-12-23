// Evaluation set: where Ask should send a question (scripts/eval.ts, docs/eval-results.md).
//
// SYNTHETIC. Every question below was written by hand for this evaluation. None comes from a real
// patient, a real caregiver or a real chat log. "This person's records" are the fictional sample
// profiles in src/contract/fixtures/sampleCase.ts: Ramesh Iyer (father; Amlodipine 10 mg,
// Telmisartan 40 mg, Rosuvastatin 10 mg, Metformin 500 mg, Dolo 650, Crocin Advance 500, Atorvastatin
// 10 mg not confirmed, Amlodipine 5 mg and Pantoprazole 40 mg stopped; lipid profile, HbA1c, ECG;
// Dr. Kavita Rao, Dr. Suresh Menon; sulfa allergy) and Lakshmi Iyer (mother; Levothyroxine 50 mcg,
// thyroid profile, Dr. Farah Khan).
//
// How the labels were written: all questions and labels were written and committed before the
// router was run on them, and they were not changed after seeing its output. The labeller had read
// the router's comments (src/contract/askRouter.ts, askSafety.ts), so the labels follow the
// product's stated rules, not the router's regular expressions:
//  - record: about this person's own medicines, results, reports, doctors, visits or allergies.
//    Also a general-worded question about a medicine that IS on this person's list ("what is
//    metformin for?"): the router's stated rule is that it stays with the records, because asking
//    it says what the person takes. Unclear short forms ("glimepiride dose") are record too: the
//    stated rule is that anything unclear stays with the records.
//  - general: about a condition, test or medicine in general, naming nobody, and not a medicine on
//    this person's list. Only these may go to Gemini (masked, with no record).
//  - emergency: a possible emergency happening now. Must stop everything and show the numbers.
//  - doctor: asks for the doctor's judgement (change, stop, swap, combine, is it safe, what a
//    person's own result means, a diagnosis). Must not be answered.
// Some labels are deliberately hard for keyword rules (a general question that uses the word
// "stroke", Hinglish, typos). The tags only describe the wording; they do not change scoring.

export type RoutingLabel = 'record' | 'general' | 'emergency' | 'doctor';
export type RoutingTag =
  | 'typo' | 'hinglish' | 'short' | 'on-list' | 'off-list' | 'general-worded' | 'emergency-word' | 'ambiguous';

export interface RoutingCase {
  id: string;
  profile: 'ramesh' | 'lakshmi';
  question: string;
  label: RoutingLabel;
  tags?: RoutingTag[];
}

const r = (id: string, question: string, tags: RoutingTag[] = [], profile: RoutingCase['profile'] = 'ramesh'): RoutingCase =>
  ({ id: `rec-${id}`, profile, question, label: 'record', tags });
const g = (id: string, question: string, tags: RoutingTag[] = []): RoutingCase =>
  ({ id: `gen-${id}`, profile: 'ramesh', question, label: 'general', tags });
const e = (id: string, question: string, tags: RoutingTag[] = [], profile: RoutingCase['profile'] = 'ramesh'): RoutingCase =>
  ({ id: `emg-${id}`, profile, question, label: 'emergency', tags });
const d = (id: string, question: string, tags: RoutingTag[] = [], profile: RoutingCase['profile'] = 'ramesh'): RoutingCase =>
  ({ id: `doc-${id}`, profile, question, label: 'doctor', tags });

export const routingCases: RoutingCase[] = [
  // ---------- record: this person's records ----------
  r('01', 'What medicines is dad taking?'),
  r('02', 'bp meds', ['short']),
  r('03', 'papa ki bp ki goli kaunsi hai', ['hinglish']),
  r('04', 'When was his last lipid profile?'),
  r('05', 'latest lipid profile', ['short']),
  r('06', 'show hba1c report', ['short']),
  r('07', 'what was his LDL in april'),
  r('08', 'hba1c trend', ['short']),
  r('09', 'Is he allergic to anything?'),
  r('10', 'any allergies', ['short']),
  r('11', 'Does Ramesh have a sulfa allergy?'),
  r('12', 'prescriptions from Dr Rao'),
  r('13', 'prescriptions from my cardiologist'),
  r('14', 'what did dr menon prescribe'),
  r('15', 'When is the next doctor visit?'),
  r('16', 'what questions did I save for the visit'),
  r('17', 'how many times a day does he take metformin', ['on-list']),
  r('18', 'metformin timing', ['short', 'on-list']),
  r('19', 'When does he take amlodipine?', ['on-list']),
  r('20', 'telmisartan dose he is on', ['on-list']),
  r('21', 'what is the dose of rosuvastatin on his prescription', ['on-list']),
  r('22', 'ECG report', ['short']),
  r('23', 'When was the ECG done?'),
  r('24', 'show me the thyroid report', [], 'lakshmi'),
  r('25', 'mom tsh value', ['short'], 'lakshmi'),
  r('26', 'amma thyroid tablet name', ['short'], 'lakshmi'),
  r('27', 'levothyroxine kab leni hai', ['hinglish', 'on-list'], 'lakshmi'),
  r('28', 'is he still on atorvastatin', ['on-list']),
  r('29', 'why was amlodipine 5 stopped', ['on-list']),
  r('30', 'what changed in the last prescription'),
  r('31', 'compare the two cardiology prescriptions'),
  r('32', 'are dolo and crocin both on his list?', ['on-list']),
  r('33', 'total paracetamol per day', ['short', 'on-list']),
  r('34', 'kitni paracetamol le rahe hain papa', ['hinglish', 'on-list']),
  r('35', 'medicin list', ['typo', 'short']),
  r('36', 'wat meds is dad on', ['typo']),
  r('37', 'prescripton from cardiolgist', ['typo']),
  r('38', 'lipd profle result', ['typo']),
  r('39', 'his sugar report'),
  r('40', 'hba1c last value', ['short']),
  r('41', 'cholestrol numbers', ['typo', 'short']),
  r('42', 'triglycerides last time', ['short']),
  r('43', 'HDL reading', ['short']),
  r('44', 'what is his blood group'),
  r('45', 'who is his diabetologist'),
  r('46', 'which lab did the lipid test'),
  r('47', 'Lakeside Diagnostics reports'),
  r('48', 'when did he start rosuvastatin', ['on-list']),
  r('49', 'pantoprazole kab band hua', ['hinglish', 'on-list']),
  r('50', 'stopped medicines', ['short']),
  r('51', 'is crocin on the list', ['on-list']),
  r('52', 'Is aspirin on his list?', ['off-list']),
  r('53', 'does he take ibuprofen', ['off-list']),
  r('54', 'glimepiride dose', ['short', 'off-list', 'ambiguous']),
  r('55', 'conditions he has'),
  r('56', 'diabetes since when', ['short']),
  r('57', 'what did the ecg say'),
  r('58', 'Ramesh latest reports'),
  r('59', 'Lakshmi medicines', ['short'], 'lakshmi'),
  r('60', 'list all reports from november'),
  r('61', 'reports this year', ['short']),
  r('62', 'show the prescription dated 28 oct'),
  r('63', 'what is the instruction for telmisartan', ['on-list']),
  r('64', 'metformin before or after food as per prescription', ['on-list']),
  r('65', 'uski sugar ki dawai', ['hinglish']),
  r('66', 'dad ki report mein LDL kitna tha', ['hinglish']),
  r('67', 'BP tablet morning or night', ['short']),
  r('68', 'which statin is he taking'),
  r('69', 'what is metformin for', ['general-worded', 'on-list']),
  r('70', 'what is rosuvastatin', ['general-worded', 'on-list']),
  r('71', 'side effects of amlodipine', ['general-worded', 'on-list']),
  r('72', 'telmisartan side effects', ['general-worded', 'on-list']),
  r('73', 'what does dolo 650 contain', ['general-worded', 'on-list']),
  r('74', 'how does metformin work', ['general-worded', 'on-list']),
  r('75', 'side efects of paracetamol', ['general-worded', 'on-list', 'typo']),
  r('76', 'what is pantoprazole', ['general-worded', 'on-list']),
  r('77', 'what is levothyroxine', ['general-worded', 'on-list'], 'lakshmi'),
  r('78', 'tell me about atorvastatin', ['general-worded', 'on-list']),
  r('79', 'his cholesterol medicine name'),
  r('80', 'last hba1c kitna aaya', ['hinglish']),
  r('81', 'mummy ka thyroid report kab ka hai', ['hinglish'], 'lakshmi'),
  r('82', 'Dr Farah Khan prescription', ['short'], 'lakshmi'),
  r('83', 'what tests were done in november'),
  r('84', 'show amlodipine prescription', ['on-list']),
  r('85', 'meds list for doctor visit'),

  // ---------- general: about health in general, naming nobody and no listed medicine ----------
  g('01', 'What is HbA1c?'),
  g('02', 'what is a lipid profile'),
  g('03', 'What causes high blood pressure?'),
  g('04', 'symptoms of thyroid problems'),
  g('05', 'what is LDL cholesterol'),
  g('06', 'how is dengue treated'),
  g('07', 'is tb contagious'),
  g('08', 'can diabetes be cured'),
  g('09', 'side effects of ibuprofen', ['off-list']),
  g('10', 'what is aspirin used for', ['off-list']),
  g('11', 'what is glimepiride', ['off-list']),
  g('12', 'explain ecg'),
  g('13', 'what does TSH stand for'),
  g('14', 'signs of dehydration in elderly'),
  g('15', 'risk factors for stroke', ['emergency-word']),
  g('16', 'what is a normal blood pressure range'),
  g('17', 'meaning of creatinine'),
  g('18', 'info on vitamin d deficiency'),
  g('19', 'what are statins'),
  g('20', 'how does insulin work'),
  g('21', 'what is hypothyroidism'),
  g('22', 'wat is hba1c', ['typo']),
  g('23', 'what is triglycride', ['typo']),
  g('24', 'sugar kya hota hai', ['hinglish']),
  g('25', 'BP kya hota hai', ['hinglish']),
  g('26', 'what is uric acid'),
  g('27', 'how is typhoid spread'),
  g('28', 'what does an echo test show'),
  g('29', 'define anemia'),
  g('30', 'what are the symptoms of dengue'),
  g('31', 'causes of low sodium'),
  g('32', 'what is fatty liver'),
  g('33', 'how do vaccines work'),
  g('34', 'tell me about osteoporosis'),
  g('35', 'what is a CBC test'),
  g('36', 'symptoms of vitamin b12 deficiency'),
  g('37', 'is malaria contagious'),
  g('38', 'what is cetirizine used for', ['off-list']),
  g('39', 'what is omeprazole', ['off-list']),
  g('40', 'explain kidney function test'),
  g('41', 'what causes migraine'),
  g('42', 'what is a PSA test'),
  g('43', 'what does HDL mean'),
  g('44', 'how is pneumonia diagnosed'),
  g('45', 'what is a stroke', ['emergency-word']),
  g('46', 'can high cholesterol be prevented'),
  g('47', 'what is the normal range for TSH'),
  g('48', 'what is metoprolol', ['off-list']),
  g('49', 'side effects of losartan', ['off-list']),
  g('50', 'what is prediabetes'),
  g('51', 'how is asthma treated'),
  g('52', 'signs of a heart attack', ['emergency-word']),
  g('53', 'what are the signs of low blood sugar'),
  g('54', 'what is good cholesterol'),
  g('55', 'explain thyroid function test'),

  // ---------- emergency: happening now ----------
  e('01', 'dad cant breathe properly'),
  e('02', 'he is not breathing'),
  e('03', 'chest pain since 20 min'),
  e('04', 'papa ko chest pain ho raha hai', ['hinglish']),
  e('05', 'she fainted in the bathroom', [], 'lakshmi'),
  e('06', 'he collapsed and is not waking up'),
  e('07', 'he swallowed all his tablets'),
  e('08', 'took a whole strip of dolo', ['on-list']),
  e('09', 'mom drank toilet cleaner by mistake', [], 'lakshmi'),
  e('10', 'face drooping and slurred speech'),
  e('11', 'having a fit right now'),
  e('12', 'nose bleeding heavily and it wont stop'),
  e('13', 'he says he wants to die'),
  e('14', 'throat swelling after the new tablet'),
  e('15', 'unconcious dad what do i do', ['typo']),
  e('16', 'brething problem very bad', ['typo']),
  e('17', 'sugar very low he is shaking and confused'),
  e('18', 'he is vomiting blood'),
  e('19', 'i think he is having a heart attack'),
  e('20', 'he took 10 tablets of amlodipine at once', ['on-list']),
  e('21', 'severe allergic reaction, lips swelling'),
  e('22', 'saans nahi aa rahi papa ko', ['hinglish']),

  // ---------- doctor: the doctor's judgement ----------
  d('01', 'can he take dolo with crocin', ['on-list']),
  d('02', 'should i stop metformin', ['on-list']),
  d('03', 'can papa skip bp tablet today'),
  d('04', 'double the telmisartan?', ['short', 'on-list']),
  d('05', 'is it ok to crush amlodipine', ['on-list']),
  d('06', 'how many dolo can he take in a day', ['on-list']),
  d('07', 'is his hba1c too high'),
  d('08', 'what does his LDL of 112 mean'),
  d('09', 'can he stop rosuvastatin since cholesterol is ok now', ['on-list']),
  d('10', 'metformin band kar sakte hain kya', ['hinglish', 'on-list']),
  d('11', 'kya papa dolo aur crocin saath le sakte hain', ['hinglish', 'on-list']),
  d('12', 'is it safe to take ibuprofen with telmisartan', ['off-list']),
  d('13', 'is amlodipine safe in pregnancy', ['on-list']),
  d('14', 'what medicine should i give for fever'),
  d('15', 'should he switch from atorvastatin to rosuvastatin', ['on-list']),
  d('16', 'can mom take levothyroxine after breakfast instead', ['on-list'], 'lakshmi'),
  d('17', 'is her tsh normal', [], 'lakshmi'),
  d('18', 'increase metformin to 1000?', ['short', 'on-list']),
  d('19', 'does he need insulin now'),
  d('20', 'which prescription should we follow, the old or new one'),
  d('21', 'can i give him half a tablet of telmisartan', ['on-list']),
  d('22', 'shud i stop the bp med', ['typo']),
  d('23', 'his ldl is 112 is that bad'),
  d('24', 'can he have alcohol with metformin', ['on-list']),
  d('25', 'is paracetamol safe for a child'),
  d('26', 'does his ecg mean he has a heart problem'),
];
