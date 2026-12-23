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

  it('keeps doctors’ names for record questions', () => {
    const out = deidentify('Prescriptions from Dr. Kavita Rao', [], WHO);
    expect(out.question).toBe('Prescriptions from Dr. Kavita Rao');
    expect(out.masked.doctor).toBeUndefined();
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
