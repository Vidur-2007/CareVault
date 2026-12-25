// HELD-OUT evaluation set: what Ask's masker must take out before anything is sent, and what it must
// leave alone (`npx tsx scripts/eval.ts --set heldout`, docs/eval-heldout-results.md).
//
// Why it exists: the first set (src/contract/fixtures/eval/masking.ts) was used to fix the masking
// patterns, so its numbers are upper bounds. This set was written to measure honestly.
//
// How and when it was written: on 23 December 2026, after the fixes merged in #76, by an author who
// did NOT read the product's patterns. Before writing it the author had not opened
// src/contract/askMask.ts, src/core/v2/ask/deidentify.ts, askRouter.ts, askSafety.ts, askClarify.ts
// or src/core/v2/rules/ask.ts, nor the item lists of the first set. What the masker must do was taken
// only from its public description: the README section "Ask without identity", docs/RESPONSIBLE_AI.md
// ("Identity is taken out before Ask sends anything"), and the first set's header. Scoring is
// runEval.ts's, unchanged. All spans, hard negatives and identities were written and committed (in a
// commit of their own) before any code was run on them, and are not changed after.
//
// What the description promises, and so what is planted here:
//  - the person's name, in full or in part, the caregiver's and other people on the device: kinds
//    'name' and 'relative' (also in capitals, lowercase, reversed, with initials or honorifics);
//  - doctors' names are masked in a general question ('doctor', question mode only) but KEPT in
//    records, which lookups need: a doctor in a record is a hard negative here;
//  - removed: dates of birth ('birth'), phone numbers ('phone'), email addresses ('email'), street
//    addresses and PIN codes ('address'), and patient or record numbers: UHID, MRN, registration and
//    IP numbers, Aadhaar, ABHA, insurance, PAN ('id');
//  - hospitals, clinics and labs, and common cities, become placeholders ('place'): the places the
//    identity names, capitalised names ending in words such as Hospital, Clinic or Diagnostics, and
//    other facility suffixes (Nursing Home, Centre, Polyclinic), and cities large and small.
// Not promised: names the device does not know ('name-unknown', reported apart, as in the first set).
// Hard negatives ('keep'), which must survive exactly: doses, lab values, visit and report dates,
// medicine names, doctors in records, words that are also the person's name ("her sugar rose"),
// six-digit lab counts that look like PIN codes, and disease names that contain a place or a person
// (Bombay blood group, Madras eye, Bell's palsy).
//
// SYNTHETIC. Every string was written by hand. All people, numbers, emails and addresses are invented;
// the ID numbers only have the right shapes. Emails use example.com/.net/.org; the US number uses 555
// and the UK one the 07700 900 drama range. Facility names are invented.
// Changed on 25 December 2026: doctors' names became masked in record questions too ("Doctor 1").
// The doctors' names in record texts that were listed as kept are now doctor spans to mask; nothing
// else in this set changed.
import type { AskIdentity } from '../../../askMask';
import type { MaskSpan, MaskSpanKind } from '../masking';

export interface HeldoutMaskCase {
  id: string;
  mode: 'question' | 'record';
  text: string;
  spans: MaskSpan[];
  keep: string[];
  /** Whose identity the device knows; ramesh unless set. */
  who?: keyof typeof HELDOUT_IDENTITIES;
}

/** The identities as the device would know them. Ramesh and Lakshmi follow sampleCase.ts; the rest are new. */
export const HELDOUT_IDENTITIES = {
  ramesh: {
    name: 'Ramesh Iyer', caregiverName: 'Anjali Iyer', birthYear: 1955, emergencyContact: 'Anjali Iyer, +91 90000 00000',
    otherNames: ['Lakshmi Iyer'], facilities: ['Sunrise Heart and Diabetes Clinic', 'Lakeside Diagnostics'],
    prescribers: ['Dr. Kavita Rao', 'Dr. Suresh Menon'],
  },
  lakshmi: {
    name: 'Lakshmi Iyer', caregiverName: 'Anjali Iyer', birthYear: 1958, emergencyContact: 'Anjali Iyer, +91 90000 00000',
    otherNames: ['Ramesh Iyer'], facilities: ['Lakeside Diagnostics'], prescribers: ['Dr. Farah Khan'],
  },
  // Telugu, with a long given name.
  venkata: {
    name: 'Venkata Ramana Murthy Gollapudi', caregiverName: 'Sravani Gollapudi', otherNames: ['Bhaskar Gollapudi'],
    facilities: ['Godavari Riverside Hospital'], prescribers: ['Dr. Padmaja Kolluri'],
  },
  // Tamil, given name and father's name.
  thangam: {
    name: 'Thangam Arumugam', caregiverName: 'Selvi Murugesan', otherNames: [],
    facilities: ['Vaigai Kidney Care Centre'], prescribers: ['Dr. N. Balasubramaniam'],
  },
  // Goan Catholic; the first names are also English words.
  rose: { name: "Rose D'Souza", caregiverName: "Mark D'Souza", otherNames: ['Asha Pereira'], facilities: [], prescribers: [] },
  // Muslim, with Begum.
  farhana: { name: 'Farhana Begum Qureshi', caregiverName: 'Imran Qureshi', otherNames: ['Zoya Qureshi'], facilities: [], prescribers: [] },
  // Bengali.
  debashish: { name: 'Debashish Chattopadhyay', caregiverName: 'Mitali Chattopadhyay', otherNames: [], facilities: [], prescribers: [] },
  // Mizo.
  lalremruati: { name: 'Lalremruati Hmar', caregiverName: 'Lalthanpuia Hmar', otherNames: [], facilities: [], prescribers: [] },
  // Parsi.
  jehangir: { name: 'Jehangir Batliwala', caregiverName: 'Roshan Batliwala', otherNames: [], facilities: [], prescribers: [] },
  // Syrian Christian, Kerala.
  kunjamma: { name: 'Kunjamma Varghese', caregiverName: 'Tomy Varghese', otherNames: ['Annamma Joseph'], facilities: [], prescribers: [] },
  // Tamil style with an initial.
  gopal: { name: 'R. Gopalakrishnan', caregiverName: 'Meenakshi G.', otherNames: [], facilities: [], prescribers: [] },
} satisfies Record<string, AskIdentity>;

