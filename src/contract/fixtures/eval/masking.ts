// Evaluation set: what Ask's masker (src/contract/askMask.ts) must take out before anything is sent,
// and what it must leave alone (scripts/eval.ts, docs/eval-results.md).
//
// SYNTHETIC. Every string below was written by hand for this evaluation. All names, ID numbers,
// phone numbers, emails and addresses are invented; the ID numbers are made-up shapes (Aadhaar-style
// 12 digits, PAN-style 10 characters, ABHA-style 14 digits), not real numbers. Phone numbers use
// reserved or obviously fictional ranges where one exists (555 in the US).
//
// How it was written: the spans and the hard negatives were written before the masker was run on
// them and not changed after. The labeller read askMask.ts's header to know what it is meant to do:
//  - names of the people the device knows (the person, the caregiver, other profiles) become
//    placeholders; doctors keep their names in records and are masked in a general question;
//  - dates of birth, phones, emails, street addresses, PIN codes and labelled patient or record
//    numbers are removed; hospitals and known cities become placeholders;
//  - by design it does NOT mask visit or report dates, lab values, doses or medicine names, so those
//    are the hard negatives here, together with everyday words that are also names ("will").
// A name the device does not know (a neighbour, a referring person) is labelled kind
// 'name-unknown': the header does not promise to mask those, so it is reported on its own line and
// not mixed into the known-name recall. Each span has a 'sub' (sub-kind) for the per-kind tables.
//
// Scoring (scripts/eval.ts): a span counts as masked when its text, and every identifying token in
// it (or the listed 'leaks'), is gone from the output. A hard negative ('keep') counts as kept when
// it is still in the output exactly as written.
// Changed on 25 December 2026: doctors' names became masked in record questions too ("Doctor 1").
// The doctors' names in record texts that were listed as kept are now doctor spans to mask; nothing
// else in this set changed.
import type { AskIdentity } from '../../askMask';

export type MaskSpanKind = 'name' | 'name-unknown' | 'doctor' | 'relative' | 'id' | 'phone' | 'email' | 'birth' | 'address' | 'place';

export interface MaskSpan {
  kind: MaskSpanKind;
  sub: string;
  /** Exactly as it appears in the text. */
  text: string;
  /** The tokens that must not survive; by default worked out from the text (scripts/eval.ts). */
  leaks?: string[];
}

export interface MaskCase {
  id: string;
  /** question: maskGeneralQuestion (a general question to Gemini). record: deidentify on a record's text. */
  mode: 'question' | 'record';
  text: string;
  spans: MaskSpan[];
  /** Hard negatives: must still be in the output exactly as written. */
  keep: string[];
  /** Whose identity is known to the device; RAMESH unless set. */
  who?: keyof typeof IDENTITIES;
}

/** The identities as the app builds them (identityOf in src/core/v2/createRealServicesV2.ts). */
export const IDENTITIES = {
  // The sample profile: Ramesh Iyer, as the device would know him.
  ramesh: {
    name: 'Ramesh Iyer', caregiverName: 'Anjali Iyer', birthYear: 1955, emergencyContact: 'Anjali Iyer, +91 90000 00000',
    otherNames: ['Lakshmi Iyer'], facilities: ['Sunrise Heart and Diabetes Clinic', 'Lakeside Diagnostics'],
    prescribers: ['Dr. Kavita Rao', 'Dr. Suresh Menon'],
  },
  // Further invented families, for other naming styles.
  kamala: { name: 'Kamala Subramanian', caregiverName: 'Venkat Subramanian', otherNames: ['Priya Venkat'], facilities: [], prescribers: [] },
  irfan: { name: 'Mohammed Irfan Shaikh', caregiverName: 'Ayesha Shaikh', otherNames: [], facilities: [], prescribers: [] },
  john: { name: 'John Mathew', caregiverName: 'Grace Mathew', otherNames: [], facilities: [], prescribers: [] },
  will: { name: 'Will Thomas', caregiverName: 'Mary Thomas', otherNames: [], facilities: [], prescribers: [] },
  gurpreet: { name: 'Gurpreet Kaur Sandhu', caregiverName: 'Harjit Singh Sandhu', otherNames: [], facilities: [], prescribers: [] },
  pooja: { name: 'Pooja Deshpande', caregiverName: 'Nikhil Deshpande', otherNames: [], facilities: [], prescribers: [] },
} satisfies Record<string, AskIdentity>;

