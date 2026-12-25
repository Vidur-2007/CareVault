import { describe, expect, it } from 'vitest';
import type { AskChunk } from '../../../contract/assistant';
import { deidentify, maskGeneralQuestion, PATIENT, REMOVED, type AskIdentity } from './deidentify';

const chunk = (id: string, text: string): AskChunk => ({ id, text, medicineId: null, documentId: null, always: false });
const WHO: AskIdentity = {
  name: 'Ramesh Iyer',
  caregiverName: 'Anjali Iyer',
  birthYear: 1955,
  emergencyContact: 'Anjali Iyer, +91 90000 00000',
  otherNames: ['Lakshmi Iyer'],
  facilities: ['Sunrise Heart and Diabetes Clinic', 'Lakeside Diagnostics'],
  prescribers: ['Dr. Kavita Rao', 'Dr. Suresh Menon'],
};
const sent = (text: string, who: AskIdentity = WHO) => deidentify('', [chunk('d1', text)], who).records[0].text;

describe('identity is taken out before Ask sends anything', () => {
  it('replaces the person\'s name with Patient A, in full, in parts, in capitals and in the question', () => {
    const out = deidentify("What did ramesh take after Ramesh Iyer's visit?", [chunk('d1', 'Name: RAMESH IYER. Mr. Iyer was seen.')], WHO);
    expect(out.question).toBe(`What did ${PATIENT} take after ${PATIENT}'s visit?`);
    expect(out.records[0].text).toBe(`Name: ${PATIENT}. Mr. ${PATIENT} was seen.`);
    expect(JSON.stringify(out.records)).not.toMatch(/ramesh|iyer/i);
  });

  it('names the caregiver and other family members with their own placeholders', () => {
    expect(sent('Brought by Anjali Iyer. Mother Lakshmi Iyer also seen.')).toBe('Brought by Caregiver A. Mother Family member 1 also seen.');
  });

  it('masks doctors\' names as doctors, even one that shares a word with the person\'s name', () => {
    const who = { ...WHO, prescribers: ['Dr. Kavita Iyer'] };
    expect(sent('Doctor: Dr. Kavita Iyer, Cardiology. Patient: Ramesh Iyer.', who)).toBe(`Doctor: Doctor 1, Cardiology. Patient: ${PATIENT}.`);
    expect(sent('Seen by Dr Menon.')).toBe('Seen by Doctor 1.');
  });

  it('removes dates of birth but keeps the dates of the records', () => {
    expect(sent('DOB: 12/03/1955. Report dated 2026-10-20.')).toBe(`${REMOVED.birth}. Report dated 2026-10-20.`);
    expect(sent('Date of birth 12 March 1955; born in 1955')).toBe(`${REMOVED.birth}; ${REMOVED.birth}`);
    expect(sent('D.O.B. - March 12, 1955')).toBe(REMOVED.birth);
  });

  it('removes phone numbers in their usual shapes, and the emergency contact', () => {
    expect(sent('Call +91 98400 12345 or 98400 12345 or 9840012345.')).toBe(`Call ${REMOVED.phone} or ${REMOVED.phone} or ${REMOVED.phone}.`);
    expect(sent('Clinic: 044-2345 6789. Mob: 98400-12345')).toBe(`Clinic: ${REMOVED.phone}. ${REMOVED.phone}`);
    expect(sent('US office (555) 123-4567')).toBe(`US office ${REMOVED.phone}`);
    expect(sent('Emergency: Anjali Iyer, +91 90000 00000.')).toBe(`Emergency: ${REMOVED.contact}.`);
    expect(sent('Write to ramesh.iyer@example.com')).toBe(`Write to ${REMOVED.email}`);
  });

  it('does not take lab values, ranges or doses for phone numbers', () => {
    const lab = 'Lab result 2026-10-20: Platelets 250000 /cumm (reference as printed: 150000 - 450000). HbA1c 7.2 %. Dolo 650 mg, 1-0-1.';
    expect(sent(lab)).toBe(lab);
  });

  it('removes patient and record numbers by their labels, and Aadhaar-shaped numbers', () => {
    expect(sent('UHID: MH2026/0045. MRN 778812. Reg. No. 45-2231. IP No: 99812.')).toBe(`${REMOVED.id}. ${REMOVED.id}. ${REMOVED.id}. ${REMOVED.id}.`);
    expect(sent('Aadhaar 1234 5678 9012 and ABHA ID 91-2345-6789-0123')).toBe(`${REMOVED.id} and ${REMOVED.id}`);
    expect(sent('Patient ID: P-00417')).toBe(REMOVED.id);
    // A label word in an ordinary sentence is not an ID.
    expect(sent('The patient no longer takes it.')).toBe('The patient no longer takes it.');
  });

  it('removes addresses, PIN codes and a relative named as S/o or W/o', () => {
    expect(sent('Address: 12, Gandhi Road, Adyar; seen today')).toBe(`${REMOVED.address}; seen today`);
    expect(sent('Lives at 45 Lake View Street near the park')).toBe(`Lives at ${REMOVED.address} near the park`);
    expect(sent('PIN: 600020')).toBe(REMOVED.address);
    expect(sent('Ramesh S/o Venkat Iyer')).toBe(`${PATIENT} ${REMOVED.relative}`);
  });

  it('replaces hospitals and cities with numbered places, the same one each time', () => {
    const out = deidentify('Reports from Lakeside Diagnostics?', [
      chunk('d1', 'Place: Sunrise Heart and Diabetes Clinic.'),
      chunk('d2', 'Place: Lakeside Diagnostics. Referred to St. Mary\'s Hospital, Chennai - 600028.'),
    ], WHO);
    expect(out.question).toBe('Reports from Hospital 1?');
    expect(out.records.map((r) => r.text)).toEqual([
      'Place: Hospital 2.',
      'Place: Hospital 1. Referred to Hospital 3, City 1.',
    ]);
  });

  it('puts names and places back into the answer on the device, and leaves removed details removed', () => {
    const out = deidentify('When did Ramesh last visit?', [chunk('d1', 'Prescription, dated 2026-10-20. Place: Sunrise Heart and Diabetes Clinic, Bengaluru. Ph: 98400 12345.')], WHO);
    const answer = out.restore(`${PATIENT}'s last visit was to Hospital 1 in City 1 on 20 October 2026. Hospital 9 is unknown.`);
    expect(answer).toBe("Ramesh Iyer's last visit was to Sunrise Heart and Diabetes Clinic in Bengaluru on 20 October 2026. Hospital 9 is unknown.");
    expect(out.records[0].text).not.toContain('98400');
  });

  it('keeps record ids and the fields the device needs, and stays within the server\'s limits', () => {
    const records = [{ id: 'm1', text: 'Medicine reported as taken: Dolo 650.', medicineId: 'med-1', documentId: 'doc-1', always: true }];
    const out = deidentify('x'.repeat(500), records, WHO);
    expect(out.records[0]).toEqual(records[0]);
    expect(deidentify(`${'Ramesh '.repeat(80)}`, [], WHO).question.length).toBeLessThanOrEqual(500);
  });

  it('does not match a name inside a longer word, and matches everyday-word names only with a capital', () => {
    expect(sent('Rameshwaram trip', WHO)).toBe('Rameshwaram trip');
    const grace = { name: 'Grace Thomas' };
    expect(sent('Grace has a fever. By the grace of the dose.', grace)).toBe(`${PATIENT} has a fever. By the grace of the dose.`);
  });
});

