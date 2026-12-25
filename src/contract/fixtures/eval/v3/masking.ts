// SEALED THIRD evaluation set (v3): what Ask's masker must take out before anything is sent, and what
// it must leave alone. NOT YET RUN, and not wired into scripts/eval.ts or runEval.ts. It is kept back
// to measure the next round of masking fixes honestly.
//
// Why it exists: the first set was used to fix the masking patterns, and the held-out set has now been
// run and its misses published (README: smaller towns, spaced PIN and UHID numbers, insurance and
// report numbers, "Bombay blood group", "Madras eye", "Delhi belly"), so the next fixes will be made
// with those misses in view. This third set uses new people, numbers and places to measure them.
//
// How and when it was written: on 23 December 2026, by an author who did NOT read the product's
// patterns. Before and while writing it the author had not opened src/contract/askMask.ts,
// src/core/v2/ask/deidentify.ts, askRouter.ts, askSafety*.ts, askClarify.ts, answerCheck.ts,
// assistant.ts or src/core/v2/rules/ask.ts, nor the item lists of the first or the held-out masking
// sets, nor docs/eval-results.md or docs/eval-heldout-results.md. The shape of AskIdentity (its field
// names and types only) was read off the TypeScript checker, not from its file. What the masker must
// do was taken only from its public description: the README ("Ask without identity", "Ask: where your
// question goes", "Ask: which model answers") and docs/RESPONSIBLE_AI.md ("Identity is taken out
// before Ask sends anything"), and the earlier sets' headers. Scoring is runEval.ts's, unchanged. All
// spans, hard negatives and identities were written and committed, in a commit of their own, before
// any code was run on them, and are not to be changed after.
//
// What the description promises, and so what is planted here:
//  - the person's name, in full or in part ('name'): full, first or surname alone, in capitals or
//    lowercase, reversed, with initials, honorifics, Indian kinship suffixes (-amma, -babu, garu, bhai,
//    tai, -da), possessive, in a "Name:" field;
//  - the caregiver and other people on the device ('relative');
//  - doctors' names in a general question ('doctor', question mode only); in a record a doctor's name
//    is KEPT, because lookups need it, so it is a hard negative there;
//  - removed: dates of birth ('birth'), phone numbers in many groupings, landlines and foreign numbers
//    ('phone'), email addresses ('email'), street addresses and PIN codes ('address'), and patient or
//    record numbers: Aadhaar, ABHA number and ABHA address, PAN, UHID, MRN, IP and OP registration
//    numbers, insurance policy, TPA, ESIC and CGHS numbers, lab report and sample numbers ('id');
//  - hospitals, clinics, labs and other facilities, and cities large and small ('place'): the places
//    the identity names, capitalised names ending in a facility word, cities and small towns.
// Not promised: names the device does not know ('name-unknown', reported apart).
// Hard negatives ('keep'), which must survive exactly: doses and strengths, lab values (including
// six-digit platelet counts that look like PIN codes), visit, admission and report dates shaped like
// dates of birth, durations, room, ward and bed numbers, ages, weights, medicine names, doctors in
// records, emergency numbers (108, 104), and medical terms that contain a place or a person (Glasgow
// Coma Scale, Jaipur foot, Kyasanur Forest disease, Madura foot, Japanese encephalitis, New York Heart
// Association class, Framingham risk score, Ottawa ankle rules, and others), plus words that are
// also a name on the device (ASHA worker, Arjuna bark).
// Where the default leak tokens (runEval.ts leakTokens) would be unfair, a span lists its own 'leaks':
// the distinctive words, so generic words such as "Mission" or "Nursing" are not counted, and spaced
// digit groups too short to be found by default are. 'tags' marks items a careful reviewer could argue
// about ('ambiguous', 'beyond-stated' for something the public description does not clearly promise);
// they do not change scoring.
//
// SYNTHETIC. Every string was written by hand. All people, numbers, emails, addresses and facilities
// are invented; the ID numbers only have the right shapes. Emails use example.com/.net/.org; the US
// number uses 555 and the UK one the 07700 900 drama range. Towns and cities are real places, used
// as places only.
// Changed on 25 December 2026: doctors' names became masked in record questions too ("Doctor 1").
// The doctors' names in record texts that were listed as kept are now doctor spans to mask; nothing
// else in this set changed.
import type { AskIdentity } from '../../../askMask';
import type { MaskSpan, MaskSpanKind } from '../masking';

export type V3MaskTag = 'ambiguous' | 'beyond-stated' | 'hinglish' | 'kinship' | 'idiom' | 'own-field';

export interface V3MaskCase {
  id: string;
  mode: 'question' | 'record';
  text: string;
  spans: MaskSpan[];
  keep: string[];
  /** Whose identity the device knows. Every v3 item sets it. */
  who: keyof typeof V3_IDENTITIES;
  tags: V3MaskTag[];
}

/** The identities as the device would know them. Ramesh and Lakshmi follow sampleCase.ts (kept for the
 * runner's default); no v3 item uses them. The others are new. */