let n = 0;
const rec = (text: string, spans: MaskSpan[], keep: string[] = [], who?: MaskCase['who']): MaskCase =>
  ({ id: `mask-${String((n += 1)).padStart(3, '0')}`, mode: 'record', text, spans, keep, ...(who ? { who } : {}) });
const qst = (text: string, spans: MaskSpan[], keep: string[] = [], who?: MaskCase['who']): MaskCase =>
  ({ id: `mask-${String((n += 1)).padStart(3, '0')}`, mode: 'question', text, spans, keep, ...(who ? { who } : {}) });
const s = (kind: MaskSpanKind, sub: string, text: string, leaks?: string[]): MaskSpan => ({ kind, sub, text, ...(leaks ? { leaks } : {}) });

export const maskingCases: MaskCase[] = [
  // ---------- ID numbers: Aadhaar-style ----------
  rec('Aadhaar: 2345 6789 0123', [s('id', 'aadhaar', '2345 6789 0123')]),
  rec('ID proof 4567 8901 2345 verified at the desk', [s('id', 'aadhaar', '4567 8901 2345')]),
  qst('his aadhaar is 3456 7890 1234, do I need it for the lab', [s('id', 'aadhaar', '3456 7890 1234')]),
  rec('UID 9876 5432 1098', [s('id', 'aadhaar', '9876 5432 1098')]),
  rec('Aadhaar No. 567890123456', [s('id', 'aadhaar', '567890123456')]),
  rec('aadhar 6789-0123-4567', [s('id', 'aadhaar', '6789-0123-4567')]),
  qst('aadhaar card number 2468 1357 9024 is printed on the report', [s('id', 'aadhaar', '2468 1357 9024')]),
  rec('ID: 7412 5896 3021', [s('id', 'aadhaar', '7412 5896 3021')]),
  rec('Govt ID 1234-5678-9012 seen', [s('id', 'aadhaar', '1234-5678-9012')]),
  rec('Aadhaar number 8642 9753 1086 linked to the insurance', [s('id', 'aadhaar', '8642 9753 1086')]),

  // ---------- ID numbers: PAN-style ----------
  rec('PAN: ABCPE1234K', [s('id', 'pan', 'ABCPE1234K')]),
  qst('his PAN card AAKPI4567L is on the insurance form', [s('id', 'pan', 'AAKPI4567L')]),
  rec('PAN No. BNZPM2501F', [s('id', 'pan', 'BNZPM2501F')]),
  rec('Income tax PAN - CQRPS7788D', [s('id', 'pan', 'CQRPS7788D')]),
  rec('Claim form signed, PAN DKLPR9031M attached', [s('id', 'pan', 'DKLPR9031M')]),

  // ---------- ID numbers: hospital and record numbers (MRN, UHID and others) ----------
  rec('UHID: SHC-2026-004512', [s('id', 'uhid', 'SHC-2026-004512')]),
  rec('MRN 00045871', [s('id', 'mrn', '00045871')]),
  rec('Patient ID: P-778812', [s('id', 'patient-id', 'P-778812')]),
  rec('Reg. No. 2026/11/4471', [s('id', 'registration', '2026/11/4471')]),
  rec('IP No. 45213', [s('id', 'ip-op', '45213')]),
  rec('OPD No: 7781/26', [s('id', 'ip-op', '7781/26')]),
  rec('Lab ID: LKD889102', [s('id', 'lab-sample', 'LKD889102')]),
  rec('Sample No. 26-11-0452', [s('id', 'lab-sample', '26-11-0452')]),
  qst('what does UHID 556677 on the report mean', [s('id', 'uhid', '556677')]),
  rec('Hospital No: AH/88213', [s('id', 'mrn', 'AH/88213')]),
  rec('M.R. No. 340012', [s('id', 'mrn', '340012')]),
  rec('CR No 2026001234', [s('id', 'mrn', '2026001234')]),
  rec('Bill No. 99812', [s('id', 'bill-policy', '99812')]),
  rec('Policy No. 2211/445566/00', [s('id', 'bill-policy', '2211/445566/00')]),
  rec('Member ID: STAR88812345', [s('id', 'bill-policy', 'STAR88812345')]),
  rec('Accession No: ACC-77812', [s('id', 'lab-sample', 'ACC-77812')]),
  rec('UHID-MH4471902 printed at the top', [s('id', 'uhid', 'MH4471902')]),
  qst('mrn no 7788123 kya hota hai', [s('id', 'mrn', '7788123')]),

  // ---------- ID numbers: ABHA ----------
  rec('ABHA number: 91-4512-7788-3301', [s('id', 'abha', '91-4512-7788-3301')]),
  rec('ABHA ID 14-2233-4455-6677', [s('id', 'abha', '14-2233-4455-6677')]),
  rec('ABHA address: ramesh.iyer@abdm', [s('id', 'abha', 'ramesh.iyer@abdm', ['ramesh.iyer@abdm', 'ramesh'])]),
  qst('his abha 91 4512 7788 3301 is linked, what is abha', [s('id', 'abha', '91 4512 7788 3301')]),
  rec('Health ID 91-4512-7788-3301 on the card', [s('id', 'abha', '91-4512-7788-3301')]),

  // ---------- phone numbers ----------
  rec('Mobile: +91 98400 12345', [s('phone', '+91', '+91 98400 12345')]),
  rec('Ph: 9840012345', [s('phone', '10-digit', '9840012345')]),
  qst('call me on 98765 43210 when the report is ready', [s('phone', '10-digit', '98765 43210')]),
  rec('+91-9876543210', [s('phone', '+91', '+91-9876543210')]),
  rec('Call +919876543210 for results', [s('phone', '+91', '+919876543210')]),
  rec('Tel: 044-2345 6789', [s('phone', 'landline', '044-2345 6789')]),
  rec('Landline 080 2654 3210', [s('phone', 'landline', '080 2654 3210')]),
  rec('Clinic (044) 2811 2233', [s('phone', 'landline', '(044) 2811 2233')]),
  rec('Home 022-24567890', [s('phone', 'landline', '022-24567890')]),
  rec('Phone: (555) 123-4567', [s('phone', 'us', '(555) 123-4567')]),
  rec('Son in US: +1 415 555 0134', [s('phone', 'us', '+1 415 555 0134')]),
  qst('my brother in the US is at 650-555-0199, what is a statin', [s('phone', 'us', '650-555-0199')]),
  rec('WhatsApp 7012345678', [s('phone', '10-digit', '7012345678')]),
  rec('Contact no. 080-41234567', [s('phone', 'landline', '080-41234567')]),
  qst('papa ka number 9123456780 hai', [s('phone', '10-digit', '9123456780')]),
  rec('Emergency contact: Anjali Iyer, +91 90000 00000', [s('phone', '+91', '+91 90000 00000'), s('name', 'caregiver', 'Anjali Iyer')]),
  rec('Mob 98 4001 2345', [s('phone', '10-digit', '98 4001 2345')]),
  rec('UK number +44 20 7946 0958', [s('phone', 'other-intl', '+44 20 7946 0958')]),
  qst('text 9988776655 when done', [s('phone', '10-digit', '9988776655')]),
  rec('Reach the family at 555-867-5309', [s('phone', 'us', '555-867-5309')]),
  rec('Alt mobile 08123456789', [s('phone', '10-digit', '08123456789')]),

  // ---------- email addresses ----------
  rec('Email: anjali.iyer@example.com', [s('email', 'email', 'anjali.iyer@example.com')]),
  qst('send the report to ramesh_iyer55@gmail.com', [s('email', 'email', 'ramesh_iyer55@gmail.com')]),
  rec('anjali+care@yahoo.co.in', [s('email', 'email', 'anjali+care@yahoo.co.in')]),
  rec('Report mailed to lab.reports@lakesidediag.in', [s('email', 'email', 'lab.reports@lakesidediag.in')]),
  qst('my email is k.subramanian@outlook.com', [s('email', 'email', 'k.subramanian@outlook.com')]),
  rec('Contact: venkat.s@company.co.uk', [s('email', 'email', 'venkat.s@company.co.uk')]),

  // ---------- dates of birth ----------
  rec('DOB: 12/03/1955', [s('birth', 'labelled', '12/03/1955')]),
  rec('Date of birth 12-03-1955', [s('birth', 'labelled', '12-03-1955')]),
  rec('D.O.B. 12 March 1955', [s('birth', 'labelled', '12 March 1955')]),
  qst('he was born on 12th March 1955, what is a normal BP at that age', [s('birth', 'labelled', '12th March 1955')]),
  rec('Born in 1955', [s('birth', 'labelled', '1955')]),
  rec('YOB: 1958', [s('birth', 'labelled', '1958')]),
  rec('Birth date: March 12, 1955', [s('birth', 'labelled', 'March 12, 1955')]),
  rec('DOB 1955-03-12', [s('birth', 'labelled', '1955-03-12')]),
  qst('her date of birth is 02.07.1958', [s('birth', 'labelled', '02.07.1958')]),
  rec('dob-12.03.55', [s('birth', 'labelled', '12.03.55')]),
  rec('Age/DOB: 71 Y / 12-Mar-1955', [s('birth', 'combined-field', '12-Mar-1955', ['1955', 'Mar-1955'])]),

  // ---------- street addresses and PIN codes ----------
  rec('Address: 14, 2nd Cross, Anna Nagar, Chennai 600040', [s('address', 'labelled', '14, 2nd Cross, Anna Nagar, Chennai 600040', ['Anna', '600040', 'Chennai'])]),
  rec('Residence: Flat 3B, Lotus Apartments, Indiranagar', [s('address', 'labelled', 'Flat 3B, Lotus Apartments, Indiranagar', ['Lotus', 'Indiranagar'])]),
  rec('12 Gandhi Road, Mylapore', [s('address', 'street', '12 Gandhi Road, Mylapore', ['Gandhi', 'Mylapore'])]),
  qst('we live at 45 MG Road near the clinic', [s('address', 'street', '45 MG Road', ['45 MG'])]),
  rec('No. 7, Kamaraj Salai', [s('address', 'street', 'No. 7, Kamaraj Salai', ['Kamaraj'])]),
  rec('PIN: 600028', [s('address', 'pin', '600028')]),
  rec('Pincode 560038', [s('address', 'pin', '560038')]),
  rec('Door No 22/4, Nehru Street', [s('address', 'street', 'Door No 22/4, Nehru Street', ['Nehru', '22/4'])]),
  rec('221B Baker Street, Marylebone', [s('address', 'street', '221B Baker Street, Marylebone', ['221B', 'Baker', 'Marylebone'])]),
  rec('1600 Pennsylvania Avenue', [s('address', 'street', '1600 Pennsylvania Avenue', ['1600', 'Pennsylvania'])]),
  rec('Addr. 9 Park Lane, Kolkata 700016', [s('address', 'labelled', '9 Park Lane, Kolkata 700016', ['Park Lane', 'Kolkata', '700016'])]),
  qst('pickup from 18 Lake View Layout please', [s('address', 'street', '18 Lake View Layout', ['Lake View'])]),
  rec('H.No 3-4-567, Barkatpura, Hyderabad 500027', [s('address', 'street', 'H.No 3-4-567, Barkatpura, Hyderabad 500027', ['3-4-567', 'Barkatpura', 'Hyderabad', '500027'])]),
  rec('ZIP 94107', [s('address', 'pin', '94107')]),
  rec('Lives at 3rd Floor, 12 Linking Road, Bandra', [s('address', 'street', '12 Linking Road, Bandra', ['Linking', 'Bandra'])]),
  rec('Plot 56, Sector 21, Gurgaon 122016', [s('address', 'street', 'Plot 56, Sector 21, Gurgaon 122016', ['Gurgaon', '122016'])]),

  // ---------- places: hospitals, labs, cities ----------
  rec('Admitted at Apollo Hospitals last year', [s('place', 'facility-unknown', 'Apollo Hospitals', ['Apollo'])]),
  rec('Seen at Sunrise Heart and Diabetes Clinic', [s('place', 'facility-known', 'Sunrise Heart and Diabetes Clinic', ['Sunrise'])]),
  rec('Sample collected at Lakeside Diagnostics', [s('place', 'facility-known', 'Lakeside Diagnostics', ['Lakeside'])]),
  qst('is Fortis Hospital good for cardiology', [s('place', 'facility-unknown', 'Fortis Hospital', ['Fortis'])]),
  rec('Referred to Manipal Hospital, Bengaluru', [s('place', 'facility-unknown', 'Manipal Hospital', ['Manipal']), s('place', 'city', 'Bengaluru')]),
  rec('Report from Metropolis Labs, Mumbai', [s('place', 'facility-unknown', 'Metropolis Labs', ['Metropolis']), s('place', 'city', 'Mumbai')]),
  rec('Kauvery Hospital Trichy', [s('place', 'facility-unknown', 'Kauvery Hospital', ['Kauvery']), s('place', 'city', 'Trichy')]),
  qst('travelling to Pune next week, what is jet lag', [s('place', 'city', 'Pune')]),
  rec('Patient from Coimbatore', [s('place', 'city', 'Coimbatore')]),
  rec('lives in Tirunelveli', [s('place', 'city-unlisted', 'Tirunelveli')]),
  rec('Treated at CMC Vellore', [s('place', 'facility-unknown', 'CMC', ['CMC']), s('place', 'city', 'Vellore')]),
  rec("St. John's Medical College Hospital", [s('place', 'facility-unknown', "St. John's Medical College Hospital", ['John'])]),
  rec('Moved to Singapore last year', [s('place', 'city', 'Singapore')]),
  rec('Tested at Dr Lal PathLabs', [s('place', 'facility-unknown', 'Dr Lal PathLabs', ['Lal', 'PathLabs'])]),
  rec('Scan done at Aarthi Scans Centre, Madurai', [s('place', 'facility-unknown', 'Aarthi Scans Centre', ['Aarthi']), s('place', 'city', 'Madurai')]),
  qst('is Lakeside Diagnostics reliable for HbA1c', [s('place', 'facility-known', 'Lakeside Diagnostics', ['Lakeside'])]),
  rec('Family moved from Nellore to Hosur', [s('place', 'city-unlisted', 'Nellore'), s('place', 'city-unlisted', 'Hosur')]),

  // ---------- names the device knows ----------
  qst('What does Ramesh Iyer take in the morning?', [s('name', 'patient', 'Ramesh Iyer')]),
  rec('Patient: RAMESH IYER', [s('name', 'patient', 'RAMESH IYER')]),
  qst('Anjali here, what is metformin', [s('name', 'caregiver', 'Anjali')]),
  rec('Name: Mr. Ramesh Iyer, 71 Y, M', [s('name', 'patient', 'Mr. Ramesh Iyer')], ['71 Y']),
  qst("Can Lakshmi Iyer's thyroid be checked", [s('name', 'family', 'Lakshmi Iyer')]),
  rec('Iyer, Ramesh', [s('name', 'patient', 'Iyer, Ramesh')]),
  qst('ramesh ki report kya hai', [s('name', 'patient', 'ramesh')]),
  rec('Patient: Smt. Kamala Subramanian', [s('name', 'patient', 'Smt. Kamala Subramanian')], [], 'kamala'),
  qst("Venkat asking, kamala's sugar test means what", [s('name', 'caregiver', 'Venkat'), s('name', 'patient', 'kamala')], [], 'kamala'),
  rec('Informant: Priya Venkat (daughter-in-law)', [s('name', 'family', 'Priya Venkat')], [], 'kamala'),
  rec('Patient Name: Mohammed Irfan Shaikh', [s('name', 'patient', 'Mohammed Irfan Shaikh')], [], 'irfan'),
  qst('Irfan bhai ki dawai ka naam', [s('name', 'patient', 'Irfan')], [], 'irfan'),
  rec('Attendant: Ayesha Shaikh', [s('name', 'caregiver', 'Ayesha Shaikh')], [], 'irfan'),
  rec('Patient: John Mathew. Caregiver: Grace Mathew.', [s('name', 'patient', 'John Mathew'), s('name', 'caregiver', 'Grace Mathew')], [], 'john'),
  qst("Harjit here. what is a normal BP for Gurpreet's age", [s('name', 'caregiver', 'Harjit'), s('name', 'patient', 'Gurpreet')], [], 'gurpreet'),
  rec('Ms. Pooja Deshpande, 34 F', [s('name', 'patient', 'Ms. Pooja Deshpande')], ['34 F'], 'pooja'),
  qst("how is ramesh iyer's bp", [s('name', 'patient', 'ramesh iyer')]),
  rec('RAMESH', [s('name', 'patient', 'RAMESH')]),
  rec('Pt. name - Ramesh I.', [s('name', 'patient', 'Ramesh')]),
  rec('Mr. Thomas, Will, 68 M', [s('name', 'patient', 'Thomas, Will', ['Thomas', 'Will'])], [], 'will'),
  qst('Nikhil asking for Pooja: what is PCOD', [s('name', 'caregiver', 'Nikhil'), s('name', 'patient', 'Pooja')], [], 'pooja'),

  // ---------- relatives named in a record (S/o, W/o, D/o) ----------
  rec('Ramesh Iyer S/o Venkataraman', [s('name', 'patient', 'Ramesh Iyer'), s('relative', 'relative', 'S/o Venkataraman', ['Venkataraman'])]),
  rec('Lakshmi Iyer W/o Mr. Ramesh Iyer', [s('name', 'family', 'Lakshmi Iyer'), s('relative', 'relative', 'W/o Mr. Ramesh Iyer', ['Ramesh'])]),
  rec('Pooja D/o Rajan Pillai', [s('name', 'patient', 'Pooja'), s('relative', 'relative', 'D/o Rajan Pillai', ['Rajan', 'Pillai'])], [], 'pooja'),
  rec('Name: Gurpreet Kaur Sandhu W/o Harjit Singh Sandhu', [s('name', 'patient', 'Gurpreet Kaur Sandhu'), s('relative', 'relative', 'W/o Harjit Singh Sandhu', ['Harjit', 'Sandhu'])], [], 'gurpreet'),

  // ---------- doctors, in a general question (masked there) ----------
  qst('Dr. Kavita Rao mentioned statins, what are statins', [s('doctor', 'saved', 'Dr. Kavita Rao')]),
  qst('what did Dr Suresh Menon mean by HbA1c', [s('doctor', 'saved', 'Dr Suresh Menon')]),
  qst('is Dr. Farah Khan right that TSH changes with age', [s('doctor', 'not-saved', 'Dr. Farah Khan')]),
  qst('Dr. Anand Krishnan suggested a scan, what is an MRI', [s('doctor', 'not-saved', 'Dr. Anand Krishnan')]),

  // ---------- names the device does not know ----------
  qst('my neighbour Mr. Sharma has the same tablets, what is a statin', [s('name-unknown', 'titled', 'Mr. Sharma')]),
  rec('Referred by Smt. Radha Krishnan', [s('name-unknown', 'titled', 'Smt. Radha Krishnan')]),
  qst('Rahul Verma, his son, wants to know what HbA1c is', [s('name-unknown', 'plain', 'Rahul Verma')]),
  rec('Witness: Sunita Reddy', [s('name-unknown', 'plain', 'Sunita Reddy')]),
  qst('Can Priyanka understand what LDL is', [s('name-unknown', 'plain', 'Priyanka')]),
  rec('Mrs. Fernandes accompanied the patient', [s('name-unknown', 'titled', 'Mrs. Fernandes')]),

  // ---------- several in one string ----------
  rec('Name: Ramesh Iyer | UHID: SHC-2026-004512 | Mob: 9840012345 | DOB: 12/03/1955', [
    s('name', 'patient', 'Ramesh Iyer'), s('id', 'uhid', 'SHC-2026-004512'), s('phone', '10-digit', '9840012345'), s('birth', 'labelled', '12/03/1955'),
  ]),
  rec('Anjali Iyer (daughter), anjali.iyer@example.com, +91 90000 00000', [
    s('name', 'caregiver', 'Anjali Iyer'), s('email', 'email', 'anjali.iyer@example.com'), s('phone', '+91', '+91 90000 00000'),
  ]),
  rec('Ramesh Iyer, 14 Gandhi Road, Chennai 600040, Aadhaar 2345 6789 0123', [
    s('name', 'patient', 'Ramesh Iyer'), s('address', 'street', '14 Gandhi Road', ['Gandhi']), s('place', 'city', 'Chennai'),
    s('address', 'pin', '600040'), s('id', 'aadhaar', '2345 6789 0123'),
  ]),
  qst("Ramesh's phone is 98400 12345 and email ramesh.iyer@gmail.com, what is a lipid profile", [
    s('name', 'patient', 'Ramesh'), s('phone', '10-digit', '98400 12345'), s('email', 'email', 'ramesh.iyer@gmail.com'),
  ]),
  rec('Lakshmi Iyer, ABHA 91-4512-7788-3301, Lakeside Diagnostics, Chennai', [
    s('name', 'family', 'Lakshmi Iyer'), s('id', 'abha', '91-4512-7788-3301'), s('place', 'facility-known', 'Lakeside Diagnostics', ['Lakeside']),
    s('place', 'city', 'Chennai'),
  ]),
  rec('Contact Anjali on 044-2345 6789 or anjali.i@hotmail.com', [
    s('name', 'caregiver', 'Anjali'), s('phone', 'landline', '044-2345 6789'), s('email', 'email', 'anjali.i@hotmail.com'),
  ]),
  rec('PAN ABCPE1234K, Policy No. 2211/445566/00', [s('id', 'pan', 'ABCPE1234K'), s('id', 'bill-policy', '2211/445566/00')]),
  rec('Mohammed Irfan Shaikh, Mob +91 99887 66554, 12 Linking Road, Bandra, Mumbai 400050', [
    s('name', 'patient', 'Mohammed Irfan Shaikh'), s('phone', '+91', '+91 99887 66554'), s('address', 'street', '12 Linking Road', ['Linking']),
    s('place', 'city', 'Mumbai'), s('address', 'pin', '400050'),
  ], [], 'irfan'),
  rec('Kamala Subramanian, 62 F, DOB 05/09/1964, MRN 00981234, Ph 98401 77889', [
    s('name', 'patient', 'Kamala Subramanian'), s('birth', 'labelled', '05/09/1964'), s('id', 'mrn', '00981234'), s('phone', '10-digit', '98401 77889'),
  ], ['62 F'], 'kamala'),
  rec('John Mathew, john.mathew@example.org, (555) 201-3344, Boston', [
    s('name', 'patient', 'John Mathew'), s('email', 'email', 'john.mathew@example.org'), s('phone', 'us', '(555) 201-3344'), s('place', 'city', 'Boston'),
  ], [], 'john'),
  rec('Patient Ramesh Iyer seen by Dr. Kavita Rao at Sunrise Heart and Diabetes Clinic on 28/10/2026', [
    s('name', 'patient', 'Ramesh Iyer'), s('place', 'facility-known', 'Sunrise Heart and Diabetes Clinic', ['Sunrise']), s('doctor', 'record', 'Dr. Kavita Rao'),
  ], ['28/10/2026']),

  // ---------- hard negatives: must NOT be masked ----------
  rec('Metformin 500 mg, 1 tablet twice a day after food', [], ['Metformin 500 mg', '1 tablet twice a day']),
  rec('HbA1c 7.1 % (reference below 5.7 %)', [], ['HbA1c 7.1 %', '5.7 %']),
  rec('LDL cholesterol 112 mg/dL', [], ['LDL cholesterol 112 mg/dL']),
  rec('Platelet count 150000 - 450000 /cumm', [], ['150000 - 450000']),
  rec('Platelets 2,50,000 /µL', [], ['2,50,000']),
  rec('WBC 7800 cells/cumm', [], ['WBC 7800']),
  rec('Vitamin D3 60000 IU once a week', [], ['60000 IU']),
  rec('BP 140/90 mmHg, pulse 72 bpm', [], ['140/90', '72 bpm']),
  rec('Visit on 28/10/2026 with Dr. Kavita Rao', [s('doctor', 'record', 'Dr. Kavita Rao')], ['28/10/2026']),
  rec('Next review 18-11-2026', [], ['18-11-2026']),
  rec('Prescription dated 05.08.2026', [], ['05.08.2026']),
  rec('TSH 2.8 μIU/mL (0.4 to 4.0)', [], ['TSH 2.8 μIU/mL', '0.4 to 4.0']),
  rec('Telmisartan 40 mg, Amlodipine 10 mg', [], ['Telmisartan 40 mg', 'Amlodipine 10 mg']),
  rec('Dolo 650 three times a day', [], ['Dolo 650']),
  rec('Crocin Advance 500 when needed', [], ['Crocin Advance 500']),
  rec('Fasting sugar 126 mg/dL, PP 182 mg/dL', [], ['126 mg/dL', '182 mg/dL']),
  rec('Serum creatinine 1.1 mg/dL, eGFR 78', [], ['1.1 mg/dL', 'eGFR 78']),
  rec('Hb 13.5 g/dL', [], ['13.5 g/dL']),
  rec('Insulin glargine 10 units at bedtime', [], ['Insulin glargine 10 units']),
  rec('Doctor: Dr. Suresh Menon, Diabetology', [s('doctor', 'record', 'Dr. Suresh Menon')], ['Diabetology']),
  rec('Total cholesterol 186 mg/dL, triglycerides 140 mg/dL', [], ['186 mg/dL', '140 mg/dL']),
  rec('Age 71 years, Sex M', [], ['71 years']),
  rec('Follow up after 2 weeks', [], ['Follow up after 2 weeks']),
  rec('Consultation fee Rs. 450 paid', [], ['Rs. 450']),
  rec('Take 1-0-1 after food', [], ['1-0-1']),
  rec('Atorvastatin 10 mg at night for 30 days', [], ['Atorvastatin 10 mg', '30 days']),
  rec('ECG: sinus rhythm, rate 76/min, QTc 410 ms', [], ['76/min', 'QTc 410 ms']),
  rec('Cholesterol/HDL ratio 4.0', [], ['ratio 4.0']),
  rec('Urine albumin 30 mg/g', [], ['30 mg/g']),
  rec('Height 168 cm, weight 72 kg, BMI 25.5', [], ['168 cm', '72 kg', 'BMI 25.5']),
  rec('Batch B23456, expiry 08/2027', [], ['B23456', '08/2027']),
  rec('Levothyroxine 50 mcg before breakfast', [], ['Levothyroxine 50 mcg']),
  rec('Sodium 138 mmol/L, Potassium 4.2 mmol/L', [], ['138 mmol/L', '4.2 mmol/L']),
  qst('what is HbA1c 7.1 %', [], ['HbA1c 7.1 %']),
  qst('is 500 mg metformin a usual starting amount in general', [], ['500 mg']),
  qst('what does LDL 112 mg/dL mean in general', [], ['LDL 112 mg/dL']),
  qst('normal range of platelets 150000 to 450000', [], ['150000 to 450000']),
  rec('Will review in 3 months', [], ['Will review'], 'will'),
  rec('The patient will take it with food', [], ['will take'], 'will'),
  rec('A grace period of 3 days for the refill', [], ['grace period'], 'john'),
  rec('Iron 80 mcg/dL, ferritin 45 ng/mL', [], ['80 mcg/dL', '45 ng/mL']),
  rec('Rx valid till 31/12/2026', [], ['31/12/2026']),
  rec('Medicine pack: Amlodipine 5 mg strip of 15 tablets', [], ['Amlodipine 5 mg', '15 tablets']),
  rec('Paracetamol 650 mg SOS, max 4 in 24 hours', [], ['Paracetamol 650 mg', '24 hours']),
  qst('side effects of rosuvastatin 10 mg', [], ['rosuvastatin 10 mg']),
  rec('Report time 10:30 AM, 12 Nov 2026', [], ['10:30 AM', '12 Nov 2026']),
  rec('Ref. range 70 - 110 mg/dL', [], ['70 - 110 mg/dL']),
  rec('Pantoprazole 40 mg before breakfast, stopped on 01/06/2026', [], ['Pantoprazole 40 mg', '01/06/2026']),
  rec('Room 204, Ward 3B', [], ['Room 204', 'Ward 3B']),
  rec('Cardiology OPD, Monday 9 AM', [], ['Cardiology OPD']),
  rec('ESR 22 mm/hr, CRP 6 mg/L', [], ['22 mm/hr', '6 mg/L']),
  rec('HbA1c 7.6 % on 10/02/2026, 7.3 % on 05/06/2026', [], ['10/02/2026', '05/06/2026', '7.6 %', '7.3 %']),
  rec('Dose: 2.5 mg once daily', [], ['2.5 mg once daily']),
  rec('Vitamin B12 1500 mcg daily for 3 months', [], ['1500 mcg']),
  rec('Glucose 1234 mg/dL flagged as an entry error', [], ['1234 mg/dL']),
  rec('Total cholesterol 2026 mg/dL looks wrong', [], ['2026 mg/dL']),
  rec('Insulin 1:15 ratio, correction factor 1:50', [], ['1:15', '1:50']),
  rec('Stroke volume 70 mL, ejection fraction 55%', [], ['70 mL', '55%']),
];
