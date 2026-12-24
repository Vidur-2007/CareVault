import { describe, expect, it } from 'vitest';
import { parseServerRoute, type ServerRoute } from './askCloud';
import { afterFailure, attemptsText, classifyQuestion, decideRoute, formatDuration, libraryAnswers, looksGeneral, modelLabel, type RouteInput } from './askRouter';
import type { AskAnswer } from './types';

const base: AskAnswer = { understood: true, kind: 'documents', interpretedAs: '', query: null, documents: [], questions: [], medicines: [], text: '' };
const card = { id: 'hba1c', title: 'HbA1c', summary: [], sources: [], writtenOn: '2026-12-21', reviewed: false };
const input = (over: Partial<RouteInput> = {}, server: Partial<RouteInput['server']> = {}): RouteInput => ({
  kind: 'record',
  onDevice: { enabled: false, state: 'off' },
  server: { records: true, general: true, model: 'qwen', signInNeeded: false, ...server },
  allowed: true,
  library: false,
  ...over,
});

describe('which kind of question', () => {
  it('a question the library answers is general', () => {
    expect(classifyQuestion('What is HbA1c?', { ...base, kind: 'library' })).toBe('general');
  });

  it('a question about this person’s records is a record question', () => {
    for (const q of ['Latest lipid profile', 'What medicines does he take?', 'What does the prescription say about amlodipine?', 'How is Amlodipine taken?', 'What was my last HbA1c?', 'tell me a joke']) {
      expect(classifyQuestion(q, base), q).toBe('record');
    }
  });

  it('a general wording with nothing about this person is general, unless the records hold the answer', () => {
    expect(classifyQuestion('What causes high blood pressure?', { ...base, understood: false, kind: 'not_understood' })).toBe('general');
    expect(classifyQuestion('What are the side effects of statins?', base)).toBe('general');
    expect(classifyQuestion('Side effects of metformin', null)).toBe('general');
    // The search here found metformin on the list: it stays with the records.
    expect(classifyQuestion('What is metformin used for?', { ...base, kind: 'routine', medicines: [{} as never] })).toBe('record');
  });

  it('a pronoun, a relation or the person’s name keeps it with the records', () => {
    expect(looksGeneral('What causes his high blood pressure?')).toBe(false);
    expect(looksGeneral('What is dad’s sugar?')).toBe(false);
    expect(looksGeneral('What is Ramesh allergic to?', { firstName: 'Ramesh' })).toBe(false);
    expect(looksGeneral('What is')).toBe(false);
  });

  it('a question naming something on this person’s records stays with them, however it is worded', () => {
    // onRecords: the search here found a medicine on the list (taken or stopped), a doctor or a place.
    for (const q of ['What is pantoprazole?', 'tell me about rosuvastatin', 'how does telma work', 'what is sunrise clinic']) {
      expect(classifyQuestion(q, { ...base, kind: 'library', onRecords: ['x'] }), q).toBe('record');
      expect(classifyQuestion(q, { ...base, understood: false, kind: 'not_understood', onRecords: ['x'] }), q).toBe('record');
    }
  });

  it('a library answer to a question about someone is still a record question', () => {
    expect(classifyQuestion('what is papa’s sugar', { ...base, kind: 'library' })).toBe('record');
    expect(classifyQuestion('uski bp kya hoti hai', { ...base, kind: 'library' })).toBe('record');
  });

  it('knows general forms with the topic inside, texting spellings and Hinglish', () => {
    const none: AskAnswer = { ...base, understood: false, kind: 'not_understood' };
    for (const q of ['how is malaria spread', 'how are kidney stones treated', 'is diabetes hereditary', 'are colds contagious', 'can thyroid problems be cured',
      'tell me about gout', 'wht is ldl', 'thyroid kya hota hai', 'hba1c ka matlab kya hai', 'signs of a stroke']) {
      expect(looksGeneral(q), q).toBe(true);
      expect(classifyQuestion(q, none), q).toBe('general');
    }
    for (const q of ['how is his diabetes treated', 'is it hereditary in my family', 'can papa’s sugar be cured', 'tell me about his reports', 'meri bp kya hoti hai']) {
      expect(looksGeneral(q), q).toBe(false);
    }
  });

  it('a general question about how a condition behaves stays general when the records name the test', () => {
    const found: AskAnswer = { ...base, documents: [{} as never] };
    expect(classifyQuestion('can high cholesterol be prevented', found)).toBe('general');
    expect(classifyQuestion('what causes high cholesterol', found)).toBe('general');
    // "What is the HbA1c" the search found in the records may be asking for the value.
    expect(classifyQuestion('what is the ldl', found)).toBe('record');
  });

  it('the library answers only when it has a card', () => {
    expect(libraryAnswers({ ...base, kind: 'library', library: { cards: [card] } })).toBe(true);
    expect(libraryAnswers({ ...base, kind: 'library', library: { cards: [] } })).toBe(false);
    expect(libraryAnswers(base)).toBe(false);
  });
});

