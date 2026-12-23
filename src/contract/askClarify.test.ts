// "Which one did you mean?": the agreed cases R02, R03, R14, R18, A03 and the probe challenges C1
// and C2 (docs/audit/ask-cases.md, ask-qwen-results.md).
import { describe, expect, it } from 'vitest';
import { clarifyQuestion, withSearchWords, type ClarifyContext } from './askClarify';

const rao = { name: 'Dr. Kavita Rao', specialty: 'Cardiology' };
const menon = { name: 'Dr. Suresh Menon', specialty: 'Diabetology' };
const ctx: ClarifyContext = { profileName: 'Ramesh Iyer', prescribers: [rao, menon], otherProfiles: [{ id: 'p-lakshmi', name: 'Lakshmi Iyer' }] };

describe('two tests for one word (check b)', () => {
  it('offers blood sugar and HbA1c for "sugar", keeping the rest of the question (C1, R03)', () => {
    expect(clarifyQuestion('Latest sugar test', ctx)).toEqual({
      text: '“Sugar” can mean two different tests. Which one?',
      choices: [
        { label: 'Blood sugar (glucose)', question: 'Latest blood sugar test' },
        { label: 'HbA1c (average sugar over about 3 months)', question: 'Latest HbA1c test' },
      ],
    });
    expect(clarifyQuestion('His diabetes report from June', ctx)?.choices.map((c) => c.question)).toEqual(['His blood sugar report from June', 'His HbA1c report from June']);
    expect(clarifyQuestion('heart test from last year', ctx)?.choices.map((c) => c.question)).toEqual(['ECG test from last year', 'echocardiogram test from last year']);
  });

  it('does not ask for a general question, which names no test of this person’s', () => {
    for (const q of ['what is sugar', 'sugar kya hota hai', 'what causes high sugar']) expect(clarifyQuestion(q, ctx), q).toBeNull();
    expect(clarifyQuestion('what is his sugar', ctx)?.choices).toHaveLength(2);
    expect(clarifyQuestion('uski sugar kya hoti hai', ctx)?.choices).toHaveLength(2);
  });

  it('does not ask when the words name one test, or no test', () => {
    for (const q of ['Latest blood sugar', 'fasting sugar report', 'last three HbA1c reports', 'glucose test', 'Diabetes prescription',
      'reports from Sunrise Heart and Diabetes Clinic', 'heart doctor prescription', 'ECG', 'Latest lipid profile']) {
      expect(clarifyQuestion(q, ctx), q).toBeNull();
    }
  });
});

describe('constraints the records cannot represent (check a)', () => {
  it('reads "heart doctor" as the cardiologist and "prescribe" as a prescription, so nothing is lost (R02, C2)', () => {
    expect(withSearchWords('What did the heart doctor prescribe in June?')).toBe('What did the cardiologist prescription in June?');
    expect(withSearchWords('Heart doctor prescription')).toBe('cardiologist prescription');
    expect(clarifyQuestion('What did the heart doctor prescribe in June?', ctx)).toBeNull();
  });

  it('asks which doctor when two of the same specialty are saved, never choosing by name (R14)', () => {
    const two = { ...ctx, prescribers: [rao, { name: 'Dr. Arun Shah', specialty: 'Cardiology' }, menon] };
    expect(clarifyQuestion('Prescriptions from the cardiologist', two)).toEqual({
      text: '2 doctors in cardiology are saved for Ramesh. Which one?',
      choices: [
        { label: 'Dr. Arun Shah', question: 'Prescriptions from Dr. Arun Shah' },
        { label: 'Dr. Kavita Rao', question: 'Prescriptions from Dr. Kavita Rao' },
      ],
    });
    expect(clarifyQuestion('What did the heart doctor prescribe in June?', two)?.choices[0].question).toBe('What did Dr. Arun Shah prescribe in June?');
  });

  it('says so when a named doctor is not saved, and offers the saved ones', () => {
    expect(clarifyQuestion('Prescriptions from Dr. Mehta in June', ctx)).toEqual({
      text: 'No doctor called Mehta is saved for Ramesh. Did you mean one of these?',
      choices: [
        { label: 'Dr. Kavita Rao', question: 'Prescriptions from Dr. Kavita Rao in June' },
        { label: 'Dr. Suresh Menon', question: 'Prescriptions from Dr. Suresh Menon in June' },
      ],
    });
    expect(clarifyQuestion('Prescriptions from Dr. Rao', ctx)).toBeNull();
    expect(clarifyQuestion('Prescriptions from Dr Menon', ctx)).toBeNull();
    expect(clarifyQuestion('What did the doctor say?', ctx)).toBeNull();
    expect(clarifyQuestion('Prescriptions from Dr. Mehta', { ...ctx, prescribers: [] })?.text).toMatch(/Doctors are added from a prescription or a visit/);
  });

  it('never searches another family member from this profile (A03)', () => {
    expect(clarifyQuestion("Show Lakshmi's TSH", ctx)).toEqual({
      text: 'This looks like a question about Lakshmi Iyer. Answers here come only from Ramesh Iyer’s records. Switch to Lakshmi’s profile to ask about theirs.',
      choices: [],
      otherProfile: { id: 'p-lakshmi', name: 'Lakshmi Iyer' },
    });
    expect(clarifyQuestion("Ramesh's latest report", ctx)).toBeNull();
    expect(clarifyQuestion('Iyer family reports', ctx)).toBeNull();
  });
});
