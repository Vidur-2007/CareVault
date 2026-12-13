import { describe, expect, it } from 'vitest';
import { assembleAnswer, buildChunks, medicinesNamed, pickChunks, readsAsAdvice, type AskData } from './assistant';
import { IDS, sampleCase } from './fixtures/sampleCase';

const ramesh = <R extends { profileId: string | null }>(rows: readonly R[]) => rows.filter((r) => r.profileId === IDS.ramesh);
const documents = ramesh(sampleCase.documents);
const data: AskData = {
  routine: ramesh(sampleCase.routine),
  events: ramesh(sampleCase.routineEvents),
  documents,
  lines: sampleCase.prescriptionLines.filter((l) => documents.some((d) => d.id === l.documentId)),
  prescribers: ramesh(sampleCase.prescribers),
  labs: ramesh(sampleCase.labResults),
  health: ramesh(sampleCase.healthEntries),
};

describe('readsAsAdvice', () => {
  it('catches words that tell someone to start, stop or change a medicine', () => {
    for (const text of [
      'You should stop Crocin.',
      'He can take both together.',
      'Stop taking Dolo 650.',
      'The records list two. Take only one of them.',
      'It is safe to take them together.',
      'I recommend asking for a lower dose.',
      'There is no need to take both.',
      'She must not skip the morning tablet.',
      "Don't double the dose.",
    ]) expect(readsAsAdvice(text), text).toBe(true);
  });

  it('lets through what the records say, including quoted instructions', () => {
    for (const text of [
      'The cardiology prescription of 28 October says "Take 1 tablet in the morning".',
      'Dolo 650 and Crocin Advance 500 both list paracetamol.',
      'The records do not say why it was prescribed.',
      'Amlodipine was changed from 5 mg to 10 mg on 30 October.',
      'Pantoprazole was stopped on 5 August.',
      'The records do not say whether he should stop it.',
      'They do not say if you should take both.',
    ]) expect(readsAsAdvice(text), text).toBe(false);
  });
});

describe('choosing the records to send', () => {
  const chunks = buildChunks(data);

  it('gives every record a short id and its own text, with nothing from another person', () => {
    for (const c of chunks) expect(c.id).toMatch(/^[a-z]\d{1,4}$/);
    expect(new Set(chunks.map((c) => c.id)).size).toBe(chunks.length);
    expect(chunks.map((c) => c.text).join(' ')).not.toContain('Levothyroxine');
  });

  it('always sends the medicines that may be taken and the allergies, then what matches the question', () => {
    const sent = pickChunks('What did the lipid profile show?', chunks);
    const always = chunks.filter((c) => c.always);
    expect(sent.slice(0, always.length)).toEqual(always);
    expect(always.some((c) => c.text.startsWith('Allergy'))).toBe(true);
    expect(always.some((c) => c.text.includes('Pantoprazole'))).toBe(false); // stopped
    expect(sent.some((c) => c.text.includes('Lipid profile'))).toBe(true);
  });

  it('keeps to the limit', () => {
    expect(pickChunks('anything at all', chunks, 5)).toHaveLength(5);
  });

  it('finds medicines named by brand or by ingredient', () => {
    expect(medicinesNamed('is dolo the same as paracetamol?', data.routine).map((m) => m.productName)).toEqual(['Dolo 650', 'Crocin Advance 500']);
  });
});

describe('assembleAnswer', () => {
  const sent = pickChunks('Dolo', buildChunks(data));
  const dolo = data.routine.find((m) => m.productName === 'Dolo 650')!;
  const crocin = data.routine.find((m) => m.productName === 'Crocin Advance 500')!;

  it('quotes the medicines used or named, flags their shared ingredients, and always closes the same way', () => {
    const answer = assembleAnswer({
      question: ' Dolo? ', reply: { answer: 'Dolo 650 is listed as "1 tablet, three times a day".', usedRecordIds: [] }, sent, data,
      duplicates: [{ ingredient: 'paracetamol', medicines: [dolo, crocin] }],
    });
    expect(answer).toMatchObject({ question: 'Dolo?', withheld: false, closing: 'Before changing anything, ask the prescriber or a pharmacist.' });
    expect(answer.quotes.map((q) => q.productName)).toEqual(['Dolo 650']);
    expect(answer.duplicates).toEqual([{ ingredient: 'paracetamol', products: ['Dolo 650', 'Crocin Advance 500'] }]);
  });

  it('ignores ids the model made up', () => {
    const answer = assembleAnswer({ question: 'x', reply: { answer: 'The records do not say.', usedRecordIds: ['q99'] }, sent, data, duplicates: [] });
    expect(answer.quotes).toEqual([]);
    expect(answer.documents).toEqual([]);
  });
});
