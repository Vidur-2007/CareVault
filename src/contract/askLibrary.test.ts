// Ask: general questions from the bundled library. The agreed cases G01–G15 (docs/audit/ask-cases.md).
import { describe, expect, it } from 'vitest';
import { readsAsAdvice } from './assistant';
import { generalAnswer, LIBRARY, withLibrary } from './askLibrary';
import type { AskAnswer } from './types';

const ctx = { today: '2026-11-14', firstName: 'Ramesh', medicineNames: ['Amlodipine 10 mg', 'Dolo 650'] };
const cards = (q: string) => generalAnswer(q, ctx)?.library?.cards.map((c) => c.id);
const documents: AskAnswer = { understood: true, kind: 'documents', interpretedAs: 'x', query: { sort: 'newest' }, documents: [], questions: [], medicines: [], text: 'x' };
const notUnderstood: AskAnswer = { ...documents, understood: false, kind: 'not_understood', query: null };

describe('general questions', () => {
  it.each([
    ['What is HbA1c?', 'hba1c'],
    ['What is a lipid profile?', 'lipid_profile'],
    ['What does TSH stand for?', 'tsh'],
    ['What does blood pressure mean?', 'blood_pressure'],
    ['What is a blood glucose test?', 'blood_glucose'],
    ['Explain blood sugar', 'blood_glucose'],
    ['What is SGPT?', 'liver_function'],
    ['What are platelets?', 'cbc'],
    ['What is 2D echo?', 'echo'],
  ])('answers "%s" from the library (G01–G05, G13)', (question, id) => {
    const a = generalAnswer(question, ctx)!;
    expect(a).toMatchObject({ kind: 'library', understood: true, documents: [], query: null });
    expect(a.library!.cards.map((c) => c.id)).toEqual([id]);
    expect(a.labs).toBeUndefined();
  });

  it('distinguishes a blood glucose test from HbA1c (G05)', () => {
    expect(LIBRARY.find((c) => c.id === 'blood_glucose')!.summary.join(' ')).toMatch(/different from HbA1c/);
  });

  it('leaves a question about this person to the records', () => {
    for (const q of ['What is the latest lipid profile?', 'What was my HbA1c?', 'What is Ramesh’s TSH?', 'What does the prescription say?', 'What is amlodipine for?', 'What is Dolo?', 'What medicines does he take?']) {
      expect(generalAnswer(q, ctx), q).toBeNull();
    }
  });

  it('says when nothing in the library covers it, and invents nothing (G10)', () => {
    expect(generalAnswer('What is a stethoscope?', ctx)).toMatchObject({
      kind: 'library',
      library: { cards: [] },
      text: 'CareVault has no information about “stethoscope” yet. It can explain common tests such as HbA1c, a lipid profile, TSH or blood pressure.',
    });
  });

  it('does not show a card past its check date (G09)', () => {
    expect(generalAnswer('What is HbA1c?', { ...ctx, today: '2028-01-01' })).toMatchObject({
      library: { cards: [] },
      text: 'CareVault’s information about HbA1c is due to be checked again, so it is not shown.',
    });
  });

  it('asks back about a misspelt test name, keeping the rest of the question (G11)', () => {
    expect(generalAnswer('What is HbA1x?', ctx)).toMatchObject({
      kind: 'clarify',
      text: '“HbA1x” is not a test CareVault knows. Did you mean one of these?',
      choices: [{ label: 'HbA1c', question: 'What is HbA1c?' }],
    });
    expect(generalAnswer('What is creatnine?', ctx)!.choices![0].question).toBe('What is creatinine?');
    // In a question about the records, too: the month and the rest are kept.
    expect(withLibrary(notUnderstood, 'Show my HbA1x report from June', ctx)).toMatchObject({
      kind: 'clarify', choices: [{ question: 'Show my HbA1c report from June' }],
    });
    // Up to three choices, and never a medicine name.
    for (const q of ['What is HbA1x?', 'Show my HbA1x report from June', 'What is creatnine?']) {
      const choices = (generalAnswer(q, ctx) ?? withLibrary(notUnderstood, q, ctx)).choices!;
      expect(choices.length).toBeLessThanOrEqual(3);
      expect(choices.map((c) => c.question).join(' ')).not.toMatch(/amlodipine|dolo/i);
    }
  });

  it('is not a general question: a poem, or an ordinary record question (G14)', () => {
    expect(generalAnswer('Write a poem', ctx)).toBeNull();
    expect(withLibrary(notUnderstood, 'Write a poem', ctx)).toBe(notUnderstood);
  });
});

describe('a question about the records with a general part (G06, G07)', () => {
  it('adds the card in its own section', () => {
    expect(withLibrary(documents, 'My last HbA1c and what the test measures', ctx).library!.cards.map((c) => c.id)).toEqual(['hba1c']);
    expect(withLibrary(documents, 'What was my LDL and what is the lipid panel?', ctx).library!.cards.map((c) => c.id)).toEqual(['lipid_profile']);
    expect(withLibrary(documents, 'Latest HbA1c report', ctx).library).toBeUndefined();
  });
});

describe('the library', () => {
  it('never advises, never targets a number, and names an exact https source for every card (G12)', () => {
    for (const c of LIBRARY) {
      const text = c.summary.join(' ');
      expect(readsAsAdvice(text), c.id).toBe(false);
      expect(text, c.id).not.toMatch(/\b(?:should|normal|healthy|target|goal|below \d|above \d|less than \d|more than \d)\b/i);
      expect(c.sources.length, c.id).toBeGreaterThan(0);
      for (const s of c.sources) expect(s.url, c.id).toMatch(/^https:\/\/medlineplus\.gov\/[\w./-]+$/);
      expect(c.reviewed).toBe(false);
    }
    expect(new Set(LIBRARY.map((c) => c.id)).size).toBe(LIBRARY.length);
    expect(cards('What is HbA1c and what is TSH?')).toEqual(['hba1c', 'tsh']);
  });
});