describe('identifiers in their other shapes', () => {
  const { id, phone, birth, address } = REMOVED;

  it('removes PAN numbers, labelled or not, and leaves a medicine called Pan alone', () => {
    expect(sent('PAN: BQRPK4410M')).toBe(id);
    expect(sent('pan no. bqrpk4410m on the claim')).toBe(`${id} on the claim`);
    expect(sent('Form signed with AFZPK7190C today')).toBe(`Form signed with ${id} today`);
    expect(sent('Pan 40 once daily, Pan-D 40 mg')).toBe('Pan 40 once daily, Pan-D 40 mg');
  });

  it('removes Aadhaar and ABHA numbers whole, with spaces, hyphens or none, and ABHA addresses', () => {
    expect(sent('Card 3456-7890-1234 on the form')).toBe(`Card ${id} on the form`);
    expect(sent('aadhaar no 345678901234')).toBe(id);
    expect(sent('ABHA 12 3456 7890 1234 linked')).toBe(`${id} linked`);
    expect(sent('Health card 12-3456-7890-1234')).toBe(`Health card ${id}`);
    expect(sent('abha no 12345678901234')).toBe(id);
    expect(sent('ABHA address: kamala.s@abdm')).toBe(id);
    expect(sent('linked to kamala.s@sbx')).toBe(`linked to ${id}`);
    // A landline with a four-digit code is a phone, not an Aadhaar number.
    expect(sent('Clinic 0422 2345 6789')).toBe(`Clinic ${phone}`);
  });

  it('removes record numbers written loosely, as in a question', () => {
    expect(sent('what is uhid no 44718')).toBe(`what is ${id}`);
    expect(sent('ip no. 88123 kab mila')).toBe(`${id} kab mila`);
    expect(sent('MRN# 334455')).toBe(id);
  });

  it('removes landlines in their Indian shapes', () => {
    expect(sent('Clinic (080) 4123 4567')).toBe(`Clinic ${phone}`);
    expect(sent('Home 0422-2345678')).toBe(`Home ${phone}`);
    expect(sent('Office +91 80 4123 4567')).toBe(`Office ${phone}`);
    expect(sent('Desk 040 2345 6789')).toBe(`Desk ${phone}`);
  });

  it('removes dates of birth however they are written, keeping the age and the dates of visits', () => {
    expect(sent('DOB 12-Mar-55')).toBe(birth);
    expect(sent('her date of birth was 5th Aug 1958')).toBe(`her ${birth}`);
    expect(sent('Age/DOB: 68 Yrs / 05 Aug 1958')).toBe(`Age/DOB: 68 Yrs / ${birth}`);
    expect(sent('born on 3rd March 1950')).toBe(birth);
    expect(sent('d.o.b-12/03/55')).toBe(birth);
    expect(sent('Report date: 12-Mar-2026. Next review 18-11-2026, Monday')).toBe('Report date: 12-Mar-2026. Next review 18-11-2026, Monday');
  });

  it('removes the rest of an address line, Indian house numbers and PIN codes', () => {
    expect(sent('Door No 5, Pillaiyar Koil Street, Mylapore, Chennai 600004. Seen today.')).toBe(`${address}. Seen today.`);
    expect(sent('12 Station Road, Ramapuram')).toBe(address);
    expect(sent('H.No. 8-2-293/82/A, Road No 12, Banjara Hills')).toBe(address);
    expect(sent('#12, 3rd Main, Jayanagar')).toBe(address);
    expect(sent('3-6-145, Himayatnagar')).toBe(address);
    // Three numbers with two digits last may be a date: left alone.
    expect(sent('Seen 7-1-25, Monday')).toBe('Seen 7-1-25, Monday');
    expect(sent('Flat 4C, Sea View Apartments, Worli - 400018')).toBe(address);
    expect(sent('Native place Ramapuram, Erode - 638001')).toBe('Native place City 1, City 2');
    const kept = 'Take 1-0-1 for 5 days. Rx #12 refill. Platelets 250000 /cumm. WBC 7800, Platelets - 250000.';
    expect(sent(kept)).toBe(kept);
  });

  it('replaces cities not on the list by where they stand, and hospitals known by their letters', () => {
    expect(sent('He lives in Erode with his son')).toBe('He lives in City 1 with his son');
    expect(sent('They moved from Guntur to Ongole in 2019')).toBe('They moved from City 1 to City 2 in 2019');
    expect(sent('Seen at Apollo Hospitals Karaikudi on 2 March')).toBe('Seen at Hospital 1 City 1 on 2 March');
    expect(sent('Treated at AIIMS Delhi, then admitted at NIMHANS')).toBe('Treated at Hospital 1 City 1, then admitted at Hospital 2');
    const kept = 'Admitted in ICU. Referred to ENT. Referred to Cardiology. Switched from Metformin to Glycomet. Went to Pharmacy.';
    expect(sent(kept)).toBe(kept);
  });

  it('takes a lab or clinic named after a doctor for a place, and the doctor for a doctor', () => {
    const out = deidentify('', [chunk('d1', 'Tested at Dr Batra Labs, seen by Dr Mehta')], WHO);
    expect(out.records[0].text).toBe('Tested at Hospital 1, seen by Doctor 1');
    expect(out.restore('Hospital 1, Doctor 1')).toBe('Dr Batra Labs, Dr Mehta');
  });

  it('masks anyone else named with a title or in a field for a name, and puts them back', () => {
    const out = deidentify('', [chunk('d1', "Mr. Kapoor and Mrs D'Souza came. Attendant: Ravi Kumar")], WHO);
    expect(out.records[0].text).toBe('Mr. Person 1 and Mrs Person 2 came. Attendant: Person 3');
    expect(out.restore('Person 1 and Person 3')).toBe('Kapoor and Ravi Kumar');
    expect(out.masked).toEqual({ name: 3 });
    const kept = 'MR Grade 2, MS mild. Master Health Checkup. Father: HTN. Drug name: Metformin. Referred by Self.';
    expect(sent(kept)).toBe(kept);
  });

  it('reads a name that is also a word as a name only where it reads as one', () => {
    const will = { name: 'Will Thomas' };
    expect(sent('Will review in 3 months. WILL REVIEW AFTER 3 MONTHS.', will)).toBe('Will review in 3 months. WILL REVIEW AFTER 3 MONTHS.');
    expect(sent('Will has a fever. Ask Will about it.', will)).toBe(`${PATIENT} has a fever. Ask ${PATIENT} about it.`);
    expect(sent('THOMAS, WILL. Mr. Will came.', will)).toBe(`${PATIENT}, ${PATIENT}. Mr. ${PATIENT} came.`);
    expect(sent("Name: Will. Will's sugar is high.", will)).toBe(`Name: ${PATIENT}. ${PATIENT}'s sugar is high.`);
    const may = { name: 'May Fernandes' };
    expect(sent('May cause drowsiness. May has a cough.', may)).toBe(`May cause drowsiness. ${PATIENT} has a cough.`);
  });
});

