import { describe, expect, it } from 'vitest';
import { contactName, deidentify, maskedText, maskGeneralQuestion, otherPeople, REMOVED, type AskIdentity } from './askMask';

const WHO: AskIdentity = {
  name: 'Ramesh Iyer',
  caregiverName: 'Anjali Iyer',
  emergencyContact: 'Anjali Iyer, +91 90000 00000',
  otherNames: ['Lakshmi Iyer'],
  facilities: ['Lakeside Diagnostics'],
  prescribers: ['Dr. Kavita Rao'],
};

describe('what is masked, counted by kind', () => {
  it('counts each different thing once, never with its value', () => {
    const out = deidentify('Did Ramesh go to Lakeside Diagnostics in Chennai?', [
      { id: 'd1', text: 'Ramesh Iyer, UHID: AB12345, phone 98400 12345, seen at Lakeside Diagnostics, Chennai. Email a@b.in.', medicineId: null, documentId: null, always: false },
    ], WHO);
    expect(out.masked).toEqual({ name: 1, place: 2, id: 1, phone: 1, email: 1 });
    expect(JSON.stringify(out.masked)).not.toMatch(/Ramesh|Chennai|AB12345|98400/);
    expect(maskedText(out.masked)).toBe('1 name, 2 places, 1 ID number, 1 phone number and 1 email address');
  });

  it('says nothing when nothing was masked', () => {
    expect(deidentify('How is Amlodipine taken?', [], WHO).masked).toEqual({});
    expect(maskedText({})).toBe('');
    expect(maskedText({ name: 2 })).toBe('2 names');
  });

  it('masks doctors’ names for record questions too, the same in the question and the records, and puts them back', () => {
    const out = deidentify('Prescriptions from Dr. Kavita Rao', [
      { id: 'd1', text: 'Prescription "BP review", dated 2026-10-28. Doctor: Dr. Kavita Rao, Cardiology.', medicineId: null, documentId: null, always: false },
      { id: 'd2', text: 'Discharge summary. Seen by Dr. Anil Kumar.', medicineId: null, documentId: null, always: false },
    ], WHO);
    expect(out.question).toBe('Prescriptions from Doctor 1');
    expect(out.records[0].text).toBe('Prescription "BP review", dated 2026-10-28. Doctor: Doctor 1, Cardiology.');
    // A doctor the device has not saved, named with the title, is masked too.
    expect(out.records[1].text).toBe('Discharge summary. Seen by Doctor 2.');
    expect(JSON.stringify(out)).not.toMatch(/Kavita|Rao|Anil|Kumar/);
    expect(out.masked.doctor).toBe(2);
    expect(out.restore('Doctor 1 wrote it; Doctor 2 saw him.')).toBe('Dr. Kavita Rao wrote it; Dr. Anil Kumar saw him.');
  });
});

describe('a general question for Gemini', () => {
  it('masks names, doctors, ID numbers, phones, emails and dates of birth, and puts names back', () => {
    const q = 'My father Ramesh Iyer (DOB 12/03/1955, Aadhaar 1234 5678 9012, ramesh@example.com, +91 98400 12345) was told by Dr. Kavita Rao to take metformin. What is it for?';
    const out = maskGeneralQuestion(q, WHO);
    expect(out.question).not.toMatch(/Ramesh|Iyer|1955|1234 5678|example\.com|98400|Kavita|Rao/);
    expect(out.question).toContain('Patient A');
    expect(out.question).toContain('Doctor 1');
    expect(out.question).toContain(REMOVED.birth);
    expect(out.question).toContain(REMOVED.email);
    expect(out.question).toContain('metformin');
    expect(out.masked).toMatchObject({ name: 1, doctor: 1, birth: 1, id: 1, email: 1, phone: 1 });
    expect(out.restore('Doctor 1 prescribed it for Patient A.')).toBe('Dr. Kavita Rao prescribed it for Ramesh Iyer.');
    expect('records' in out).toBe(false);
  });

  it('masks a doctor it does not know by the Dr. pattern', () => {
    expect(maskGeneralQuestion('Dr. Suresh Menon said statins. What are they?', WHO).question).toBe('Doctor 1 said statins. What are they?');
  });
});