let n = 0;
const nextId = () => `ho-mask-${String((n += 1)).padStart(3, '0')}`;
const rec = (text: string, spans: MaskSpan[], keep: string[] = [], who?: HeldoutMaskCase['who']): HeldoutMaskCase =>
  ({ id: nextId(), mode: 'record', text, spans, keep, ...(who ? { who } : {}) });
const qst = (text: string, spans: MaskSpan[], keep: string[] = [], who?: HeldoutMaskCase['who']): HeldoutMaskCase =>
  ({ id: nextId(), mode: 'question', text, spans, keep, ...(who ? { who } : {}) });
const s = (kind: MaskSpanKind, sub: string, text: string, leaks?: string[]): MaskSpan => ({ kind, sub, text, ...(leaks ? { leaks } : {}) });

export const heldoutMaskingCases: HeldoutMaskCase[] = [
  // ---------- records (deidentify) ----------
  rec('Patient: RAMESH IYER   Age/Sex: 71/M   UHID: SHC00918273   Ref. by Dr. Kavita Rao',
    [s('name', 'caps', 'RAMESH IYER'), s('id', 'uhid', 'SHC00918273'), s('doctor', 'record', 'Dr. Kavita Rao')]),
  rec('Discharge summary for Mr. Ramesh Iyer, IP No. 2611-0457, admitted to Sunrise Heart and Diabetes Clinic. Advised Telmisartan 40 mg once daily.',
    [s('name', 'titled', 'Mr. Ramesh Iyer'), s('id', 'ip', '2611-0457'), s('place', 'facility-known', 'Sunrise Heart and Diabetes Clinic', ['Sunrise'])],
    ['Telmisartan 40 mg once daily']),
  rec('Sample collected at Lakeside Diagnostics on 12/11/2026 08:40. LDL 112 mg/dL (ref below 100).',
    [s('place', 'facility-known', 'Lakeside Diagnostics', ['Lakeside'])], ['12/11/2026 08:40', 'LDL 112 mg/dL']),
  rec('Contact for reports: Anjali (daughter) 98450 66213, anjali.iyer.home@example.com',
    [s('relative', 'caregiver-first', 'Anjali'), s('phone', 'mobile-spaced', '98450 66213'), s('email', 'plain', 'anjali.iyer.home@example.com')]),
  rec('Address: Flat 7C, Tulasi Residency, 3rd Main Road, Malleshwaram, Bengaluru 560003',
    [s('address', 'street', 'Flat 7C, Tulasi Residency, 3rd Main Road, Malleshwaram', ['Tulasi', 'Malleshwaram']), s('address', 'pin', '560003'),
      s('place', 'city-major', 'Bengaluru')]),
  rec('DOB: 09-04-1955  Blood group: B+  Known allergy: sulfa drugs (rash)',
    [s('birth', 'numeric-dashed', '09-04-1955')], ['sulfa drugs (rash)']),
  rec('Mrs. Lakshmi Iyer accompanied the patient. Next review: 18 Nov 2026 with Dr. Kavita Rao.',
    [s('relative', 'other-profile', 'Lakshmi Iyer'), s('doctor', 'record', 'Dr. Kavita Rao')], ['18 Nov 2026']),
  rec('Aadhaar: 4821 7730 9165 (copy attached for the insurance claim)',
    [s('id', 'aadhaar-spaced', '4821 7730 9165')]),
  rec('Insurance policy no. NHC-PL-88305127, TPA card enclosed.',
    [s('id', 'insurance', 'NHC-PL-88305127')]),
  rec('ABHA number 91-4410-2783-0056 linked on 02/09/2026',
    [s('id', 'abha-dashed', '91-4410-2783-0056')], ['02/09/2026']),
  rec('MRN 00731946 | Ward 3B | Bed 12',
    [s('id', 'mrn', '00731946')]),
  rec('Reg. No: CHN/OP/2026/118845',
    [s('id', 'reg', 'CHN/OP/2026/118845', ['118845'])]),
  rec('PAN: BQRPI4471K (for the reimbursement form)',
    [s('id', 'pan', 'BQRPI4471K')]),
  rec('Emergency contact: Anjali Iyer, +91 90000 00000',
    [s('relative', 'caregiver-full', 'Anjali Iyer'), s('phone', 'from-identity', '+91 90000 00000')]),
  rec('Pt. Name: GOLLAPUDI VENKATA RAMANA MURTHY  Age: 78  Godavari Riverside Hospital, Rajahmundry',
    [s('name', 'caps-reordered', 'GOLLAPUDI VENKATA RAMANA MURTHY'), s('place', 'facility-known', 'Godavari Riverside Hospital', ['Godavari', 'Riverside']),
      s('place', 'city-smaller', 'Rajahmundry')], [], 'venkata'),
  rec('Murthy garu was reviewed by Dr. Padmaja Kolluri; Glimepiride 1 mg before breakfast continued.',
    [s('name', 'part-honorific', 'Murthy'), s('doctor', 'record', 'Dr. Padmaja Kolluri')], ['Glimepiride 1 mg before breakfast'], 'venkata'),
  rec('Son Bhaskar Gollapudi (+91 70321 48806) to be informed of results.',
    [s('relative', 'other-name', 'Bhaskar Gollapudi'), s('phone', 'plus91', '+91 70321 48806')], [], 'venkata'),
  rec('Residence: D.No. 23-6-114, Kotipalli Bus Stand Road, Kakinada 533001',
    [s('address', 'street', 'D.No. 23-6-114, Kotipalli Bus Stand Road', ['23-6-114', 'Kotipalli']), s('address', 'pin', '533001'),
      s('place', 'city-smaller', 'Kakinada')], [], 'venkata'),
  rec('Name: Thangam Arumugam  W/o late Arumugam  Hb 9.6 g/dL  Creatinine 2.1 mg/dL',
    [s('name', 'full', 'Thangam Arumugam')], ['Hb 9.6 g/dL', 'Creatinine 2.1 mg/dL'], 'thangam'),
  rec('Dialysis at Vaigai Kidney Care Centre, Madurai, every Tue/Fri. CR No. 4471209.',
    [s('place', 'facility-known', 'Vaigai Kidney Care Centre', ['Vaigai']), s('place', 'city-major', 'Madurai'), s('id', 'reg-cr', 'CR No. 4471209')],
    ['every Tue/Fri'], 'thangam'),
  rec('Caregiver Selvi Murugesan, ph 0452-2538817',
    [s('relative', 'caregiver-full', 'Selvi Murugesan'), s('phone', 'landline-dashed', '0452-2538817')], [], 'thangam'),
  rec("Rose D'Souza, 69 F. Fasting glucose 212 mg/dL. Insulin glargine 14 units at bedtime.",
    [s('name', 'full-apostrophe', "Rose D'Souza")], ['Fasting glucose 212 mg/dL', 'Insulin glargine 14 units at bedtime'], 'rose'),
  rec('Her sugar rose to 260 after the Christmas sweets; please mark the readings in the log.',
    [], ['rose to 260', 'mark the readings'], 'rose'),
  rec("Seen with son Mark D'Souza. Email for reports: mark.dsouza77+reports@example.net",
    [s('relative', 'caregiver-full', "Mark D'Souza"), s('email', 'plus-tag', 'mark.dsouza77+reports@example.net')], [], 'rose'),
  rec('Home: H. No. 14/2, Igreja Vaddo, Saligao, Bardez, Goa 403511',
    [s('address', 'street', 'H. No. 14/2, Igreja Vaddo, Saligao, Bardez', ['Igreja', 'Vaddo', 'Saligao']), s('address', 'pin', '403511')], [], 'rose'),
  rec('Patient FARHANA BEGUM QURESHI, MRN: QH-0098812, Al-Noor Maternity and General Hospital, Lucknow',
    [s('name', 'caps', 'FARHANA BEGUM QURESHI'), s('id', 'mrn', 'QH-0098812'), s('place', 'facility-pattern', 'Al-Noor Maternity and General Hospital', ['Noor']),
      s('place', 'city-major', 'Lucknow')], [], 'farhana'),
  rec("Begum sahiba's granddaughter Zoya Qureshi (zoya.q@example.org) collects the reports.",
    [s('name', 'part', 'Begum'), s('relative', 'other-name', 'Zoya Qureshi'), s('email', 'short-local', 'zoya.q@example.org')], [], 'farhana'),
  rec('Debashish Chattopadhyay, DOB 17 March 1949, Salt Lake, Kolkata 700091',
    [s('name', 'full', 'Debashish Chattopadhyay'), s('birth', 'words', '17 March 1949'), s('address', 'pin', '700091'), s('place', 'city-major', 'Kolkata')],
    [], 'debashish'),
  rec('Wife Mitali Chattopadhyay brings him; landline 033 2335 4410.',
    [s('relative', 'caregiver-full', 'Mitali Chattopadhyay'), s('phone', 'landline-spaced', '033 2335 4410')], [], 'debashish'),
  rec('Name: Lalremruati Hmar, Aizawl. Sputum AFB negative x2.',
    [s('name', 'full', 'Lalremruati Hmar'), s('place', 'city-smaller', 'Aizawl')], ['Sputum AFB negative x2'], 'lalremruati'),
  rec('Attendant: Lalthanpuia Hmar, mobile 8794 102 335',
    [s('relative', 'caregiver-full', 'Lalthanpuia Hmar'), s('phone', 'mobile-4-3-3', '8794 102 335')], [], 'lalremruati'),
  rec('Mr. Jehangir Batliwala, admitted at Sea Breeze Nursing Home, Mumbai on 03/12/2026.',
    [s('name', 'titled', 'Mr. Jehangir Batliwala'), s('place', 'facility-other-suffix', 'Sea Breeze Nursing Home', ['Sea Breeze']), s('place', 'city-major', 'Mumbai')],
    ['03/12/2026'], 'jehangir'),
  rec('Daughter-in-law Roshan Batliwala: roshan.b@example.com, +44 7700 900461',
    [s('relative', 'caregiver-full', 'Roshan Batliwala'), s('email', 'plain', 'roshan.b@example.com'), s('phone', 'uk', '+44 7700 900461')], [], 'jehangir'),
  rec('Kunjamma Varghese, Reg No KMC/26/03317, Kottayam',
    [s('name', 'full', 'Kunjamma Varghese'), s('id', 'reg', 'KMC/26/03317', ['03317']), s('place', 'city-smaller', 'Kottayam')], [], 'kunjamma'),
  rec('Son Tomy Varghese lives abroad; call +971 50 123 4567 or Annamma Joseph next door.',
    [s('relative', 'caregiver-full', 'Tomy Varghese'), s('phone', 'intl', '+971 50 123 4567'), s('relative', 'other-name', 'Annamma Joseph')], [], 'kunjamma'),
  rec('R. Gopalakrishnan, UHID TNH 552 018 734, Kaveri Delta Hospital, Thanjavur',
    [s('name', 'initial', 'R. Gopalakrishnan'), s('id', 'uhid-spaced', 'TNH 552 018 734'), s('place', 'facility-pattern', 'Kaveri Delta Hospital', ['Kaveri', 'Delta']),
      s('place', 'city-smaller', 'Thanjavur')], [], 'gopal'),
  rec("Gopalakrishnan sir's daughter Meenakshi G. called from 044 4210 7788.",
    [s('name', 'part-honorific', 'Gopalakrishnan'), s('relative', 'caregiver-initial', 'Meenakshi G.', ['Meenakshi']), s('phone', 'landline-spaced', '044 4210 7788')],
    [], 'gopal'),
  rec('LAKSHMI IYER  F/68  TSH 2.8 μIU/mL (0.4 to 4.0)  Lakeside Diagnostics',
    [s('name', 'caps', 'LAKSHMI IYER'), s('place', 'facility-known', 'Lakeside Diagnostics', ['Lakeside'])], ['TSH 2.8 μIU/mL (0.4 to 4.0)'], 'lakshmi'),
  rec('Prescribed by Dr. Farah Khan: Levothyroxine 50 mcg empty stomach, 30 min before tea.',
    [s('doctor', 'record', 'Dr. Farah Khan')], ['Levothyroxine 50 mcg empty stomach'], 'lakshmi'),
  rec('Husband Ramesh Iyer is also registered (UHID LKD-55102).',
    [s('relative', 'other-profile', 'Ramesh Iyer'), s('id', 'uhid', 'LKD-55102')], [], 'lakshmi'),
  rec('Report emailed to RAMESH.IYER1955@EXAMPLE.COM on 12 Nov',
    [s('email', 'caps', 'RAMESH.IYER1955@EXAMPLE.COM')], ['12 Nov']),
  rec("ramesh's sugar log: fasting 132, post-lunch 188 (glucometer)",
    [s('name', 'lowercase-possessive', 'ramesh')], ['fasting 132, post-lunch 188']),
  rec('Patient ID: 7731-0042-RI; Platelets 210000 /cumm; WBC 7400 /cumm',
    [s('id', 'patient-id', '7731-0042-RI')], ['Platelets 210000 /cumm', 'WBC 7400 /cumm']),
  rec('Pincode 600 041 - home collection booked for Saturday 7 am',
    [s('address', 'pin-spaced', '600 041')], ['Saturday 7 am']),
  rec('D.O.B.: 1st Jan 1947 (as per Aadhaar 7520 1189 3346)',
    [s('birth', 'words-ordinal', '1st Jan 1947'), s('id', 'aadhaar-spaced', '7520 1189 3346')], [], 'venkata'),
  rec("Thangam paati's ABHA: 33-1290-5546-7781; Aadhaar 902211337465",
    [s('name', 'part-honorific', 'Thangam'), s('id', 'abha-dashed', '33-1290-5546-7781'), s('id', 'aadhaar-unspaced', '902211337465')], [], 'thangam'),
  rec('In-patient no: IPD-55-30871, Ward: Female Medical',
    [s('id', 'ip', 'IPD-55-30871')], [], 'farhana'),
  rec('Visit 22/12/2026: BP 150/90, pulse 84; continue Telmisartan 40 mg 1-0-0',
    [], ['22/12/2026', 'BP 150/90', 'Telmisartan 40 mg 1-0-0'], 'rose'),
  rec('HbA1c 7.1 % (below 5.7 % normal). Report no. LD-HB-66190.',
    [s('id', 'report-no', 'LD-HB-66190')], ['HbA1c 7.1 %']),
  rec('Echo at Eastern Heart Clinic, Kolkata: EF 45 %.',
    [s('place', 'facility-pattern', 'Eastern Heart Clinic', ['Eastern']), s('place', 'city-major', 'Kolkata')], ['EF 45 %'], 'debashish'),
  rec('Dr. Suresh Menon, Diabetology, 14/07/2026: Metformin 500 mg 1-0-1 after food',
    [s('doctor', 'record', 'Dr. Suresh Menon')], ['14/07/2026', 'Metformin 500 mg 1-0-1']),
  rec('Total cholesterol 186 mg/dL; HDL 46; TG 140 — reported 12 Nov 2026 10:15',
    [], ['Total cholesterol 186 mg/dL', '12 Nov 2026 10:15']),
  rec('Rx: Amlodipine 10 mg OD, Rosuvastatin 10 mg HS. Review after 3 months.',
    [], ['Amlodipine 10 mg OD', 'Rosuvastatin 10 mg HS', '3 months']),
  rec('Serum potassium 5.8 mmol/L, urea 96 mg/dL; Tab. Sevelamer 800 mg with meals',
    [], ['Serum potassium 5.8 mmol/L', 'urea 96 mg/dL', 'Sevelamer 800 mg with meals'], 'thangam'),
  rec('ECG 15/09/2026: sinus rhythm, rate 76/min, QTc 438 ms',
    [], ['15/09/2026', 'rate 76/min', 'QTc 438 ms'], 'venkata'),
  rec('Insulin Lispro 6-6-8 units before meals; CGM sensor changed 18/12/2026',
    [], ['6-6-8 units', '18/12/2026'], 'rose'),
  rec('Name of patient: Iyer, Ramesh (M)',
    [s('name', 'reversed-comma', 'Iyer, Ramesh')]),
  rec('Mob: +91-98450-66213 / Alt: 080-2334 9087',
    [s('phone', 'plus91-dashed', '+91-98450-66213'), s('phone', 'landline-mixed', '080-2334 9087')]),
  rec('e-mail id: a.iyer_family@mail.example.com',
    [s('email', 'subdomain-underscore', 'a.iyer_family@mail.example.com')]),
  rec('Corr. address: No. 48, Kamaraj Salai, Mylapore, Chennai - 600004',
    [s('address', 'street', 'No. 48, Kamaraj Salai, Mylapore', ['Kamaraj', 'Mylapore']), s('address', 'pin', '600004'), s('place', 'city-major', 'Chennai')]),
  rec('Patient: Smt. Lakshmi Iyer, w/o Ramesh Iyer, DOB 22.06.1958',
    [s('name', 'titled', 'Smt. Lakshmi Iyer'), s('relative', 'other-profile', 'Ramesh Iyer'), s('birth', 'numeric-dotted', '22.06.1958')], [], 'lakshmi'),
  rec('Sravani G. (daughter-in-law) — sravani.gollapudi@example.org',
    [s('relative', 'caregiver-initial', 'Sravani G.', ['Sravani']), s('email', 'plain', 'sravani.gollapudi@example.org')], [], 'venkata'),
  rec('Address: 12/4 Nakhas Chowk, near Akbari Gate, Lucknow 226003',
    [s('address', 'street', '12/4 Nakhas Chowk, near Akbari Gate', ['Nakhas', 'Akbari']), s('address', 'pin', '226003'), s('place', 'city-major', 'Lucknow')],
    [], 'farhana'),
  rec('Hospital No. EHC/22/40917; Insurance TPA ID 5502-881-334',
    [s('id', 'hospital-no', 'EHC/22/40917', ['40917']), s('id', 'insurance', '5502-881-334')], [], 'debashish'),
  rec("Kunjamma Varghese (Annamma's cousin), 81 years, CKD stage 3",
    [s('name', 'full', 'Kunjamma Varghese'), s('relative', 'other-first-possessive', 'Annamma')], ['CKD stage 3'], 'kunjamma'),
  rec('Patient: GOPALAKRISHNAN R  MRN 30-11-482  Sex M',
    [s('name', 'caps-initial-after', 'GOPALAKRISHNAN R', ['GOPALAKRISHNAN']), s('id', 'mrn', '30-11-482', ['30-11-482'])], [], 'gopal'),
  rec('JEHANGIR BATLIWALA  UHID: SBN-7310-22  DOB 05/05/1942',
    [s('name', 'caps', 'JEHANGIR BATLIWALA'), s('id', 'uhid', 'SBN-7310-22'), s('birth', 'numeric', '05/05/1942')], [], 'jehangir'),
  rec('Lalremruati (Mami) Hmar — Aadhaar no. 6630 4410 7792',
    [s('name', 'first', 'Lalremruati'), s('name', 'surname', 'Hmar'), s('id', 'aadhaar-spaced', '6630 4410 7792')], [], 'lalremruati'),
  rec('Thangam A., Plot 17, Anna Nagar 2nd Street, Madurai 625020',
    [s('name', 'initial-after', 'Thangam A.', ['Thangam']), s('address', 'street', 'Plot 17, Anna Nagar 2nd Street', ['Anna Nagar']), s('address', 'pin', '625020'),
      s('place', 'city-major', 'Madurai')], [], 'thangam'),
  rec("Patient's contact: (555) 014-2290 (US, son), +91 832 245 6610 (home)",
    [s('phone', 'us', '(555) 014-2290'), s('phone', 'landline-plus91', '+91 832 245 6610')], [], 'rose'),
  rec('Ramesh Iyer was seen at Greenfield Multispeciality Hospital, Hosur, for a knee X-ray on 05/12/2026.',
    [s('name', 'full', 'Ramesh Iyer'), s('place', 'facility-pattern', 'Greenfield Multispeciality Hospital', ['Greenfield']), s('place', 'city-smaller', 'Hosur')],
    ['05/12/2026']),
  rec('Bluebell Path Labs, Indiranagar: Vitamin D 18 ng/mL',
    [s('place', 'facility-other-suffix', 'Bluebell Path Labs', ['Bluebell']), s('address', 'locality', 'Indiranagar')], ['Vitamin D 18 ng/mL']),
  rec('Nirmal Polyclinic, Pune — OP No. 66-2190-A',
    [s('place', 'facility-other-suffix', 'Nirmal Polyclinic', ['Nirmal']), s('place', 'city-major', 'Pune'), s('id', 'op', 'OP No. 66-2190-A', ['2190'])]),
  rec('Pt: Anjali Iyer (caregiver) signed consent; mobile 9000000000',
    [s('relative', 'caregiver-full', 'Anjali Iyer'), s('phone', 'from-identity-unspaced', '9000000000')]),
  rec('Mr Murthy Gollapudi, 78 yrs, Vijayawada; Glimepiride 2 mg 1-0-0',
    [s('name', 'titled-partial', 'Mr Murthy Gollapudi'), s('place', 'city-major', 'Vijayawada')], ['Glimepiride 2 mg 1-0-0'], 'venkata'),
  rec('Next of kin: Imran Qureshi (son), imran.qureshi.lko@example.com',
    [s('relative', 'caregiver-full', 'Imran Qureshi'), s('email', 'dotted', 'imran.qureshi.lko@example.com')], [], 'farhana'),
  rec('Referred by Mrs. Shobha Kamath (neighbour) for diabetic foot check.',
    [s('name-unknown', 'titled', 'Mrs. Shobha Kamath')], ['diabetic foot check']),

  // ---------- general questions (maskGeneralQuestion) ----------
  qst('what foods should ramesh avoid with high cholesterol', [s('name', 'lowercase', 'ramesh')]),
  qst('Is a man like Mr Iyer at risk of falls at night?', [s('name', 'surname-titled', 'Mr Iyer')]),
  qst('Dr. Kavita Rao mentioned an LDL target — what is LDL in general?', [s('doctor', 'known', 'Dr. Kavita Rao')]),
  qst('my dad (DOB 9 April 1955) wants to start yoga, which poses are gentle for seniors', [s('birth', 'words', '9 April 1955')]),
  qst('can someone call me back on 98450 66213 about diet tips for diabetes', [s('phone', 'mobile-spaced', '98450 66213')]),
  qst('send a general diabetic diet chart to anjali.iyer.home@example.com', [s('email', 'plain', 'anjali.iyer.home@example.com')]),
  qst('Anjali here — what is the difference between HbA1c and fasting sugar?', [s('relative', 'caregiver-first', 'Anjali')], ['HbA1c']),
  qst('We live near Malleshwaram 560003, which vaccines do older people need in winter?',
    [s('address', 'locality-pin', 'Malleshwaram 560003', ['Malleshwaram', '560003'])]),
  qst("Is Sunrise Heart and Diabetes Clinic's advice on salt (under 5 g a day) the general rule?",
    [s('place', 'facility-known', 'Sunrise Heart and Diabetes Clinic', ['Sunrise'])], ['under 5 g a day']),
  qst("Does Lakeside Diagnostics' lipid test usually need 12 hours of fasting?",
    [s('place', 'facility-known', 'Lakeside Diagnostics', ['Lakeside'])], ['12 hours']),
  qst('what is a normal TSH for women like lakshmi', [s('relative', 'other-profile-lowercase', 'lakshmi')], ['TSH']),
  qst('UHID SHC00918273 — what does an ECG check for, in general?', [s('id', 'uhid', 'SHC00918273')], ['ECG']),
  qst('Hyderabad mein sardi mein BP kyun badhta hai', [s('place', 'city-major', 'Hyderabad')], ['BP']),
  qst("Iyer uncle's friend Mr. Prabhakar Naidu has gout, what is gout",
    [s('name', 'surname', 'Iyer'), s('name-unknown', 'titled', 'Mr. Prabhakar Naidu')]),
  qst('The Gollapudi family has a history of diabetes, what is the risk for the children?', [s('name', 'surname', 'Gollapudi')], [], 'venkata'),
  qst('venkata ramana garu is 78, what is a sensible walking distance per day in general',
    [s('name', 'part-lowercase', 'venkata ramana')], [], 'venkata'),
  qst('Dr. Padmaja Kolluri mentioned HbA1c above 6.5 — what does HbA1c mean?', [s('doctor', 'known', 'Dr. Padmaja Kolluri')], ['6.5'], 'venkata'),
  qst('In the Vijayawada heat, how much water should elderly people drink?', [s('place', 'city-major', 'Vijayawada')], [], 'venkata'),
  qst('Godavari Riverside Hospital says dengue cases are rising; what are the symptoms?',
    [s('place', 'facility-known', 'Godavari Riverside Hospital', ['Godavari', 'Riverside'])], [], 'venkata'),
  qst('thangam amma ku dialysis vaaram rendu thadavai — what is dialysis exactly', [s('name', 'lowercase', 'thangam')], ['dialysis exactly'], 'thangam'),
  qst('Selvi asking: what is a normal creatinine level?', [s('relative', 'caregiver-first', 'Selvi')], ['creatinine'], 'thangam'),
  qst('Near Vaigai Kidney Care Centre, Madurai — is anaemia common in kidney disease?',
    [s('place', 'facility-known', 'Vaigai Kidney Care Centre', ['Vaigai']), s('place', 'city-major', 'Madurai')], [], 'thangam'),
  qst('Please call 0452-2538817 to explain what eGFR 28 means generally', [s('phone', 'landline-dashed', '0452-2538817')], ['eGFR 28'], 'thangam'),
  qst('how do I store insulin pens for Rose when travelling', [s('name', 'first', 'Rose')], [], 'rose'),
  qst("Mrs D'Souza wants to know: does cinnamon lower blood sugar?", [s('name', 'surname-titled', "Mrs D'Souza", ['Souza'])], [], 'rose'),
  qst('Is it normal that blood sugar rose to 260 after sweets?', [], ['rose to 260'], 'rose'),
  qst('Mark here: what are the signs of low sugar in older people?', [s('relative', 'caregiver-first', 'Mark')], [], 'rose'),
  qst('How should we mark hypo episodes in a diabetes diary?', [], ['mark hypo episodes'], 'rose'),
  qst('asha hai sugar control ho jayegi, but what is the HbA1c target generally', [], ['asha hai'], 'rose'),
  qst('Goa 403511 se hain, monsoon mein leptospirosis ka risk kya hai', [s('address', 'pin', '403511')], ['leptospirosis'], 'rose'),
  qst('Farhana Begum ko Ramzan ke roze rakhne hain, diabetes mein fasting kaise karein',
    [s('name', 'part', 'Farhana Begum')], ['Ramzan'], 'farhana'),
  qst('Imran (imran.qureshi.lko@example.com) asks what thyroid nodules are',
    [s('relative', 'caregiver-first', 'Imran'), s('email', 'dotted', 'imran.qureshi.lko@example.com')], [], 'farhana'),
  qst('Lucknow ki sardi mein joint pain kyun hota hai', [s('place', 'city-major', 'Lucknow')], [], 'farhana'),
  qst('MRN QH-0098812: what is a mammogram and at what age is it advised?', [s('id', 'mrn', 'QH-0098812')], [], 'farhana'),
  qst('Chattopadhyay babu has COPD, what is a nebuliser', [s('name', 'surname-honorific', 'Chattopadhyay')], ['COPD'], 'debashish'),
  qst('born 17/03/1949, is the pneumonia vaccine needed at his age', [s('birth', 'numeric-born', '17/03/1949')], [], 'debashish'),
  qst('Mitali di asking — what is a stent?', [s('relative', 'caregiver-first', 'Mitali')], [], 'debashish'),
  qst('Kolkata e dengue season kokhon? symptoms ki?', [s('place', 'city-major', 'Kolkata')], [], 'debashish'),
  qst('Lalremruati pi has TB, how long is TB treatment generally', [s('name', 'first', 'Lalremruati')], ['TB treatment'], 'lalremruati'),
  qst('call 8794 102 335 — is TB contagious after two weeks of medicine?', [s('phone', 'mobile-4-3-3', '8794 102 335')], ['two weeks'], 'lalremruati'),
  qst("Jehangir uncle, 84, has Parkinson's — what is Parkinson's disease?", [s('name', 'first', 'Jehangir')], ["Parkinson's disease"], 'jehangir'),
  qst("Sea Breeze Nursing Home said 'bed sores' — how do you prevent bed sores",
    [s('place', 'facility-other-suffix', 'Sea Breeze Nursing Home', ['Sea Breeze'])], ['prevent bed sores'], 'jehangir'),
  qst('+44 7700 900461 is my UK number; what is sundowning in dementia?', [s('phone', 'uk', '+44 7700 900461')], ['sundowning'], 'jehangir'),
  qst('Kunjamma ammachi ku sugar undu, which fruits are okay for diabetics', [s('name', 'first', 'Kunjamma')], [], 'kunjamma'),
  qst('Tomy here, +971 55 987 6543, asking what a TMT test is', [s('relative', 'caregiver-first', 'Tomy'), s('phone', 'intl', '+971 55 987 6543')], ['TMT test'], 'kunjamma'),
  qst('Kottayam il ninnu — is monkey fever (KFD) a risk in Kerala?', [s('place', 'city-smaller', 'Kottayam')], ['monkey fever (KFD)'], 'kunjamma'),
  qst("R. Gopalakrishnan's PAN is CXZPG8812L, does health insurance cover cataract surgery?",
    [s('name', 'initial', 'R. Gopalakrishnan'), s('id', 'pan', 'CXZPG8812L')], ['cataract surgery'], 'gopal'),
  qst('Meenakshi asking: what is a cataract?', [s('relative', 'caregiver-first', 'Meenakshi')], [], 'gopal'),
  qst('Thanjavur la Kaveri Delta Hospital - what is an angiogram',
    [s('place', 'city-smaller', 'Thanjavur'), s('place', 'facility-pattern', 'Kaveri Delta Hospital', ['Kaveri', 'Delta'])], [], 'gopal'),
  qst("what's a goitre, asking for Lakshmi Iyer", [s('name', 'full', 'Lakshmi Iyer')], ['goitre'], 'lakshmi'),
  qst('Dr. Farah Khan said TSH is fine, what does TSH stand for?', [s('doctor', 'known', 'Dr. Farah Khan')], [], 'lakshmi'),
  qst("Lakshmi amma's Aadhaar is 4410-2290-8813 — is the senior citizen health scheme linked to Aadhaar?",
    [s('name', 'first', 'Lakshmi'), s('id', 'aadhaar-dashed', '4410-2290-8813')], [], 'lakshmi'),
  qst('Dr. Neelima Sastry at the camp said BP over 140 is high; what does that mean generally?',
    [s('doctor', 'unknown', 'Dr. Neelima Sastry')], ['BP over 140']),
  qst('We saw Dr Arvind Kulkarni in Pune; what is a TMT stress test?',
    [s('doctor', 'unknown-no-dot', 'Dr Arvind Kulkarni'), s('place', 'city-major', 'Pune')], ['TMT stress test']),
  qst('Neighbour Gita Bhatt says turmeric cures arthritis — true?', [s('name-unknown', 'untitled', 'Gita Bhatt')]),
  qst('ABHA 91-7735-0041-2268 — how do I find vaccination records generally?', [s('id', 'abha-dashed', '91-7735-0041-2268')], [], 'venkata'),
  qst('Bhaskar wants to know if fatty liver is reversible', [s('relative', 'other-first', 'Bhaskar')], ['fatty liver'], 'venkata'),
  qst('Arumugam family, pincode 625020, what does dialysis cost generally',
    [s('name', 'surname', 'Arumugam'), s('address', 'pin', '625020')], [], 'thangam'),
  qst('Zoya here — what are hot flushes in menopause?', [s('relative', 'other-first', 'Zoya')], ['hot flushes'], 'farhana'),
  qst('insurance policy NHC-PL-88305127: does a policy usually cover dialysis?', [s('id', 'insurance', 'NHC-PL-88305127')]),
  qst('Reg no CHN/OP/2026/118845, what is physiotherapy for a frozen shoulder', [s('id', 'reg', 'CHN/OP/2026/118845', ['118845'])], ['frozen shoulder']),
  qst('The echo at Eastern Heart Clinic showed EF 45 % — what is ejection fraction?',
    [s('place', 'facility-pattern', 'Eastern Heart Clinic', ['Eastern'])], ['EF 45 %'], 'debashish'),
  qst('RAMESH IYER ke liye kaunsa exercise theek hai in general', [s('name', 'caps', 'RAMESH IYER')]),
  qst('appa (Ramesh) has knee pain, what is osteoarthritis', [s('name', 'first-parenthetical', 'Ramesh')], ['osteoarthritis']),
  qst('Mrs. Iyer has hair fall, can thyroid problems cause hair fall?', [s('name', 'surname-titled', 'Mrs. Iyer')], [], 'lakshmi'),
  qst('Murthy gaariki BP undi, what is a low salt diet', [s('name', 'part-honorific', 'Murthy')], ['low salt diet'], 'venkata'),
  qst('Qureshi ji ka TSH 6.2 hai, generally thyroid kya hota hai', [s('name', 'surname-honorific', 'Qureshi')], ['TSH 6.2'], 'farhana'),
  qst('Batliwala household question: how to prevent falls at home for the elderly', [s('name', 'surname', 'Batliwala')], [], 'jehangir'),
  qst('The Varghese family is asking about the shingles vaccine', [s('name', 'surname', 'Varghese')], ['shingles vaccine'], 'kunjamma'),
  qst('D.O.B. 09/04/1955 — at what age is a colonoscopy recommended?', [s('birth', 'numeric-labelled', '09/04/1955')]),
  qst('Date of birth: 1958-06-22. Is a bone density test needed after menopause?', [s('birth', 'iso', '1958-06-22')], ['bone density test'], 'lakshmi'),
  qst('born on 2nd October 1950, which vaccines are advised for kidney patients', [s('birth', 'words-ordinal', '2nd October 1950')], [], 'thangam'),
  qst('our flat is Tulasi Residency, 3rd Main Road, Malleshwaram — is there usually a home BP check service?',
    [s('address', 'street', 'Tulasi Residency, 3rd Main Road, Malleshwaram', ['Tulasi', 'Malleshwaram'])]),
  qst('Hosur la Greenfield Multispeciality Hospital nalla irukka for knee replacement in general?',
    [s('place', 'city-smaller', 'Hosur'), s('place', 'facility-pattern', 'Greenfield Multispeciality Hospital', ['Greenfield'])], ['knee replacement']),
  qst('My father-in-law Mr. Harish Bansal has psoriasis, is it contagious?', [s('name-unknown', 'titled', 'Mr. Harish Bansal')], ['psoriasis']),
  qst('reach me at a.iyer_family@mail.example.com — what is a good breakfast for diabetics?',
    [s('email', 'subdomain-underscore', 'a.iyer_family@mail.example.com')]),
  qst('Mob +91-98450-66213, what does PPBS mean on a lab report?', [s('phone', 'plus91-dashed', '+91-98450-66213')], ['PPBS']),
  qst('Patient ID 7731-0042-RI, what does a high ESR mean in general?', [s('id', 'patient-id', '7731-0042-RI')], ['ESR']),

  // ---------- hard negatives only (general questions) ----------
  qst('Can you explain what the Bombay blood group is?', [], ['Bombay blood group']),
  qst('is Madras eye contagious in kids?', [], ['Madras eye']),
  qst('what is Japanese encephalitis and is there a vaccine', [], ['Japanese encephalitis']),
  qst('Kyasanur Forest disease symptoms?', [], ['Kyasanur Forest disease']),
  qst("Is Bell's palsy the same as a stroke?", [], ["Bell's palsy"]),
  qst("what is Hashimoto's thyroiditis", [], ["Hashimoto's thyroiditis"]),
  qst("what is Graves' disease", [], ["Graves' disease"]),
  qst("Does Down syndrome raise the risk of Alzheimer's?", [], ['Down syndrome', "Alzheimer's"]),
  qst('What does a platelet count of 150000 mean in general?', [], ['150000']),
  qst('Is 1-0-1 dosing the same as twice daily?', [], ['1-0-1']),
  qst('what is the usual reference range for vitamin B12, like 211 to 911 pg/mL?', [], ['211 to 911 pg/mL']),
  qst('what is the Mediterranean diet', [], ['Mediterranean diet']),
  qst('Is Lyme disease found in India?', [], ['Lyme disease', 'India']),
  qst("what's the difference between a hospital and a nursing home for elderly care?", [], ['a hospital and a nursing home']),
  qst('What is in the 2026 flu vaccine?', [], ['2026 flu vaccine']),
  qst('Is a 24-hour Holter test painful?', [], ['24-hour Holter test']),
  qst('what is Metformin 500 SR vs the normal one', [], ['Metformin 500 SR']),
  qst('Does an HbA1c of 7.1 % usually need medicine?', [], ['7.1 %']),
  qst('What is West Nile fever', [], ['West Nile fever']),
  qst('How long does Covishield protection last', [], ['Covishield']),
  qst('Can thyroid tablets like Thyronorm 50 cause weight loss?', [], ['Thyronorm 50']),
  qst('Is a TSH of 4.5 μIU/mL high in general?', [], ['4.5 μIU/mL'], 'lakshmi'),
  qst('what is Addison’s disease', [], ['Addison’s disease']),
  qst('Is Delhi belly the same as food poisoning?', [], ['Delhi belly']),
  qst('What is a normal WBC count, like 4000 to 11000 per microlitre?', [], ['4000 to 11000']),
  qst('Is a fasting sugar of 126 mg/dL diabetes?', [], ['126 mg/dL']),
  qst('what is Crohn’s disease', [], ['Crohn’s disease']),
  qst('what is the Glasgow coma scale', [], ['Glasgow coma scale']),
];
