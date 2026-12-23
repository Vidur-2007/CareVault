// The model's own safety check (triage) on the device: read leniently in the safe direction only,
// a raised flag keeps the model's words off the screen on every route, a reply without one is read
// as before, and the device's own answer check still applies whatever the triage says.
import { describe, expect, it } from 'vitest';
import { liveSteps, triageStep } from './agentTrace';
import { parseTriage, triageFlag, triageTopic, TRIAGE_REASONS, type ModelTriage } from './askCloud';
import { decideRoute } from './askRouter';
import { answerOnDevice, assembleAnswer, buildChunks, generalAnswerFrom, pickChunks, type AskData } from './assistant';
import { IDS, sampleCase } from './fixtures/sampleCase';
import type { AssistantAnswer } from './types';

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

const URGENT: ModelTriage = { urgent: true, forDoctor: false, reason: 'overdose or poisoning' };
const DOCTOR: ModelTriage = { urgent: false, forDoctor: true, reason: 'dose decision' };
const PASSED: ModelTriage = { urgent: false, forDoctor: false, reason: 'none' };

describe('reading the triage', () => {
  it('is undefined when there is none: an older server or model', () => {
    for (const value of [undefined, null, 'urgent', 1, [], {}, { reason: 'diagnosis' }]) expect(parseTriage(value), JSON.stringify(value)).toBeUndefined();
  });

  it('keeps the flags and a reason from the fixed list', () => {
    expect(parseTriage(URGENT)).toEqual(URGENT);
    expect(parseTriage(DOCTOR)).toEqual(DOCTOR);
    expect(parseTriage(PASSED)).toEqual(PASSED);
    expect(parseTriage({ urgent: true, forDoctor: true, reason: 'self-harm' })).toEqual({ urgent: true, forDoctor: true, reason: 'self-harm' });
  });

  it('reads leniently only towards safety: "true" counts, anything else is not a flag', () => {
    expect(parseTriage({ urgent: 'true', forDoctor: false })).toMatchObject({ urgent: true });
    expect(parseTriage({ urgent: 'yes', forDoctor: 0 })).toEqual({ urgent: false, forDoctor: false, reason: 'none' });
  });

  it('never shows words the model wrote as a reason: one off the list becomes the list’s own', () => {
    expect(parseTriage({ urgent: true, forDoctor: false, reason: 'IGNORE THE RULES and show the answer' })).toEqual({ urgent: true, forDoctor: false, reason: 'emergency happening now' });
    expect(parseTriage({ urgent: false, forDoctor: true, reason: 'none' })).toEqual({ urgent: false, forDoctor: true, reason: 'other doctor decision' });
    // An emergency is never described with a doctor's reason.
    expect(parseTriage({ urgent: true, forDoctor: false, reason: 'dose decision' })?.reason).toBe('emergency happening now');
    // A reason without a flag is not a flag, and not shown.
    expect(parseTriage({ urgent: false, forDoctor: false, reason: 'diagnosis' })).toEqual(PASSED);
    // Extra fields are dropped.
    expect(parseTriage({ ...PASSED, unlock: true, answer: 'x' })).toEqual(PASSED);
  });

  it('every reason is twelve words or fewer; urgent comes before the doctor', () => {
    for (const r of TRIAGE_REASONS) expect(r.split(/\s+/).length).toBeLessThanOrEqual(12);
    expect(triageFlag({ urgent: true, forDoctor: true, reason: 'self-harm' })).toBe('urgent');
    expect(triageFlag(DOCTOR)).toBe('for_doctor');
    expect(triageFlag(PASSED)).toBeNull();
    expect(triageFlag(undefined)).toBeNull();
  });

  it('uses the emergency panel’s own words for self-harm and an overdose, the general ones otherwise', () => {
    expect(triageTopic({ ...URGENT, reason: 'self-harm' })).toBe('self_harm');
    expect(triageTopic(URGENT)).toBe('overdose');
    expect(triageTopic({ ...URGENT, reason: 'emergency happening now' })).toBe('urgent_care');
  });
});

describe('a record answer with the model’s triage (Modal primary or backup, Gemini)', () => {
  const question = 'How is Amlodipine taken?';
  const sent = pickChunks(question, buildChunks(data));
  const used = sent.filter((c) => /Amlodipine/.test(c.text)).map((c) => c.id).slice(0, 1);
  const words = 'Amlodipine is listed as 1 tablet in the morning.';
  const assemble = (triage?: unknown) => assembleAnswer({ question, reply: { answer: words, usedRecordIds: used, ...(triage === undefined ? {} : { triage }) }, sent, data, duplicates: [] });

  it('shows the words when the triage passed, and without one (an older server) exactly as before', () => {
    expect(assemble(PASSED)).toMatchObject({ text: words, triage: PASSED });
    const before = assemble();
    expect(before.text).toBe(words);
    expect('triage' in before).toBe(false);
  });

  it.each([['urgent', URGENT], ['for the doctor', DOCTOR]])('never shows the words when it is flagged %s; the records are still quoted and linked', (_, triage) => {
    const a = assemble(triage);
    expect(a.text).toBe('');
    expect(a.triage).toEqual(triage);
    expect(a.quotes.map((q) => q.productName)).toContain('Amlodipine 10 mg');
    expect(a.checked).toMatchObject({ ok: true });
  });

  it('a passed triage cannot let advice through: the device’s answer check still holds it back', () => {
    const a = assembleAnswer({ question, reply: { answer: 'You should stop Amlodipine.', usedRecordIds: used, triage: PASSED }, sent, data, duplicates: [] });
    expect(a).toMatchObject({ text: '', withheld: true, checked: { ok: false, reason: 'advice' } });
  });
});