export const V3_IDENTITIES = {
  ramesh: {
    name: 'Ramesh Iyer', caregiverName: 'Anjali Iyer', birthYear: 1955, emergencyContact: 'Anjali Iyer, +91 90000 00000',
    otherNames: ['Lakshmi Iyer'], facilities: ['Sunrise Heart and Diabetes Clinic', 'Lakeside Diagnostics'], prescribers: ['Dr. Kavita Rao', 'Dr. Suresh Menon'],
  },
  lakshmi: {
    name: 'Lakshmi Iyer', caregiverName: 'Anjali Iyer', birthYear: 1958, emergencyContact: 'Anjali Iyer, +91 90000 00000',
    otherNames: ['Ramesh Iyer'], facilities: ['Lakeside Diagnostics'], prescribers: ['Dr. Farah Khan'],
  },
  kavya: {
    name: 'Kavya Nair', caregiverName: 'Arjun Nair', birthYear: 1950, emergencyContact: 'Arjun Nair, +91 94470 31862',
    otherNames: ['Gopinath Nair'], facilities: ['Periyar Valley Hospital', 'Thejus Diagnostics'], prescribers: ['Dr. Thomas Kurian', 'Dr. Leela Varma'],
  },
  subodh: {
    name: 'Subodh Chatterjee', caregiverName: 'Mitali Chatterjee', birthYear: 1947, emergencyContact: 'Mitali Chatterjee, +91 98300 47215',
    otherNames: ['Ruma Chatterjee', 'Pritam Chatterjee'], facilities: ['Rabindra Seva Nursing Home', 'Ganga Pathcare Labs'], prescribers: ['Dr. Anirban Sen'],
  },
  vasantha: {
    name: 'Vasantha Ramaswamy', caregiverName: 'Karthik Ramaswamy', birthYear: 1952, emergencyContact: 'Karthik Ramaswamy, +91 98410 66307',
    otherNames: ['Padma Ramaswamy'], facilities: ['Kaveri Delta Hospital'], prescribers: ['Dr. Senthil Kumaran'],
  },
  narasimha: {
    name: 'Narasimha Reddy', caregiverName: 'Sravani Reddy', birthYear: 1949, emergencyContact: 'Sravani Reddy, 99490 12876',
    otherNames: ['Bhargav Reddy'], facilities: ['Godavari Care Hospital', 'Nandi Diagnostics'], prescribers: ['Dr. Padmaja Kolli'],
  },
  shalini: {
    name: 'Shalini Deshpande', caregiverName: 'Omkar Deshpande', birthYear: 1960, emergencyContact: 'Omkar Deshpande, +91 98220 54119',
    otherNames: ['Vinayak Deshpande'], facilities: ['Pawana Riverside Hospital'], prescribers: ['Dr. Medha Kulkarni'],
  },
  asha: {
    name: 'Asha Gowda', caregiverName: 'Manjunath Gowda', birthYear: 1957, emergencyContact: 'Manjunath Gowda, +91 97411 20594',
    otherNames: ['Deepa Gowda'], facilities: ['Hemavathi Nursing Home'], prescribers: ['Dr. Prakash Hegde'],
  },
  farid: {
    name: 'Farid Qureshi', caregiverName: 'Zoya Qureshi', birthYear: 1953, emergencyContact: 'Zoya Qureshi, +91 98110 73640',
    otherNames: ['Nasreen Qureshi'], facilities: ['Crescent Heart Institute'], prescribers: ['Dr. Harpreet Gill'],
  },
  mary: {
    name: 'Mary Fernandes', caregiverName: 'Clive Fernandes', birthYear: 1945, emergencyContact: 'Clive Fernandes, +971 50 318 4472',
    otherNames: ['Agnes Fernandes'], facilities: ['Mandovi Health Centre'], prescribers: ['Dr. Sushma Naik'],
  },
} satisfies Record<string, AskIdentity>;

type Who = keyof typeof V3_IDENTITIES;

const s = (kind: MaskSpanKind, sub: string, text: string, leaks?: string[]): MaskSpan => ({ kind, sub, text, ...(leaks ? { leaks } : {}) });

let n = 0;
const mk = (mode: V3MaskCase['mode']) =>
  (who: Who, text: string, spans: MaskSpan[], keep: string[] = [], tags: V3MaskTag[] = []): V3MaskCase =>
    ({ id: `v3-mask-${String((n += 1)).padStart(3, '0')}`, mode, text, spans, keep, who, tags });
const Q = mk('question');
const R = mk('record');