describe('where a record question goes', () => {
  it('to the model on this device when it is on and ready: nothing is sent, whatever the server has', () => {
    for (const server of [{}, { records: false, general: false }]) {
      const d = decideRoute(input({ onDevice: { enabled: true, state: 'ready' }, allowed: false }, server));
      expect(d).toMatchObject({ route: 'device-model', sends: 'nothing', offer: null });
      expect(d.reason).toBe('About this person’s records, answered on this device: nothing was sent.');
    }
  });

  it('to the model on this device while it loads, when its files are already here', () => {
    expect(decideRoute(input({ onDevice: { enabled: true, state: 'off', downloaded: true } })).route).toBe('device-model');
    expect(decideRoute(input({ onDevice: { enabled: true, state: 'downloading', downloaded: true } })).route).toBe('device-model');
  });

  it('to Modal, masked, otherwise, saying why the device did not answer', () => {
    const why = (onDevice: RouteInput['onDevice']) => decideRoute(input({ onDevice })).reason;
    expect(why({ enabled: true, state: 'unsupported' })).toBe('About this person’s records; this browser can’t run the on-device model, so masked records went to the private model on Modal.');
    expect(why({ enabled: false, state: 'off' })).toBe('About this person’s records; the on-device model is off, so masked records went to the private model on Modal.');
    expect(why({ enabled: true, state: 'off' })).toBe('About this person’s records; the on-device model isn’t downloaded yet, so masked records went to the private model on Modal.');
    expect(why({ enabled: true, state: 'downloading' })).toMatch(/still downloading, so masked records went/);
    expect(why({ enabled: true, state: 'error' })).toMatch(/could not start, so masked records went/);
    const d = decideRoute(input());
    expect(d).toMatchObject({ route: 'server-records', sends: 'masked-records' });
    expect(d.plan).toBe('About this person’s records; the on-device model is off, so masked records will go to the private model on Modal once you send them.');
    expect(decideRoute(input({}, { model: 'gemini' })).reason).toMatch(/went to Google Gemini\.$/);
  });

  it('to the search on this device when the server has no AI, AI is off, the code is needed, or the family chose the device', () => {
    expect(decideRoute(input({}, { records: false }))).toMatchObject({ route: 'device-search', offer: null, reason: 'About this person’s records, searched on this device: there is no AI model to ask here, so nothing was sent.' });
    expect(decideRoute(input({ allowed: false }))).toMatchObject({ route: 'device-search', offer: 'record', reason: expect.stringContaining('AI is not turned on') });
    expect(decideRoute(input({}, { signInNeeded: true }))).toMatchObject({ route: 'device-search', offer: 'record', reason: expect.stringContaining('access code') });
    expect(decideRoute(input({ deviceOnly: true }))).toMatchObject({ route: 'device-search', reason: expect.stringContaining('you chose this device only') });
  });

  it('to the search on this device for the saved visit questions, with AI on and ready: no model needed', () => {
    for (const onDevice of [{ enabled: false, state: 'off' as const }, { enabled: true, state: 'ready' as const }]) {
      expect(decideRoute(input({ onDevice, savedQuestions: true }))).toMatchObject({
        route: 'device-search', sends: 'nothing', offer: null,
        reason: 'About this person’s records: the questions saved for the visit are on this device, so nothing was sent.',
      });
    }
  });
});