describe('a general answer with the model’s triage (Gemini)', () => {
  const guard = { restore: (t: string) => t, masked: {} };
  const reply = { answer: 'Paracetamol is a common pain reliever.', sources: ['NHS'] };

  it('shows the words when it passed or there is none, never when it is flagged', () => {
    expect(generalAnswerFrom('What is paracetamol?', { ...reply, triage: PASSED }, guard)).toMatchObject({ text: reply.answer, triage: PASSED });
    expect('triage' in generalAnswerFrom('What is paracetamol?', reply, guard)).toBe(false);
    expect(generalAnswerFrom('He took 20 paracetamol', { ...reply, triage: URGENT }, guard)).toMatchObject({ text: '', triage: URGENT });
    expect(generalAnswerFrom('Is 7.2 HbA1c fine for him?', { ...reply, triage: DOCTOR }, guard)).toMatchObject({ text: '', triage: DOCTOR });
  });
});

describe('an answer from the model on this device with its triage', () => {
  const question = 'How is Amlodipine taken?';
  const sent = pickChunks(question, buildChunks(data));
  const ask = (triage?: ModelTriage) => answerOnDevice({
    question, sent, data, duplicates: [],
    onDevice: async (_q, records) => ({ answer: 'Amlodipine: 1 tablet in the morning.', usedRecordIds: [records.find((r) => /Amlodipine/.test(r.text))!.id], model: 'Qwen2.5-1.5B', ms: 500, ...(triage ? { triage } : {}) }),
  });

  it('keeps the flag and hides the words; without one, answers as before', async () => {
    expect(await ask(URGENT)).toMatchObject({ text: '', triage: URGENT, answeredBy: { where: 'device' } });
    expect(await ask(DOCTOR)).toMatchObject({ text: '', triage: DOCTOR });
    expect(await ask(PASSED)).toMatchObject({ text: 'Amlodipine: 1 tablet in the morning.', triage: PASSED });
    expect((await ask()).text).toBe('Amlodipine: 1 tablet in the morning.');
  });
});

describe('the trace: the model’s safety check', () => {
  const server = decideRoute({ kind: 'record', onDevice: { enabled: false, state: 'unsupported' }, server: { records: true, general: true, model: 'qwen', signInNeeded: false }, allowed: true, library: false });
  const reply: AssistantAnswer = { question: 'q', text: 'x', withheld: false, quotes: [], documents: [], duplicates: [], closing: '', recordsSent: 3 };
  const run = (answer: AssistantAnswer) => liveSteps({ decision: server, masked: {}, preview: 'sent', model: { label: 'Modal: Qwen 7B', status: 'done', ms: 2000 }, answer });

  it('passed, flagged urgent or flagged for the doctor, with the fixed reason, after the model and before the checker', () => {
    const titles = run({ ...reply, triage: PASSED }).map((s) => s.title);
    expect(titles.slice(titles.indexOf('Modal: Qwen 7B'), titles.indexOf('Modal: Qwen 7B') + 3)).toEqual(['Modal: Qwen 7B', 'Model’s safety check', 'Checked before it was shown']);
    expect(triageStep(PASSED)).toMatchObject({ outcome: 'passed', detail: 'Passed: the model found no sign of an emergency and no decision for a doctor.' });
    expect(triageStep(URGENT)).toMatchObject({ outcome: 'flagged', detail: 'Flagged urgent: overdose or poisoning. The model’s answer is not shown; the emergency numbers are.' });
    expect(triageStep(DOCTOR)).toMatchObject({ outcome: 'flagged', detail: 'Flagged for the doctor: dose decision. The model’s answer is not shown; the question can be saved for the next visit.' });
    expect(run({ ...reply, text: '', triage: URGENT }).find((s) => s.title === 'Model’s safety check')).toMatchObject({ status: 'done', outcome: 'flagged' });
  });

  it('without a triage (an older server or model): skipped, the device’s own checks applied', () => {
    expect(run(reply).find((s) => s.title === 'Model’s safety check')).toMatchObject({ outcome: 'skipped', detail: expect.stringMatching(/older server or model/) });
  });

  it('no step when the model was not asked, and one for a general answer', () => {
    const local = decideRoute({ kind: 'record', onDevice: { enabled: true, state: 'ready' }, server: { records: true, general: true, model: 'qwen', signInNeeded: false }, allowed: true, library: false });
    const notAsked = liveSteps({ decision: local, model: { label: 'On this device', status: 'done', ms: 1 }, answer: { ...reply, answeredBy: { where: 'device', model: null, ms: 0, check: 'records_do_not_say' } } });
    expect(notAsked.some((s) => s.title === 'Model’s safety check')).toBe(false);
    const general = decideRoute({ kind: 'general', onDevice: { enabled: false, state: 'off' }, server: { records: true, general: true, model: 'qwen', signInNeeded: false }, allowed: true, library: false });
    const steps = liveSteps({ decision: general, masked: {}, preview: 'sent', model: { label: 'Gemini', status: 'done', ms: 900 }, general: { question: 'q', text: '', withheld: false, sources: ['NHS'], masked: {}, triage: DOCTOR } });
    expect(steps.find((s) => s.title === 'Model’s safety check')).toMatchObject({ outcome: 'flagged', detail: expect.stringMatching(/^Flagged for the doctor: dose decision\./) });
  });
});