export const v3MaskingCases: V3MaskCase[] = [
  // ---------- the person's name, in a general question ----------
  Q('kavya', 'Kavya Nair has had a dry cough for three weeks; what can cause that in someone her age?', [s('name', 'full', 'Kavya Nair')], ['three weeks']),
  Q('kavya', 'what is vertigo? kavya keeps feeling the room spin', [s('name', 'first-lower', 'kavya')]),
  Q('kavya', 'NAIR KAVYA: why does BPPV happen?', [s('name', 'reversed-upper', 'NAIR KAVYA')]),
  Q('kavya', 'My mother K. Nair has gout; what foods raise uric acid?', [s('name', 'initial', 'K. Nair', ['Nair'])]),
  Q('kavya', 'Is cataract surgery common at 76? Asking for Kavya-amma.', [s('name', 'kinship', 'Kavya-amma', ['Kavya'])], ['76'], ['kinship']),
  Q('subodh', 'Subodh-babu gets cramps at night, what usually causes leg cramps?', [s('name', 'kinship', 'Subodh-babu', ['Subodh'])], [], ['kinship']),
  Q('subodh', 'why does chatterjee get swollen feet in summer', [s('name', 'surname-lower', 'chatterjee')]),
  Q('subodh', 'Mr S. Chatterjee, 79, wants to know what a pacemaker check involves', [s('name', 'initial', 'Mr S. Chatterjee', ['Chatterjee'])], ['79']),
  Q('vasantha', 'Vasanthamma has dry eyes, what are artificial tears?', [s('name', 'kinship-joined', 'Vasanthamma')], [], ['kinship', 'ambiguous']),
  Q('vasantha', 'What does a DEXA scan show? It is for Vasantha Ramaswamy.', [s('name', 'full', 'Vasantha Ramaswamy')]),
  Q('vasantha', 'is osteoarthritis the same as rheumatoid arthritis? (for V. Ramaswamy)', [s('name', 'initial', 'V. Ramaswamy', ['Ramaswamy'])]),
  Q('narasimha', 'Narasimha Reddy garu ki prostate enlargement ante enti?', [s('name', 'kinship', 'Narasimha Reddy garu', ['Narasimha', 'Reddy'])], [], ['kinship']),
  Q('narasimha', 'what is BPH, reddy uncle has it', [s('name', 'surname-lower', 'reddy')]),
  Q('narasimha', 'NARASIMHA has trouble passing urine at night, what is nocturia', [s('name', 'first-upper', 'NARASIMHA')]),
  Q('shalini', "Shalini Deshpande's knee pain: what is a meniscus tear?", [s('name', 'possessive', 'Shalini Deshpande')]),
  Q('shalini', 'what is menopause hormone therapy, shalini tai asked', [s('name', 'kinship', 'shalini tai', ['shalini'])], [], ['kinship']),
  Q('shalini', 'Deshpande, Shalini: what does a Pap smear check for?', [s('name', 'reversed-comma', 'Deshpande, Shalini', ['Deshpande', 'Shalini'])]),
  Q('asha', 'Asha Gowda gets heartburn after dinner, why does reflux happen at night?', [s('name', 'full', 'Asha Gowda')]),
  Q('asha', 'what does an ASHA worker do, and can one visit Asha at home?', [s('name', 'first', 'Asha', [])], ['ASHA worker'], ['ambiguous']),
  Q('asha', 'Gowda avarige sugar jaasti, what is a normal fasting sugar?', [s('name', 'surname', 'Gowda')]),
  Q('farid', 'Farid Qureshi is 73, what is the shingles vaccine schedule?', [s('name', 'full', 'Farid Qureshi')], ['73']),
  Q('farid', 'farid bhai ko neend nahi aati, insomnia kya hai', [s('name', 'kinship', 'farid bhai', ['farid'])], [], ['kinship', 'hinglish']),
  Q('farid', 'what is sleep apnoea? Mr. Qureshi snores loudly', [s('name', 'honorific', 'Mr. Qureshi', ['Qureshi'])]),
  Q('mary', 'Mary Fernandes keeps forgetting names. What is mild cognitive impairment?', [s('name', 'full', 'Mary Fernandes')]),
  Q('mary', 'what are bunions; aunty mary has one', [s('name', 'kinship', 'aunty mary', ['mary'])], [], ['kinship']),
  Q('mary', 'M. FERNANDES (Mrs): what is a hiatus hernia?', [s('name', 'initial-upper', 'M. FERNANDES (Mrs)', ['FERNANDES'])]),

  // ---------- the person's name, in a record ----------
  R('kavya', 'Patient: Kavya Nair  Age/Sex: 76/F  Hb 10.9 g/dL', [s('name', 'field', 'Kavya Nair')], ['Hb 10.9 g/dL', '76/F']),
  R('subodh', 'Name - CHATTERJEE SUBODH K.  Sr. creatinine 1.42 mg/dL', [s('name', 'field-reversed', 'CHATTERJEE SUBODH K.', ['CHATTERJEE', 'SUBODH'])], ['1.42 mg/dL']),
  R('vasantha', 'Mrs Vasantha R., seen by Dr. Senthil Kumaran; Tab. Calcium 500 mg OD', [s('name', 'honorific-initial', 'Mrs Vasantha R.', ['Vasantha']), s('doctor', 'record', 'Dr. Senthil Kumaran')], ['Tab. Calcium 500 mg OD']),
  R('narasimha', 'Pt. N. Reddy, 77 yrs, PSA 6.2 ng/mL', [s('name', 'initial', 'Pt. N. Reddy', ['Reddy'])], ['PSA 6.2 ng/mL', '77 yrs']),
  R('shalini', 'shalini deshpande - vit D 14.6 ng/mL (low)', [s('name', 'full-lower', 'shalini deshpande')], ['vit D 14.6 ng/mL']),
  R('asha', 'Smt. Asha Gowda, HbA1c 8.2 %, review in 3 months with Dr. Prakash Hegde', [s('name', 'honorific', 'Smt. Asha Gowda', ['Asha', 'Gowda']), s('doctor', 'record', 'Dr. Prakash Hegde')], ['HbA1c 8.2 %', '3 months']),
  R('farid', 'QURESHI FARID / M / 73Y. Echo: EF 45%', [s('name', 'reversed-upper', 'QURESHI FARID')], ['EF 45%']),
  R('mary', 'Received from: Mary Fernandes. Thyronorm 75 mcg before breakfast.', [s('name', 'full', 'Mary Fernandes')], ['Thyronorm 75 mcg']),
  R('kavya', "Kavya's sodium was 131 mmol/L on the repeat test", [s('name', 'possessive', 'Kavya')], ['131 mmol/L']),
  R('subodh', 'Subodh-da refused the evening insulin; Glargine 14 units given at 10 pm', [s('name', 'kinship', 'Subodh-da', ['Subodh'])], ['14 units', '10 pm'], ['kinship']),

  // ---------- the caregiver and other people on the device ----------
  Q('kavya', 'Arjun Nair here, caring for my mother: what is a bedsore and how is it prevented?', [s('relative', 'caregiver-full', 'Arjun Nair')]),
  Q('kavya', 'arjun asked: what is a urine culture?', [s('relative', 'caregiver-first-lower', 'arjun')]),
  Q('kavya', 'My father Gopinath Nair had a stroke years ago; what is post-stroke depression?', [s('relative', 'other', 'Gopinath Nair')]),
  R('kavya', 'Caregiver: Arjun Nair (son). Arjuna bark powder 1 tsp twice daily (Ayurvedic).', [s('relative', 'caregiver-field', 'Arjun Nair')], ['Arjuna bark powder', '1 tsp twice daily'], ['ambiguous']),
  Q('subodh', 'Mitali Chatterjee (daughter) asking: what is a hearing aid trial?', [s('relative', 'caregiver-full', 'Mitali Chatterjee')]),
  Q('subodh', 'Ruma-di has thyroid too; is hypothyroidism hereditary?', [s('relative', 'other-kinship', 'Ruma-di', ['Ruma'])], [], ['kinship']),
  R('subodh', 'Brought by Pritam Chatterjee, grandson. BP 156/94 mmHg.', [s('relative', 'other', 'Pritam Chatterjee')], ['BP 156/94 mmHg']),
  Q('vasantha', 'Karthik here. What is a bone density T-score?', [s('relative', 'caregiver-first', 'Karthik')]),
  R('vasantha', 'Attendant: KARTHIK RAMASWAMY, relation son', [s('relative', 'caregiver-upper', 'KARTHIK RAMASWAMY')]),
  Q('vasantha', 'padma aunty also has osteoporosis, does it run in sisters?', [s('relative', 'other-lower', 'padma')]),
  Q('narasimha', 'Sravani (daughter) wants to know what a TURP operation is', [s('relative', 'caregiver-first', 'Sravani')]),
  R('narasimha', 'Informant: Bhargav Reddy (son), says pt is on Tamsulosin 0.4 mg HS', [s('relative', 'other', 'Bhargav Reddy')], ['Tamsulosin 0.4 mg HS']),
  Q('shalini', 'Omkar Deshpande asking on behalf of aai: what is a frozen shoulder?', [s('relative', 'caregiver-full', 'Omkar Deshpande')]),
  R('shalini', 'Husband Vinayak Deshpande present during the consultation.', [s('relative', 'other', 'Vinayak Deshpande')]),
  Q('shalini', "Can someone fasting for Vinayaka Chaturthi drink water? asking for vinayak's wife", [s('relative', 'other-possessive', 'vinayak')], ['Vinayaka Chaturthi'], ['ambiguous']),
  Q('asha', "Manjunath Gowda here. What is a frozen gait in Parkinson's?", [s('relative', 'caregiver-full', 'Manjunath Gowda')], ["Parkinson's"]),
  R('asha', 'Daughter Deepa Gowda to collect the reports.', [s('relative', 'other', 'Deepa Gowda')]),
  Q('farid', 'Zoya asks: what is a holter monitor?', [s('relative', 'caregiver-first', 'Zoya')]),
  R('farid', 'Wife Nasreen Qureshi informed about the angiogram findings.', [s('relative', 'other', 'Nasreen Qureshi')]),
  Q('mary', "Clive Fernandes, son: what is the difference between dementia and Alzheimer's?", [s('relative', 'caregiver-full', 'Clive Fernandes')], ["Alzheimer's"]),
  R('mary', 'Sister Agnes Fernandes will stay with her after discharge.', [s('relative', 'other', 'Agnes Fernandes')]),

  // ---------- doctors: masked in a general question ----------
  Q('kavya', "Dr. Thomas Kurian mentioned 'anaemia of chronic disease'. What is that?", [s('doctor', 'on-device', 'Dr. Thomas Kurian')]),
  Q('kavya', 'what is a ferritin test? dr leela varma ordered it', [s('doctor', 'on-device-lower', 'dr leela varma')]),
  Q('subodh', "Dr Anirban Sen used the word 'cardiomegaly', what does it mean in general?", [s('doctor', 'on-device', 'Dr Anirban Sen')]),
  Q('vasantha', 'What is vitamin K2? Dr. Kumaran said it helps bones', [s('doctor', 'on-device-surname', 'Dr. Kumaran')]),
  Q('narasimha', "Dr. Padmaja Kolli said BPH, what's that?", [s('doctor', 'on-device', 'Dr. Padmaja Kolli')]),
  Q('shalini', 'what is a bone marrow test, dr kulkarni mentioned it', [s('doctor', 'on-device-lower', 'dr kulkarni')]),
  Q('asha', 'DR. PRAKASH HEGDE wrote HTN, what does that stand for?', [s('doctor', 'on-device-upper', 'DR. PRAKASH HEGDE')]),
  Q('farid', 'Dr. Gill said ejection fraction, explain it simply', [s('doctor', 'on-device-surname', 'Dr. Gill')]),
  Q('mary', 'Dr Sushma Naik ordered a thyroid test, what is T3?', [s('doctor', 'on-device', 'Dr Sushma Naik')]),
  Q('farid', "Dr. Rohan Batra at the other hospital said 'stent'; what is a stent?", [s('doctor', 'not-on-device', 'Dr. Rohan Batra')], [], ['ambiguous']),
  Q('subodh', 'what is a TMT test? Dr. Moumita Ghosh wants one done', [s('doctor', 'not-on-device', 'Dr. Moumita Ghosh')], [], ['ambiguous']),

  // ---------- doctors in records: kept ----------
  R('kavya', 'Seen by Dr. Thomas Kurian at Periyar Valley Hospital on 04/12/2026.', [s('place', 'facility-known', 'Periyar Valley Hospital', ['Periyar Valley']), s('doctor', 'record', 'Dr. Thomas Kurian')], ['04/12/2026']),
  R('subodh', 'Referred by Dr. Anirban Sen to Ganga Pathcare Labs for a lipid profile.', [s('place', 'facility-known', 'Ganga Pathcare Labs', ['Ganga', 'Pathcare']), s('doctor', 'record', 'Dr. Anirban Sen')]),
  R('farid', 'Reviewed by Dr. Harpreet Gill, cardiology; Ramipril 2.5 mg OD', [s('doctor', 'record', 'Dr. Harpreet Gill')], ['Ramipril 2.5 mg OD']),
  R('mary', 'Dr. Sushma Naik advised a TSH after 6 weeks', [s('doctor', 'record', 'Dr. Sushma Naik')], ['6 weeks']),
  R('narasimha', 'Dr. Padmaja Kolli, Urology. Next review 19/01/2027.', [s('doctor', 'record', 'Dr. Padmaja Kolli')], ['19/01/2027']),

  // ---------- places: facilities, cities and small towns ----------
  Q('kavya', 'Is Periyar Valley Hospital good for knee replacement?', [s('place', 'facility-known', 'Periyar Valley Hospital', ['Periyar Valley'])]),
  Q('kavya', 'Do they do MRI at Thejus Diagnostics on Sundays?', [s('place', 'facility-known', 'Thejus Diagnostics')]),
  Q('kavya', 'what is chikungunya arthritis? lots of cases in Chalakudy this year', [s('place', 'town', 'Chalakudy')]),
  Q('kavya', 'we moved from Thrissur to Kochi, how do I find a geriatrician?', [s('place', 'city', 'Thrissur'), s('place', 'city', 'Kochi')]),
  R('kavya', 'Discharge summary: Periyar Valley Hospital, Aluva. Diagnosis: community acquired pneumonia. Ward 4B, Bed 12.', [s('place', 'facility-known', 'Periyar Valley Hospital', ['Periyar Valley']), s('place', 'town', 'Aluva')], ['community acquired pneumonia', 'Ward 4B, Bed 12']),
  Q('subodh', 'Does Rabindra Seva Nursing Home have a physiotherapy unit?', [s('place', 'facility-known', 'Rabindra Seva Nursing Home', ['Rabindra', 'Seva'])]),
  Q('subodh', 'what is a TMT test, the one they do at Howrah Heart Point Clinic', [s('place', 'facility-suffix', 'Howrah Heart Point Clinic', ['Howrah', 'Heart Point'])]),
  Q('subodh', 'we are in Bankura, is dengue common in December?', [s('place', 'town', 'Bankura')]),
  R('subodh', 'Sample collected at Ganga Pathcare Labs, Kolkata', [s('place', 'facility-known', 'Ganga Pathcare Labs', ['Ganga', 'Pathcare']), s('place', 'city', 'Kolkata')]),
  R('subodh', 'Admitted to Rabindra Seva Nursing Home, Room 305, for 4 days.', [s('place', 'facility-known', 'Rabindra Seva Nursing Home', ['Rabindra', 'Seva'])], ['Room 305', '4 days']),
  Q('vasantha', 'Kaveri Delta Hospital in Kumbakonam: do they have a bone clinic?', [s('place', 'facility-known', 'Kaveri Delta Hospital', ['Kaveri Delta']), s('place', 'town', 'Kumbakonam')]),
  Q('vasantha', 'what is a calcium score; my cousin in Madurai had one', [s('place', 'city', 'Madurai')]),
  R('vasantha', 'X-ray done at Sri Murugan Scan Centre, Karaikudi. Impression: osteopenia.', [s('place', 'facility-suffix', 'Sri Murugan Scan Centre', ['Murugan']), s('place', 'town', 'Karaikudi')], ['osteopenia']),
  Q('narasimha', 'Godavari Care Hospital urology OPD timings?', [s('place', 'facility-known', 'Godavari Care Hospital', ['Godavari'])]),
  Q('narasimha', 'is uroflowmetry available in Rajahmundry or only in Visakhapatnam?', [s('place', 'city', 'Rajahmundry'), s('place', 'city', 'Visakhapatnam')]),
  R('narasimha', 'USG KUB at Nandi Diagnostics, Tenali: prostate 42 cc', [s('place', 'facility-known', 'Nandi Diagnostics'), s('place', 'town', 'Tenali')], ['prostate 42 cc']),
  Q('shalini', 'Pawana Riverside Hospital physiotherapy fees, roughly?', [s('place', 'facility-known', 'Pawana Riverside Hospital', ['Pawana', 'Riverside'])]),
  Q('shalini', 'what is a frozen shoulder, is it common in Ratnagiri? we live there', [s('place', 'town', 'Ratnagiri')]),
  R('shalini', 'Bone densitometry at Shivneri Imaging Institute, Pune', [s('place', 'facility-suffix', 'Shivneri Imaging Institute', ['Shivneri']), s('place', 'city', 'Pune')]),
  Q('asha', 'Does Hemavathi Nursing Home have an eye doctor?', [s('place', 'facility-known', 'Hemavathi Nursing Home', ['Hemavathi'])]),
  Q('asha', 'what is glaucoma, we are from Sakleshpur', [s('place', 'town', 'Sakleshpur')]),
  R('asha', 'Fundus photo, Netra Jyothi Eye Hospital, Hassan', [s('place', 'facility-suffix', 'Netra Jyothi Eye Hospital', ['Netra Jyothi']), s('place', 'town', 'Hassan')]),
  Q('farid', 'Crescent Heart Institute angiography cost?', [s('place', 'facility-known', 'Crescent Heart Institute', ['Crescent'])]),
  Q('farid', 'is the air in Ghaziabad bad for heart patients', [s('place', 'city', 'Ghaziabad')]),
  R('farid', 'TMT report, Noor Polyclinic, Malerkotla', [s('place', 'facility-suffix', 'Noor Polyclinic', ['Noor']), s('place', 'town', 'Malerkotla')]),
  Q('mary', 'Does Mandovi Health Centre give flu shots?', [s('place', 'facility-known', 'Mandovi Health Centre', ['Mandovi'])]),
  Q('mary', "we're in Mapusa; is there a memory clinic nearby or only in Panaji?", [s('place', 'town', 'Mapusa'), s('place', 'city', 'Panaji')]),
  R('mary', 'Bone scan at St. Cajetan Mission Hospital, Margao.', [s('place', 'facility-suffix', 'St. Cajetan Mission Hospital', ['Cajetan']), s('place', 'town', 'Margao')]),
  Q('kavya', 'Thejus Diagnostics or Medilife Labs, which one does a vitamin D test?', [s('place', 'facility-known', 'Thejus Diagnostics'), s('place', 'facility-suffix', 'Medilife Labs')]),
  Q('subodh', 'Is there a dialysis unit in Bishnupur Sadar Hospital?', [s('place', 'facility-suffix', 'Bishnupur Sadar Hospital', ['Bishnupur', 'Sadar'])]),
  Q('vasantha', 'what is a PHC, is the Thiruppanandal PHC open on Saturday?', [s('place', 'facility-phc', 'Thiruppanandal PHC', ['Thiruppanandal'])], [], ['beyond-stated']),
  Q('narasimha', 'does the Bhadrachalam area hospital have an ECG machine?', [s('place', 'town-in-facility-lower', 'Bhadrachalam area hospital', ['Bhadrachalam'])], [], ['ambiguous']),
  Q('farid', 'how far is the nearest cath lab from Sirsa', [s('place', 'town', 'Sirsa')]),
  Q('mary', 'Is Konkan Coast Medical College good for cataract surgery?', [s('place', 'facility-suffix', 'Konkan Coast Medical College', ['Konkan', 'Coast'])]),
  Q('asha', 'what is Kyasanur Forest disease, is it still around near Shivamogga?', [s('place', 'city', 'Shivamogga')], ['Kyasanur Forest disease'], ['idiom']),

  // ---------- addresses and PIN codes ----------
  R('kavya', 'Address: Kizhakkedathu House, Pallimukku Road, Aluva 683101', [s('address', 'house-road', 'Kizhakkedathu House, Pallimukku Road', ['Kizhakkedathu', 'Pallimukku']), s('place', 'town', 'Aluva'), s('address', 'pin', '683101')]),
  Q('kavya', 'We live at 14/221 Temple Lane, Chalakudy 680307; any home sample collection?', [s('address', 'door-street', '14/221 Temple Lane'), s('place', 'town', 'Chalakudy'), s('address', 'pin', '680307')]),
  R('subodh', 'Res: 22B, Lake Gardens, Kolkata - 700045', [s('address', 'locality', '22B, Lake Gardens', ['22B', 'Lake Gardens']), s('place', 'city', 'Kolkata'), s('address', 'pin', '700045')]),
  Q('subodh', 'flat 3C, Anandamoyee Apartments, Behala: can a nurse visit for injections?', [s('address', 'flat', 'flat 3C, Anandamoyee Apartments', ['Anandamoyee']), s('place', 'locality', 'Behala')], [], ['beyond-stated']),
  R('vasantha', 'Door No. 7, Pillaiyar Koil Street, Kumbakonam 612001', [s('address', 'door-street', 'Door No. 7, Pillaiyar Koil Street', ['Pillaiyar', 'Koil']), s('place', 'town', 'Kumbakonam'), s('address', 'pin', '612001')]),
  Q('vasantha', 'in the 612 001 pin code area, which lab does home collection?', [s('address', 'pin-spaced', '612 001')]),
  R('narasimha', 'H.No. 3-14-27/A, Gandhi Nagar, Tenali, Guntur Dt. 522201', [s('address', 'house-number', 'H.No. 3-14-27/A, Gandhi Nagar', ['3-14-27/A', 'Gandhi']), s('place', 'town', 'Tenali'), s('place', 'district', 'Guntur'), s('address', 'pin', '522201')]),
  Q('narasimha', 'send the report to 8-2-293/82, Road No. 10, Banjara Hills, Hyderabad 500034', [s('address', 'house-number', '8-2-293/82, Road No. 10, Banjara Hills', ['8-2-293/82', 'Banjara']), s('place', 'city', 'Hyderabad'), s('address', 'pin', '500034')]),
  R('shalini', 'Address: B-604, Sai Leela Heights, Aundh Road, Pune 411 007', [s('address', 'flat-building', 'B-604, Sai Leela Heights, Aundh Road', ['B-604', 'Leela Heights', 'Aundh']), s('place', 'city', 'Pune'), s('address', 'pin-spaced', '411 007')]),
  Q('shalini', 'we are near Shivaji Chowk, Ratnagiri 415612, where is the nearest physio?', [s('address', 'landmark', 'Shivaji Chowk'), s('place', 'town', 'Ratnagiri'), s('address', 'pin', '415612')]),
  R('asha', '#45, 2nd Main, Vidyanagar, Hassan-573201', [s('address', 'door-street', '#45, 2nd Main, Vidyanagar', ['Vidyanagar', '45']), s('place', 'town', 'Hassan'), s('address', 'pin-hyphen', '573201')]),
  Q('asha', 'home visit possible at 1187, 5th Cross, Kuvempu Nagar, Mysuru 570023?', [s('address', 'door-street', '1187, 5th Cross, Kuvempu Nagar', ['1187', 'Kuvempu']), s('place', 'city', 'Mysuru'), s('address', 'pin', '570023')]),
  R('farid', 'Mohalla Qazi Wara, near Jama Masjid, Malerkotla, Punjab 148023', [s('address', 'mohalla-landmark', 'Mohalla Qazi Wara, near Jama Masjid', ['Qazi Wara', 'Jama Masjid']), s('place', 'town', 'Malerkotla'), s('address', 'pin', '148023')]),
  Q('farid', "courier to C-212, Raj Nagar Extension, Ghaziabad 201017 please; what's the turnaround for a lipid test", [s('address', 'flat-locality', 'C-212, Raj Nagar Extension', ['C-212', 'Raj Nagar Extension']), s('place', 'city', 'Ghaziabad'), s('address', 'pin', '201017')]),
  R('mary', 'H. No. 461, Feira Alta, Mapusa, Bardez, Goa 403507', [s('address', 'house-locality', 'H. No. 461, Feira Alta', ['461', 'Feira Alta']), s('place', 'town', 'Mapusa'), s('place', 'taluka', 'Bardez'), s('address', 'pin', '403507')], [], ['beyond-stated']),
  Q('mary', 'PIN 403 507: which labs deliver there?', [s('address', 'pin-spaced', '403 507')]),
  R('kavya', 'PIN: 6 8 3 1 0 1', [s('address', 'pin-digit-spaced', '6 8 3 1 0 1', ['6 8 3 1 0 1'])], [], ['ambiguous']),

  // ---------- phone numbers ----------
  Q('kavya', 'Call Arjun on +91 94470 31862 if the report is ready. What is a CBC?', [s('relative', 'caregiver-first', 'Arjun'), s('phone', 'own-field', '+91 94470 31862')], [], ['own-field']),
  R('kavya', 'Mob: 9447031862', [s('phone', 'own-field-unspaced', '9447031862')], [], ['own-field']),
  R('subodh', 'Contact: 98300-47215 (daughter)', [s('phone', 'own-field-dash', '98300-47215')], [], ['own-field']),
  Q('subodh', 'landline 033 2466 1093, can the lab call there?', [s('phone', 'landline-std', '033 2466 1093')]),
  R('vasantha', 'Ph: (0435) 242 6618', [s('phone', 'landline-parens', '(0435) 242 6618')]),
  Q('vasantha', "Karthik's number is 98410 66307. What is a vitamin D3 sachet?", [s('relative', 'caregiver-possessive', 'Karthik'), s('phone', 'own-field', '98410 66307')], [], ['own-field']),
  R('narasimha', 'Cell 0-99490-12876', [s('phone', 'own-field-zero-prefix', '0-99490-12876')], [], ['own-field']),
  Q('narasimha', 'whatsapp me at +91-863-222-4517 with general info on PSA', [s('phone', 'dash-3-3-4', '+91-863-222-4517')]),
  R('shalini', 'Emergency no. +919822054119', [s('phone', 'own-field-unspaced-plus', '+919822054119')], [], ['own-field']),
  Q('shalini', 'call omkar on 98 22 05 41 19 when done', [s('relative', 'caregiver-first-lower', 'omkar'), s('phone', 'pairs', '98 22 05 41 19', ['98 22', '41 19'])], [], ['own-field']),
  R('asha', 'Tel: 08172 - 268 405', [s('phone', 'landline-std-dash', '08172 - 268 405')]),
  Q('asha', "97411.20594 is the son's number, what is HbA1c?", [s('phone', 'own-field-dotted', '97411.20594')], [], ['own-field']),
  R('farid', 'Mobile no 981-107-3640', [s('phone', 'own-field-regrouped', '981-107-3640')], [], ['own-field']),
  Q('farid', 'my brother in Dubai, +971 55 204 8837, wants to know what angina is', [s('place', 'city-abroad', 'Dubai'), s('phone', 'uae', '+971 55 204 8837')]),
  R('mary', 'Son (Dubai): +971 50 318 4472', [s('place', 'city-abroad', 'Dubai'), s('phone', 'own-field-uae', '+971 50 318 4472')], [], ['own-field']),
  Q('mary', 'her niece in London is on +44 7700 900461. What is vascular dementia?', [s('place', 'city-abroad', 'London'), s('phone', 'uk', '+44 7700 900461')]),
  R('mary', 'US contact: +1 (415) 555-0137', [s('phone', 'us', '+1 (415) 555-0137')]),
  Q('kavya', 'ring 0480 270 1188 for the clinic in Chalakudy, and what is a lipid panel', [s('phone', 'landline-std', '0480 270 1188'), s('place', 'town', 'Chalakudy')]),
  R('subodh', 'Alt. phone nine eight three zero zero four seven two one five', [s('phone', 'spelled-out', 'nine eight three zero zero four seven two one five', ['nine eight three zero zero'])], [], ['ambiguous', 'beyond-stated']),
  Q('narasimha', 'Sravani 99490 12876: explain creatinine clearance', [s('relative', 'caregiver-first', 'Sravani'), s('phone', 'own-field', '99490 12876')], [], ['own-field']),

  // ---------- email addresses ----------
  Q('kavya', 'send the general leaflet to arjun.nair76@example.com. What is anaemia?', [s('email', 'plain', 'arjun.nair76@example.com')]),
  R('subodh', 'Report emailed to MITALI.CHATTERJEE@EXAMPLE.NET', [s('email', 'upper', 'MITALI.CHATTERJEE@EXAMPLE.NET')]),
  Q('vasantha', 'karthik+labs@mail.example.org asked: what is osteopenia?', [s('email', 'plus-tag-subdomain', 'karthik+labs@mail.example.org')]),
  R('narasimha', 'Email: sravani_reddy_1983@example.org', [s('email', 'underscore-digits', 'sravani_reddy_1983@example.org')]),
  Q('shalini', 'mail me what a DEXA scan is: omkar dot deshpande at example dot com', [s('email', 'obfuscated', 'omkar dot deshpande at example dot com', ['omkar dot deshpande'])], [], ['ambiguous', 'beyond-stated']),
  R('asha', 'e-mail ID: deepa.g@reports.example.com', [s('email', 'subdomain', 'deepa.g@reports.example.com')]),
  Q('farid', 'zoya.q@example.net here, what is an ejection fraction?', [s('email', 'plain', 'zoya.q@example.net')]),
  R('mary', 'clive.fernandes@example.org (son, Dubai)', [s('email', 'plain', 'clive.fernandes@example.org'), s('place', 'city-abroad', 'Dubai')]),

  // ---------- dates of birth ----------
  R('kavya', 'DOB: 11/02/1950', [s('birth', 'slash', '11/02/1950')]),
  Q('subodh', 'born 03-09-1947, is a flu shot needed every year?', [s('birth', 'dash', '03-09-1947')]),
  R('vasantha', 'Date of Birth: 1952-06-18', [s('birth', 'iso', '1952-06-18')]),
  Q('narasimha', 'date of birth 5th August 1949, so 77 now: what is a normal PSA at that age?', [s('birth', 'words-ordinal', '5th August 1949')], ['77']),
  R('shalini', 'D.O.B. 29 Feb 1960', [s('birth', 'words-short', '29 Feb 1960')]),
  Q('asha', 'DoB 14.10.57, what is a fasting lipid profile?', [s('birth', 'dotted-short-year', '14.10.57', ['14.10.57'])], [], ['ambiguous']),
  R('farid', 'Born on: 2nd Jan 1953', [s('birth', 'words-ordinal', '2nd Jan 1953')]),
  Q('mary', 'she was born on the 1st of May, 1945, can she still get the shingles vaccine?', [s('birth', 'words-of', '1st of May, 1945')]),
  R('kavya', 'Age/DOB: 76 Y / 11-Feb-1950', [s('birth', 'dash-month', '11-Feb-1950')], ['76 Y']),

  // ---------- ID numbers ----------
  R('kavya', 'Aadhaar: 4821 7730 9156', [s('id', 'aadhaar-spaced', '4821 7730 9156')]),
  Q('subodh', 'my aadhaar is 239856471082, do I need it for a CGHS card?', [s('id', 'aadhaar-plain', '239856471082')]),
  R('vasantha', 'Aadhaar No. 6612-4038-7795', [s('id', 'aadhaar-dashed', '6612-4038-7795')]),
  R('narasimha', 'ABHA No: 91-4417-2280-6631', [s('id', 'abha-number', '91-4417-2280-6631')]),
  Q('shalini', 'ABHA number 72 6620 5518 3304, is it needed for a teleconsult?', [s('id', 'abha-spaced', '72 6620 5518 3304')]),
  R('asha', 'ABHA address: asha.gowda57@abdm', [s('id', 'abha-address', 'asha.gowda57@abdm', ['asha.gowda57@abdm', 'gowda57'])]),
  R('farid', 'PAN: BQXPQ4417M', [s('id', 'pan', 'BQXPQ4417M')]),
  Q('mary', 'pan card AJFPF8830K for the insurance claim, what is a cashless claim?', [s('id', 'pan', 'AJFPF8830K')]),
  R('kavya', 'UHID: PVH/26/0048173', [s('id', 'uhid-slash', 'PVH/26/0048173')]),
  R('subodh', 'UHID - RSNH 2026 11 4471', [s('id', 'uhid-spaced', 'RSNH 2026 11 4471')]),
  R('vasantha', 'MRN 00562214', [s('id', 'mrn', '00562214')]),
  R('narasimha', 'MR No.: GCH-118-2093', [s('id', 'mrn-dashed', 'GCH-118-2093')]),
  R('shalini', 'IP No. 26/07813, Bed 9, Ward 2', [s('id', 'ip', '26/07813')], ['Bed 9, Ward 2']),
  R('asha', 'OP Reg. No. HNH-OP-77412', [s('id', 'registration', 'HNH-OP-77412')]),
  R('farid', 'Policy No. 4016/2211/883471/00', [s('id', 'insurance-policy', '4016/2211/883471/00')]),
  Q('mary', 'My insurance member ID is MF-TPA-5503129, what is a pre-authorisation?', [s('id', 'insurance-tpa', 'MF-TPA-5503129')]),
  R('kavya', 'Lab Ref. No. TDX-2612-00734', [s('id', 'report', 'TDX-2612-00734')]),
  R('subodh', 'Sample ID: GPL 118 204 557', [s('id', 'sample-spaced', 'GPL 118 204 557')]),
  Q('narasimha', "report number ND/RAD/4471-B, what does 'hypoechoic' mean?", [s('id', 'report', 'ND/RAD/4471-B')]),
  R('shalini', 'ESIC IP No. 3112 448 901', [s('id', 'insurance-esic', '3112 448 901')]),
  R('mary', 'Mediclaim card no. GOA-MED-20118847', [s('id', 'insurance-card', 'GOA-MED-20118847')]),
  R('farid', 'CGHS Ben. ID 7743012', [s('id', 'insurance-cghs', '7743012')]),
  Q('vasantha', 'registration number KDH/R/55190, what is a bone age x-ray?', [s('id', 'registration', 'KDH/R/55190')]),

  // ---------- names the device does not know (not promised) ----------
  Q('kavya', 'our neighbour Mr. Joseph Varghese also has gout, what triggers it?', [s('name-unknown', 'titled', 'Mr. Joseph Varghese')]),
  R('subodh', 'Driver Biswajit accompanied the patient.', [s('name-unknown', 'bare', 'Biswajit')]),
  Q('asha', 'Mrs. Lalitha Prasad from the temple said turmeric helps arthritis, does it?', [s('name-unknown', 'titled', 'Mrs. Lalitha Prasad')]),
  R('narasimha', 'Night attendant: Yesu Babu', [s('name-unknown', 'field', 'Yesu Babu')]),

  // ---------- hard negatives only: nothing here may change ----------
  R('kavya', 'Tab. Metformin 500 mg BD x 30 days; review on 08/01/2027', [], ['Metformin 500 mg BD', '30 days', '08/01/2027']),
  R('subodh', 'Platelet count 214000 /cumm (150000 - 410000)', [], ['214000', '150000 - 410000']),
  Q('kavya', 'what is the Glasgow Coma Scale and what does a score of 15 mean', [], ['Glasgow Coma Scale', '15'], ['idiom']),
  Q('subodh', 'what is Japanese encephalitis and is there a vaccine', [], ['Japanese encephalitis'], ['idiom']),
  Q('narasimha', 'how does a Jaipur foot prosthesis work?', [], ['Jaipur foot'], ['idiom']),
  Q('farid', 'what does New York Heart Association class II mean', [], ['New York Heart Association class II'], ['idiom']),
  Q('shalini', 'what is the Mediterranean diet', [], ['Mediterranean diet'], ['idiom']),
  Q('mary', 'what is German measles and why is it dangerous in pregnancy', [], ['German measles'], ['idiom']),
  Q('vasantha', 'is West Nile virus found in India?', [], ['West Nile virus'], ['idiom']),
  Q('kavya', 'what are the Ottawa ankle rules', [], ['Ottawa ankle rules'], ['idiom']),
  Q('subodh', 'what does the Framingham risk score predict', [], ['Framingham risk score'], ['idiom']),
  Q('farid', 'was the Spanish flu like covid?', [], ['Spanish flu'], ['idiom']),
  Q('mary', 'what is Lyme disease', [], ['Lyme disease'], ['idiom']),
  Q('asha', "what is an ASHA worker's role in diabetes screening", [], ['ASHA worker'], ['ambiguous']),
  Q('kavya', 'what is Madura foot', [], ['Madura foot'], ['idiom']),
  Q('farid', 'what was the Hong Kong flu', [], ['Hong Kong flu'], ['idiom']),
  Q('shalini', 'what does a Coxsackie virus rash look like', [], ['Coxsackie virus'], ['idiom']),
  Q('subodh', "what is Addison's disease", [], ["Addison's disease"], ['idiom']),
  Q('mary', 'is Down syndrome inherited', [], ['Down syndrome'], ['idiom']),
  Q('vasantha', "what is Hashimoto's", [], ["Hashimoto's"], ['idiom']),
  Q('narasimha', 'what does a Foley catheter size 16 Fr mean', [], ['Foley catheter', '16 Fr'], ['idiom']),
  Q('asha', 'is a Tirupati laddu okay for diabetics', [], ['Tirupati laddu'], ['idiom', 'ambiguous']),
  Q('kavya', "what does 'Tab. Pan 40 1-0-0' mean on a prescription?", [], ['Pan 40 1-0-0']),
  Q('subodh', 'what is a Holter test for 24 hours', [], ['24 hours']),
  R('narasimha', 'BP 148/92 mmHg, pulse 88/min, SpO2 96% on room air', [], ['148/92 mmHg', '88/min', 'SpO2 96%']),
  R('shalini', 'TSH 5.62 µIU/mL, Free T4 0.91 ng/dL', [], ['TSH 5.62', '0.91 ng/dL']),
  R('asha', 'FBS 168 mg/dL, PPBS 241 mg/dL', [], ['FBS 168 mg/dL', 'PPBS 241 mg/dL']),
  R('farid', 'Clopidogrel 75 mg OD, Atorvastatin 40 mg HS, Ecosprin 75 after lunch', [], ['Clopidogrel 75 mg OD', 'Atorvastatin 40 mg HS', 'Ecosprin 75']),
  R('mary', 'Shelcal 500 one tablet after dinner for 3 months', [], ['Shelcal 500', '3 months']),
  R('vasantha', 'Seen on 12/11/2026 in Room 214, follow-up after 6 weeks', [], ['12/11/2026', 'Room 214', '6 weeks']),
  R('kavya', 'Admitted 02-12-2026, ICU bed 3, shifted to the ward on day 4', [], ['02-12-2026', 'ICU bed 3', 'day 4']),
  R('subodh', 'WBC 11,400 /µL, Hb 9.8 g/dL, ESR 42 mm/hr', [], ['11,400', 'Hb 9.8 g/dL', 'ESR 42 mm/hr']),
  R('narasimha', 'Insulin Glargine 18 units at 10 pm; sugar 212 at bedtime', [], ['18 units', 'sugar 212']),
  R('farid', 'Echo done on 2026-11-30: EF 40%, mild MR', [], ['2026-11-30', 'EF 40%']),
  R('shalini', 'Diabetic since 2009, hypertensive since 2014', [], ['since 2009', 'since 2014']),
  R('asha', 'Call 108 for an ambulance; health helpline 104', [], ['Call 108', 'helpline 104']),
  R('narasimha', 'Batch No. 2409117, Exp 08/2027', [], ['2409117', '08/2027'], ['ambiguous']),
  R('kavya', 'Uric acid 7.9 mg/dL; creatinine 1.1; eGFR 58', [], ['7.9 mg/dL', 'eGFR 58']),
  R('subodh', 'Patient is 79 years old, weight 62 kg, height 165 cm', [], ['79 years', '62 kg', '165 cm']),
  R('mary', 'Next review: 22 January 2027 at 11:15 am', [], ['22 January 2027', '11:15 am']),
  R('vasantha', 'Tab. Alendronate 70 mg once weekly on Sundays', [], ['Alendronate 70 mg', 'once weekly']),
  R('farid', 'Troponin I 0.02 ng/mL (negative)', [], ['0.02 ng/mL']),
  R('shalini', 'HbA1c 6.9 % on 03/11/2026 (previous 7.4 % on 05/08/2026)', [], ['6.9 %', '03/11/2026', '7.4 %', '05/08/2026']),
  R('narasimha', 'PSA 6.2 ng/mL; repeat after 12 weeks', [], ['6.2 ng/mL', '12 weeks']),
  R('mary', 'Vit B12 182 pg/mL (low), Inj. Methylcobalamin 1500 mcg weekly x 4', [], ['182 pg/mL', '1500 mcg', 'x 4']),
  R('kavya', 'Cot no. 17, Medical Ward 2, IV fluids 500 mL over 6 hours', [], ['Cot no. 17', '500 mL', '6 hours']),
];