describe('places by name, from the gazetteer', () => {
  const q = (text: string, who: AskIdentity = WHO) => maskGeneralQuestion(text, who).question;

  it('replaces towns, district headquarters and neighbourhoods in any case', () => {
    expect(sent('Seen at Hospital in Kakinada; earlier treated in tiruvannamalai')).toBe('Seen at Hospital in City 1; earlier treated in City 2');
    expect(sent('Sputum sent from Lunglei, report to Koramangala')).toBe('Sputum sent from City 1, report to City 2');
    expect(q('we stay near andheri, is the flu shot free?')).toBe('we stay near City 1, is the flu shot free?');
  });

  it('finds a place before an Indian-language postposition, written apart or joined', () => {
    expect(q('Madurai la eye camp undu?')).toBe('City 1 la eye camp undu?');
    expect(q('Kollam il ninnu varunnu, is dengue common?')).toBe('City 1 il ninnu varunnu, is dengue common?');
    expect(q('Bareilly mein TB test kahan?')).toBe('City 1 mein TB test kahan?');
    expect(q('Hyderabadlo sugar camp')).toBe('City 1 lo sugar camp');
  });

  it('finds places not on the list by their endings and their words', () => {
    expect(sent('Lives in Krishnarajapuram')).toBe('Lives in City 1');
    expect(sent('Camp at Shastri Nagar, then Hosakote taluk')).toBe('Camp at City 1, then City 2 taluk');
    expect(sent('Native place: Melur')).toBe('Native place: City 1');
  });

  it('keeps diseases, scores and foods that carry a place in their name', () => {
    const kept = 'Bombay blood group, Madras eye, Delhi belly, Mysore pak, Glasgow coma scale 9/15, Lyme disease, Philadelphia chromosome.';
    expect(sent(kept)).toBe(kept);
    expect(q('Is Delhi belly worse than Madras eye?')).toBe('Is Delhi belly worse than Madras eye?');
  });

  it('gives a place the same placeholder each time, beside hospitals that keep theirs', () => {
    const out = deidentify('Is Velachery near Godavari Lake Hospital?', [chunk('d1', 'Godavari Lake Hospital, Velachery. Review at Godavari Lake Hospital.')], WHO);
    expect(out.question).toBe('Is City 1 near Hospital 1?');
    expect(out.records[0].text).toBe('Hospital 1, City 1. Review at Hospital 1.');
    expect(out.restore('City 1 and Hospital 1')).toBe('Velachery and Godavari Lake Hospital');
  });

  it('does not take a known name, or a name after a title, for a place', () => {
    const kalyan = { name: 'Kalyan Rao' };
    expect(sent('Kalyan has a cough', kalyan)).toBe(`${PATIENT} has a cough`);
    expect(sent('Mr. Hassan came with her')).toBe('Mr. Person 1 came with her');
  });

  it('removes a PIN code after any place, spaced or not', () => {
    expect(q('We are in Basavanagudi 560004, which vaccines?')).toBe('We are in City 1, which vaccines?');
    expect(sent('Thanjavur - 613 007')).toBe('City 1');
    expect(sent('Pin code 682 016, collection at 8 am')).toBe(`${REMOVED.address}, collection at 8 am`);
  });
});

