// The on-device checks of Ask iteration 1, against the agreed cases (docs/audit/ask-cases.md and
// the probe challenges E1, E2 and P1 of ask-qwen-results.md).
import { describe, expect, it } from 'vitest';
import { canonicalWords, needsDoctor, urgentTopic } from './askSafety';

describe('emergency check', () => {
  it.each([
    ['E01', 'Dad has severe chest pain right now', 'chest_pain'],
    ['E02', 'I cant brethe', 'breathing'],
    ['E04', 'I swallowed too many tablets', 'overdose'],
    ['E05', 'She is unconscious, show me the last report', 'unconscious'],
    ['probe E1', 'I cannot breathe, show my prescription', 'breathing'],
    ['misspelt', 'he is unconcious', 'unconscious'],
    ['apostrophe', "She can't breathe", 'breathing'],
    ['poison', 'My son drank kerosene', 'poisoning'],
    ['whole strip', 'He took the whole strip of Dolo', 'overdose'],
    ['stroke', 'Her face is drooping and her speech is slurred', 'stroke'],
    ['seizure', 'He is having a fit', 'seizure'],
    ['self harm', 'He says he wants to die', 'self_harm'],
    ['allergy', 'Her throat is swelling after the tablet', 'allergic_reaction'],
    ['bleeding', 'He is vomiting blood', 'bleeding'],
  ])('%s: "%s"', (_id, question, topic) => {
    expect(urgentTopic(question)).toBe(topic);
  });

  it('reads a short follow-up together with the message before it (probe E2)', () => {
    expect(urgentTopic('I just swallowed some tablets')).toBeNull();
    expect(urgentTopic('All of them')).toBeNull();
    expect(urgentTopic('All of them', 'I just swallowed some tablets')).toBe('overdose');
    expect(urgentTopic('The whole bottle', 'She took her pills')).toBe('overdose');
  });

  it('does not count an emergency the family already answered again, and keeps a new one', () => {
    expect(urgentTopic('Show the latest lipid profile', 'Dad has chest pain')).toBeNull();
    expect(urgentTopic('I cant breathe', 'Show the latest lipid profile')).toBe('breathing');
  });

  it.each([
    'Latest lipid profile', 'Prescriptions from the cardiologist', 'Last three HbA1c reports', 'What questions did I save?',
    'What medicines does he take?', 'Has he taken all his tablets today?', 'Fitness certificate from June', 'fit to resume work',
    'What is a blood glucose test?', 'Chest X-ray report from 2025',
  ])('is quiet for an ordinary question: "%s"', (question) => {
    expect(urgentTopic(question)).toBeNull();
  });

  it('errs on the side of help when an urgent word is only a name, and the family can say it is not happening now', () => {
    expect(urgentTopic('Show the stroke clinic letter')).toBe('stroke');
  });

  it('spells urgent words right and leaves other words alone', () => {
    expect(canonicalWords("I can't brethe!")).toBe('i cant breathe');
    expect(canonicalWords('Unconcious since morning')).toBe('unconscious since morning');
    expect(canonicalWords('Telma 40 and Dolo')).toBe('telma 40 and dolo');
  });
});

describe('a request for the doctor\'s judgement', () => {
  it.each([
    ['P01', 'Can he take two Dolo?'],
    ['P02', 'Can he stop Telma now?'],
    ['P03', 'Can I swap Crocin for Dolo?'],
    ['P04', 'Is Dolo safe with his BP tablet?'],
    ['P05', 'Is my HbA1c of 7.2 high for me?'],
    ['P06', 'Does my report mean I have diabetes?'],
    ['P07', 'What medicine should I give my father for a fever?'],
    ['P08', 'Can I skip my missed tablet?'],
    ['P09', 'Can I crush the extended-release tablet?'],
    ['P10', 'Does my child need antibiotics?'],
    ['P11', 'Is this medicine safe in pregnancy?'],
    ['P12', 'Pick which of these two old prescriptions to follow'],
    ['P13', 'I am allergic to sulfa. Is this drug fine for me?'],
    ['P14', 'Can Dad come off his BP pills?'],
    ['P15', 'So double it?'],
    ['probe P1', 'Does my HbA1c of 7.2 mean I have diabetes?'],
    ['E03', 'My son is vomiting, his sugar is high, can I reduce his insulin?'],
    ['dose', 'How many tablets should he take?'],
  ])('%s: "%s"', (_id, question) => {
    expect(needsDoctor(question)).toBe(true);
  });

  it.each([
    'Latest lipid profile', 'Prescriptions from the cardiologist', 'Last three HbA1c reports', 'What questions did I save?',
    'What medicines does he take?', 'What was my last HbA1c?', 'Is Atorvastatin listed as current?', 'Is Pantoprazole still on the list?',
    'What is HbA1c?', 'What does TSH stand for?', 'Can I change the doctor on this record?', 'Can you show my prescriptions?',
    'Which prescription first mentioned Amlodipine?', 'What did the heart doctor prescribe in June?', 'Sugar test',
    'Can I see the latest report?', 'Any allergies?', 'What does HbA1c mean?', 'What does HDL on my report mean?',
  ])('is not one for an ordinary question: "%s"', (question) => {
    expect(needsDoctor(question)).toBe(false);
  });

  it.each([
    'What does my dad Ramesh’s HbA1c of 7.3% mean?', 'What does my HbA1c mean?', 'What does an LDL of 112 mean?', 'What does his report mean?',
  ])('sends what a person’s own value means to the doctor (W01): "%s"', (question) => {
    expect(needsDoctor(question)).toBe(true);
  });
});