describe('where a general question goes', () => {
  it('to Gemini with only the masked question when the server has it and AI is on', () => {
    const d = decideRoute(input({ kind: 'general' }));
    expect(d).toMatchObject({ route: 'gemini', sends: 'masked-question', offer: null });
    expect(d.reason).toBe('A general health question, so only the masked question went to Gemini, with no records.');
  });

  it('never to the model on this device or to Modal', () => {
    expect(decideRoute(input({ kind: 'general', onDevice: { enabled: true, state: 'ready' } })).route).toBe('gemini');
    expect(decideRoute(input({ kind: 'general' }, { general: false })).route).not.toBe('server-records');
  });

  it('to the library when Gemini is not set up, or AI is off, and the library has an answer', () => {
    expect(decideRoute(input({ kind: 'general', library: true }, { general: false }))).toMatchObject({
      route: 'library', sends: 'nothing', offer: null,
      reason: 'A general health question; Gemini isn’t set up here, so it was answered from the library bundled with the app: nothing was sent.',
    });
    expect(decideRoute(input({ kind: 'general', library: true, allowed: false }))).toMatchObject({ route: 'library', offer: 'general' });
  });

  it('says it is not available here when nothing can answer', () => {
    expect(decideRoute(input({ kind: 'general' }, { general: false, records: false }))).toMatchObject({ route: 'general-unavailable', sends: 'nothing', offer: null });
    expect(decideRoute(input({ kind: 'general', allowed: false }))).toMatchObject({ route: 'general-unavailable', offer: 'general' });
  });

  it('falls back when the server fails or the family does not send', () => {
    const gemini = decideRoute(input({ kind: 'general' }));
    expect(afterFailure(gemini, 'off', true)).toMatchObject({ route: 'library', reason: expect.stringContaining('Gemini isn’t set up on this server') });
    expect(afterFailure(gemini, 'error', false)).toMatchObject({ route: 'general-unavailable' });
    expect(afterFailure(gemini, 'cancelled', true)).toMatchObject({ route: 'library', sends: 'nothing', reason: expect.stringContaining('you chose not to send it') });
    expect(afterFailure(decideRoute(input()), 'error', false)).toMatchObject({ route: 'device-search' });
  });
});

describe('which model answered, and how long it took', () => {
  const route = (over: Partial<ServerRoute>): ServerRoute => ({ provider: 'qwen', model: 'Qwen/Qwen2.5-7B-Instruct', ms: 6000, attempts: [], ...over });

  it('names the model', () => {
    expect(modelLabel({ where: 'device', model: 'Qwen2.5-1.5B-Instruct' })).toBe('On this device: Qwen2.5-1.5B-Instruct');
    expect(modelLabel({ where: 'server', route: route({}) })).toBe('Modal: Qwen 7B');
    expect(modelLabel({ where: 'server', route: route({ provider: 'qwen-backup' }) })).toBe('Modal backup: Qwen 7B');
    expect(modelLabel({ where: 'server', route: route({ provider: 'gemini', model: 'gemini-2.5-flash' }) })).toBe('Gemini: gemini-2.5-flash');
    expect(modelLabel({ where: 'server', model: 'qwen' })).toBe('Modal: Qwen 7B');
    expect(modelLabel({ where: 'server', model: null })).toBe('The server’s AI model');
  });

  it('says what happened on each try', () => {
    expect(attemptsText(route({ attempts: [{ endpoint: 'primary', outcome: 'timeout', ms: 40_000 }, { endpoint: 'backup', outcome: 'ok', ms: 6_000 }] })))
      .toBe('Primary model timed out after 40 s; answered by the backup in 6 s');
    expect(attemptsText(route({ attempts: [{ endpoint: 'primary', outcome: 'ok', ms: 6_200 }] }))).toBe('Answered in 6.2 s');
    expect(attemptsText(route({ attempts: [{ endpoint: 'primary', outcome: 'unavailable', ms: 0 }, { endpoint: 'backup', outcome: 'error', ms: 1500 }] })))
      .toBe('Primary model was unavailable; Backup model failed after 1.5 s');
    expect(attemptsText(undefined)).toBe('');
  });

  it('formats times', () => {
    expect(formatDuration(240)).toBe('0.2 s');
    expect(formatDuration(6000)).toBe('6 s');
    expect(formatDuration(40_400)).toBe('40 s');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
    expect(formatDuration(120_000)).toBe('2 min');
  });

  it('reads the server’s route only when it makes sense', () => {
    expect(parseServerRoute({ provider: 'qwen', model: 'x', ms: 12.4, attempts: [{ endpoint: 'primary', outcome: 'ok', ms: 12 }, { endpoint: 'nope', outcome: 'ok', ms: 1 }] }))
      .toEqual({ provider: 'qwen', model: 'x', ms: 12, attempts: [{ endpoint: 'primary', outcome: 'ok', ms: 12 }] });
    expect(parseServerRoute({ provider: 'openai', ms: 1 })).toBeUndefined();
    expect(parseServerRoute({ provider: 'gemini', ms: -1 })).toBeUndefined();
    expect(parseServerRoute(null)).toBeUndefined();
    expect(parseServerRoute({ provider: 'gemini', ms: 5 })).toEqual({ provider: 'gemini', model: '', ms: 5, attempts: [] });
  });
});