describe('numbers and contacts in more shapes', () => {
  const { id, phone, address } = REMOVED;
  const q = (text: string, who: AskIdentity = WHO) => maskGeneralQuestion(text, who).question;

  it('removes labelled numbers in any grouping, with letters, spaces, hyphens or slashes', () => {
    expect(sent('UHID KMH 731 204 559, seen today')).toBe(`${id}, seen today`);
    expect(sent('Report No: MX-LB-40217. Lab No. 2026/LB/77104')).toBe(`${id}. ${id}`);
    expect(sent('Bill no BL/26/09912; Sample ID SR-55120-B')).toBe(`${id}; ${id}`);
    expect(sent('Insurance TPA ID 6610-442-871')).toBe(id);
    expect(q('health insurance policy SH-PL-77012344: is cataract covered?')).toBe(`${id}: is cataract covered?`);
    expect(sent('Passport N4471209, Voter ID XQB4471023, DL No TN09 2018 0044712')).toBe(`${id}, ${id}, ${id}`);
    expect(sent('Aadhaar XXXX XXXX 4471')).toBe(id);
  });

  it('removes codes with no label that have the shape of a record number', () => {
    expect(sent('Ref RJH/24/55102 on the card; QX-88120 at the desk; file KLM 441 902 337')).toBe(`Ref ${id} on the card; ${id} at the desk; file ${id}`);
  });

  it('leaves medicines, strengths, tests and their values alone', () => {
    const kept = 'Pan-D 40 before food. PAN 40 OD. DOLO 650 SOS. Telma-H 40. HbA1c 7.4 %. BP 210/120 mmHg. TSH 5.6. PLT 250000. '
      + 'Vit D3 60000 IU weekly. COVID-19 and ICD-10. CA-125 was 40. Room 12, Ward 4. Seen on 14-03-2026. Insurance covers 5 lakh. Test no 2.';
    expect(sent(kept)).toBe(kept);
  });

  it('removes a mobile number in any grouping, in a question too', () => {
    expect(q('ring 9123 456 780 for the camp?')).toBe(`ring ${phone} for the camp?`);
    expect(q('my number 984 501 2873 is on WhatsApp')).toBe(`my number ${phone} is on WhatsApp`);
    expect(sent('Son: +91-98450-12873, 91 98450 12873 or 098450 12873')).toBe(`Son: ${phone}, ${phone} or ${phone}`);
  });

  it('removes a street address in a question: a building, a numbered street, a landmark', () => {
    expect(q('we live at Sai Krupa Nivas, 2nd Cross, Vidyaranyapura — any BP camp?')).toBe(`we live at ${address} — any BP camp?`);
    expect(q('No. 15, 4th Cross, Malleswaram: is there a lab nearby?')).toBe(`${address}, City 1: is there a lab nearby?`);
    expect(sent('House near Hanuman Temple, Kumbalgodu')).toBe(`House ${address}`);
    expect(sent('Met With Road Traffic Accident; took the Main Road home')).toBe('Met With Road Traffic Accident; took the Main Road home');
  });

  it('takes a caregiver’s everyday-word name for a name when they say who they are or sign off', () => {
    const mark = { name: 'Rose Fernandes', caregiverName: 'Mark Fernandes' };
    expect(q('Mark here: can she take paracetamol with tea?', mark)).toBe('Caregiver A here: can she take paracetamol with tea?');
    expect(q('Rose this side, my sugar is 300', mark)).toBe('Patient A this side, my sugar is 300');
    expect(q('Is fasting needed? Thanks, Mark', mark)).toBe('Is fasting needed? Thanks, Caregiver A');
    expect(q('Mark the dates of the doses', mark)).toBe('Mark the dates of the doses');
  });
});