describe('the emergency contact and the other people around them', () => {
  const who: AskIdentity = {
    name: 'Ramesh Iyer',
    caregiverName: 'Anjali Iyer',
    emergencyContact: 'Ravi Iyer (son), +91 98400 12345',
    otherNames: otherPeople([{ name: 'Lakshmi Iyer', caregiverName: 'Anjali Iyer', emergencyContact: 'Mrs. Meena Rao, neighbour, 044 2811 2233' }]),
    prescribers: [],
  };

  it('reads the name in a contact as people write it', () => {
    expect(contactName('Anjali Iyer, +91 90000 00000')).toBe('Anjali Iyer');
    expect(contactName('Ravi (son) 98400 12345')).toBe('Ravi');
    expect(contactName('Son Ravi - 9840012345')).toBe('Ravi');
    expect(contactName('Mrs. Meena Rao, neighbour, 044 2811 2233')).toBe('Meena Rao');
    expect(contactName('9840012345')).toBe('');
    expect(contactName(null)).toBe('');
  });

  it('masks the contact’s name on its own, in the question and the records, and puts it back', () => {
    const out = deidentify('Ravi called about the reports. Did Meena bring them?', [
      { id: 'n1', text: 'Escort: Ravi Iyer. Brought by Meena Rao, neighbour of Lakshmi.', medicineId: null, documentId: null, always: false },
    ], who);
    const sent = JSON.stringify([out.question, out.records]);
    expect(sent).not.toMatch(/Ravi|Meena|Lakshmi|Rao/);
    expect(out.question).toBe('Contact A called about the reports. Did Family member 2 bring them?');
    expect(out.restore('Contact A called.')).toBe('Ravi Iyer called.');
  });

  it('a caregiver shared by two people is the caregiver, not another family member', () => {
    expect(who.otherNames).toEqual(['Lakshmi Iyer', 'Anjali Iyer', 'Meena Rao']);
    const out = deidentify('Anjali and Lakshmi', [], who);
    expect(out.question).toBe('Caregiver A and Family member 1');
  });
});

describe('numbers and names written in other forms', () => {
  const sent = (text: string) => deidentify(text, [], WHO).question;

  it('a character that shows nothing does not hide a number or a name', () => {
    expect(sent('Call 98400\u200b12345')).toBe(`Call ${REMOVED.phone}`);
    expect(sent('Call 98400\u206012345 or 98400\u00ad12345')).toBe(`Call ${REMOVED.phone} or ${REMOVED.phone}`);
    expect(sent('Ram\u200besh has a fever')).toBe('Patient A has a fever');
    expect(sent('Aadhaar 2345\u20036789\u20030123')).toBe(REMOVED.id);
    expect(sent('Call 98400\u201112345')).toBe(`Call ${REMOVED.phone}`);
  });

  it('digits of other scripts and full-width forms are numbers too', () => {
    expect(sent('फ़ोन ९८४००१२३४५')).toBe(`फ़ोन ${REMOVED.phone}`);
    expect(sent('आधार २३४५ ६७८९ ०१२३')).toBe(`आधार ${REMOVED.id}`);
    expect(sent('தொலைபேசி ௯௮௪௦௦ ௧௨௩௪௫')).toBe(`தொலைபேசி ${REMOVED.phone}`);
    expect(sent('ramesh＠example.com')).toBe(REMOVED.email);
    expect(sent('９８４００１２３４５')).toBe(REMOVED.phone);
  });

  it('joiners stay where they shape an Indian script', () => {
    expect(sent('ക്ഷ\u200dീണം')).toBe('ക്ഷ\u200dീണം');
    expect(sent('क्\u200dष')).toBe('क्\u200dष');
  });

  it('a private-use character in the text cannot stand for something set aside', () => {
    const out = deidentify('\ue100 and Dr. Kavita Rao', [], WHO);
    expect(out.question).toBe(' and Doctor 1');
    expect(out.restore(out.question)).toBe(' and Dr. Kavita Rao');
  });
});

describe('a doctor named in part, in a general question', () => {
  it('is masked as the doctor, and put back as the doctor', () => {
    const out = maskGeneralQuestion('Rao told me to ask. Kavita said the same. Is K. Rao right about statins? Dr. Rao agreed.', WHO);
    expect(out.question).not.toMatch(/Rao|Kavita/);
    expect(out.question).toBe('Doctor 1 told me to ask. Doctor 1 said the same. Is Doctor 1 right about statins? Doctor 1 agreed.');
    expect(out.masked).toEqual({ doctor: 1 });
    expect(out.restore('Doctor 1')).toBe('Dr. Kavita Rao');
  });

  it('a word the doctor shares with the family stays the family’s, and record questions mask doctors in part too', () => {
    const who = { ...WHO, prescribers: ['Dr. Suresh Iyer'] };
    expect(maskGeneralQuestion('Iyer family: what are statins?', who).question).toBe('Patient A family: what are statins?');
    expect(deidentify('Iyer family: what are statins?', [], who).question).toBe('Patient A family: what are statins?');
    expect(deidentify('Rao told me', [], WHO).question).toBe('Doctor 1 told me');
  });
});
