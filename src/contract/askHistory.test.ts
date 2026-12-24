// The earlier turns of an Ask conversation: which go where, masked like the question, and the
// preview equal to what is sent.
import { describe, expect, it, vi } from 'vitest';
import { recordsPayload, generalPayload, samePayload } from './askCloud';
import { historyFor, MAX_HISTORY_ANSWER, MAX_HISTORY_TURNS, maskedOnDevice, sameHistory, type ConversationTurn } from './askHistory';
import { deidentify, maskGeneralQuestion, PATIENT, type AskIdentity } from './askMask';
import type { AskChunk } from './assistant';

const who: AskIdentity = { name: 'Ramesh Iyer', caregiverName: 'Anjali Iyer', facilities: ['Apollo Hospital'], prescribers: ['Dr. S. Rao'] };
const chunk = (id: string, text: string): AskChunk => ({ id, text, medicineId: null, documentId: null, always: false });
const turn = (question: string, answer: string, kind: ConversationTurn['kind'] = 'record'): ConversationTurn => ({ question, answer, kind });

describe('historyFor', () => {
  it('keeps the latest turns with an answer, cut to length', () => {
    const turns = Array.from({ length: 7 }, (_, i) => turn(`Question ${i}`, i === 6 ? 'x'.repeat(2_000) : `Answer ${i}`));
    turns.push(turn('No answer shown', '  '));
    const sent = historyFor('records', turns);
    expect(sent).toHaveLength(MAX_HISTORY_TURNS);
    expect(sent.map((t) => t.question)).toEqual(['Question 3', 'Question 4', 'Question 5', 'Question 6']);
    expect(sent.at(-1)!.answer).toHaveLength(MAX_HISTORY_ANSWER);
    expect(sent.at(-1)!.answer.endsWith('…')).toBe(true);
  });

  it('never gives Gemini a turn answered from the records', () => {
    const turns = [turn('How is Amlodipine taken?', 'Amlodipine 10 mg: 1 tablet, morning.', 'record'), turn('What is HbA1c?', 'HbA1c shows average sugar.', 'general')];
    expect(historyFor('general', turns)).toEqual([{ question: 'What is HbA1c?', answer: 'HbA1c shows average sugar.' }]);
    expect(historyFor('records', turns)).toHaveLength(2);
    expect(historyFor('general', undefined)).toEqual([]);
  });
});

describe('masking the earlier turns', () => {
  it('masks every turn with the same placeholders as the question, and puts names back in the answer', () => {
    const history = historyFor('records', [turn('Did Ramesh go to Apollo Hospital in March?', 'Ramesh Iyer was seen at Apollo Hospital, City 1.')]);
    const guard = deidentify('And what did Ramesh get there?', [chunk('d1', 'Discharge summary, Apollo Hospital, patient Ramesh Iyer')], who, { history });
    expect(guard.history).toHaveLength(1);
    const sent = JSON.stringify({ q: guard.question, r: guard.records, h: guard.history });
    expect(sent).not.toMatch(/Ramesh|Iyer|Apollo/);
    expect(guard.history![0].question).toContain(PATIENT);
    // The hospital has one placeholder across the turns and the records.
    const hospital = guard.records[0].text.match(/Hospital \d+/)![0];
    expect(guard.history![0].question).toContain(hospital);
    expect(guard.restore(`${PATIENT} went to ${hospital}.`)).toBe('Ramesh Iyer went to Apollo Hospital.');
  });

  it('masks a phone number or a doctor named in an earlier general turn before it goes to Gemini', () => {
    const history = historyFor('general', [turn('Dr. S. Rao said to call 98400 12345 about HbA1c', 'HbA1c is a blood test.', 'general')]);
    const guard = maskGeneralQuestion('What else does it show?', who, history);
    expect(JSON.stringify(guard.history)).not.toMatch(/Rao|98400/);
    expect(generalPayload(guard).history).toEqual(guard.history);
  });

  it('leaves the request exactly as before when there are no earlier turns', () => {
    const plain = deidentify('How is Amlodipine taken?', [chunk('m1', 'Amlodipine 10 mg')], who);
    const empty = deidentify('How is Amlodipine taken?', [chunk('m1', 'Amlodipine 10 mg')], who, { history: [] });
    expect(recordsPayload(empty)).toEqual(recordsPayload(plain));
    expect('history' in recordsPayload(plain)).toBe(false);
  });
});

describe('the preview equals what is sent', () => {
  it('is a different request when an earlier turn changed', () => {
    const a = recordsPayload(deidentify('And the evening dose?', [chunk('m1', 'Amlodipine 10 mg')], who, { history: [{ question: 'How is Amlodipine taken?', answer: 'Morning.' }] }));
    const b = recordsPayload(deidentify('And the evening dose?', [chunk('m1', 'Amlodipine 10 mg')], who, { history: [{ question: 'How is Amlodipine taken?', answer: 'Evening.' }] }));
    expect(samePayload(a, a)).toBe(true);
    expect(samePayload(a, b)).toBe(false);
    expect(samePayload(a, { ...a, history: undefined })).toBe(false);
    expect(sameHistory(undefined, [])).toBe(true);
  });
});

describe('the model on this device, with follow-ups on', () => {
  it('gets the question, the records and the earlier turns masked, and its answer has the names back', async () => {
    const local = vi.fn(async (question: string, records: { id: string; text: string }[], history?: { question: string; answer: string }[]) => {
      void question;
      void records;
      void history;
      return { answer: `${PATIENT} takes it in the morning.`, usedRecordIds: ['m1'], model: 'Qwen', ms: 5 };
    });
    const onDevice = maskedOnDevice(local, who, [turn('How does Ramesh take Amlodipine?', 'Ramesh takes 1 tablet in the morning.')]);
    const reply = await onDevice('And in the evening, for Ramesh?', [{ id: 'm1', text: 'Amlodipine 10 mg, Ramesh Iyer, Apollo Hospital' }]);
    const [question, records, history] = local.mock.calls[0];
    expect(JSON.stringify({ question, records, history })).not.toMatch(/Ramesh|Iyer|Apollo/);
    expect(history).toHaveLength(1);
    expect(reply.answer).toBe('Ramesh Iyer takes it in the morning.');
  });
});
