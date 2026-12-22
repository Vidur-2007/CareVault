import { describe, expect, it } from 'vitest';
import type { AskChunk } from '../../../contract/assistant';
import { deidentify, PATIENT, REMOVED, type AskIdentity } from './deidentify';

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

  it('keeps doctors\' names, even one that shares a word with the person\'s name', () => {
    const who = { ...WHO, prescribers: ['Dr. Kavita Iyer'] };
    expect(sent('Doctor: Dr. Kavita Iyer, Cardiology. Patient: Ramesh Iyer.', who)).toBe(`Doctor: Dr. Kavita Iyer, Cardiology. Patient: ${PATIENT}.`);
    expect(sent('Seen by Dr Menon.')).toBe('Seen by Dr Menon.');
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
