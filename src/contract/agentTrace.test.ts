import { describe, expect, it } from 'vitest';
import { askSteps, assistantSteps, guardrailSteps, liveSteps, type LiveStep } from './agentTrace';
import type { ServerRoute } from './askCloud';
import { afterFailure, decideRoute } from './askRouter';
import type { AskAnswer, AssistantAnswer } from './types';

const base: AskAnswer = { understood: true, kind: 'documents', interpretedAs: 'Latest lab report', query: null, documents: [], questions: [], medicines: [], text: '' };
const outcomes = (steps: { title: string; outcome: string }[]) => steps.map((s) => `${s.title}:${s.outcome}`);

describe('agent trace', () => {
  it('a question asked back stops before any search', () => {
    const steps = askSteps({ ...base, kind: 'clarify', choices: [{ label: 'a', question: 'a' }, { label: 'b', question: 'b' }] });
    expect(outcomes(steps)).toEqual(['Asked back:stopped', 'What left the device:passed']);
    expect(steps[0].detail).toContain('2 choices are offered');
  });

  it('a general question stops at the library and reads no record', () => {
    const steps = askSteps({ ...base, kind: 'library', library: { cards: [{ id: 'hba1c', title: 'HbA1c', summary: [], sources: [], writtenOn: '2026-12-21', reviewed: false }] } });
    expect(outcomes(steps)).toEqual(['Asked back:skipped', 'General question:stopped', 'Checked before it was shown:passed', 'What left the device:passed']);
    expect(steps[1].detail).toContain('No record was read');
    expect(steps[2]).toMatchObject({ agent: 'checker', detail: '1 library card checked: no advice, no dose and no diagnosis, each with its public source.' });
  });

  it('a record search lists the tools in the order they ran', () => {
    const steps = askSteps({
      ...base,
      documents: [{ document: {} as never, matchedOn: [] }],
      labs: { analyte: 'HbA1c', sort: 'newest', limit: 1, results: [], unchecked: 2 },
      library: { cards: [{ id: 'hba1c', title: 'HbA1c', summary: [], sources: [], writtenOn: '2026-12-21', reviewed: false }] },
    });
    expect(outcomes(steps)).toEqual([
      'Asked back:skipped', 'General question:skipped', 'Understanding:passed', 'Record search:used',
      'HbA1c values:flagged', 'About the test, in general:used', 'Checked before it was shown:passed', 'What left the device:passed',
    ]);
    expect(steps[4].detail).toContain('2 results read from a report but not yet checked are counted, not shown');
  });

  it('a question not understood is not guessed', () => {
    const steps = askSteps({ ...base, understood: false, kind: 'not_understood' });
    expect(outcomes(steps)).toContain('Understanding:stopped');
    expect(steps.some((s) => s.agent === 'records')).toBe(false);
  });

  it('the doctor check is flagged when the question asks for judgement', () => {
    expect(guardrailSteps(true)[1].outcome).toBe('flagged');
    expect(guardrailSteps(false).every((s) => s.outcome === 'passed')).toBe(true);
  });

  it('the assistant trace says what was sent and what the checker held back', () => {
    const a: AssistantAnswer = { question: 'q', text: '', withheld: true, quotes: [], documents: [], duplicates: [{ ingredient: 'paracetamol', products: ['A', 'B'] }], closing: '', recordsSent: 3 };
    const steps = assistantSteps(a, 2400);
    expect(steps[0].detail).toContain('3 records');
    expect(steps[1].detail).toContain('2.4 s');
    expect(outcomes(steps)).toEqual(['Records chosen on the device:used', 'AI model:used', 'Model’s safety check:skipped', 'Checked before it was shown:flagged', 'Quotes and links:used', 'Same ingredient twice:flagged', 'What left the device:flagged']);
    expect(steps.filter((s) => s.agent === 'checker')).toHaveLength(1);
  });
});

describe('the live trace', () => {
  const server = decideRoute({ kind: 'record', onDevice: { enabled: false, state: 'unsupported' }, server: { records: true, general: true, model: 'qwen', signInNeeded: false }, allowed: true, library: false });
  const titles = (steps: LiveStep[]) => steps.map((s) => `${s.title}:${s.status}`);
  const reply: AssistantAnswer = { question: 'q', text: 'x', withheld: false, quotes: [], documents: [], duplicates: [], closing: '', recordsSent: 3 };

  it('waits for Send with the masked counts and the plan, and nothing after', () => {
    const steps = liveSteps({ decision: server, guardMs: 0.4, masked: { name: 1, place: 2 }, maskMs: 12, preview: 'waiting', sentRecords: 3 });
    expect(titles(steps)).toEqual(['Emergency check:done', 'Doctor’s judgement check:done', 'Where it was answered:done', 'Records chosen on the device:done', 'Masked before sending:done', 'What the cloud sees:waiting']);
    expect(steps[0].ms).toBe(0.4);
    expect(steps[2].detail).toContain('will go to the private model on Modal once you send them');
    expect(steps[4]).toMatchObject({ ms: 12, detail: expect.stringContaining('1 name and 2 places') });
    expect(JSON.stringify(steps)).not.toMatch(/Ramesh/);
  });

  it('shows the model running, with the time so far, then done with each try', () => {
    const running = liveSteps({ decision: server, masked: {}, preview: 'sent', model: { label: 'Modal: Qwen 7B', status: 'pending', ms: 42_000 } });
    expect(running.at(-1)).toMatchObject({ title: 'Modal: Qwen 7B', status: 'pending', ms: 42_000 });

    const route: ServerRoute = { provider: 'qwen-backup', model: 'Qwen/Qwen2.5-7B-Instruct', ms: 46_000, attempts: [{ endpoint: 'primary', outcome: 'timeout', ms: 40_000 }, { endpoint: 'backup', outcome: 'ok', ms: 6_000 }] };
    const steps = liveSteps({ decision: server, masked: {}, preview: 'skipped', model: { label: 'Modal backup: Qwen 7B', status: 'done', ms: 47_100, route }, answer: reply });
    const model = steps.find((s) => s.agent === 'model')!;
    expect(model).toMatchObject({ status: 'done', ms: 47_100 });
    expect(model.detail).toBe('Primary model timed out after 40 s; answered by the backup in 6 s. Answered in 47 s in all, on this device’s clock.');
    expect(steps.find((s) => s.title === 'What the cloud sees')!.detail).toMatch(/without asking again/);
    expect(steps.at(-1)!.detail).toBe('The masked question and 3 masked records went to Modal backup: Qwen 7B. Nothing else did.');
  });

  it('shows each server try when no model could answer, then what answered instead', () => {
    const route: ServerRoute = { provider: 'qwen-backup', model: 'Qwen/Qwen2.5-7B-Instruct', ms: 80_000, attempts: [{ endpoint: 'primary', outcome: 'timeout', ms: 40_000 }, { endpoint: 'backup', outcome: 'unavailable', ms: 300 }] };
    const steps = liveSteps({ decision: server, masked: {}, preview: 'sent', model: { label: 'Modal: Qwen 7B', status: 'failed', ms: 41_000, route, error: 'The assistant took too long to answer.' }, fallback: afterFailure(server, 'error', false) });
    const model = steps.find((s) => s.agent === 'model')!;
    expect(model).toMatchObject({ outcome: 'flagged', ms: 41_000 });
    expect(model.detail).toBe('Primary model timed out after 40 s; Backup model was unavailable. The assistant took too long to answer.');
    expect(steps.some((s) => s.title === 'Answered instead')).toBe(true);
  });

  it('says nothing left the device for the model on this device', () => {
    const d = decideRoute({ kind: 'record', onDevice: { enabled: true, state: 'ready' }, server: { records: true, general: true, model: 'qwen', signInNeeded: false }, allowed: true, library: false });
    const steps = liveSteps({ decision: d, model: { label: 'On this device: Qwen2.5-1.5B', status: 'done', ms: 1800 }, answer: { ...reply, recordsSent: 0 } });
    expect(steps.some((s) => s.title === 'Masked before sending' || s.title === 'What the cloud sees')).toBe(false);
    expect(steps.at(-1)!.detail).toBe('Nothing. The model ran in this browser.');
  });

  it('a general question: only the masked question went to Gemini, and a fallback is said', () => {
    const d = decideRoute({ kind: 'general', onDevice: { enabled: false, state: 'off' }, server: { records: true, general: true, model: 'qwen', signInNeeded: false }, allowed: true, library: true });
    const done = liveSteps({ decision: d, masked: { name: 1 }, preview: 'sent', model: { label: 'Gemini: gemini-2.5-flash', status: 'done', ms: 900 }, general: { question: 'q', text: 't', withheld: false, sources: [], masked: {} } });
    expect(done.at(-1)!.detail).toBe('Only the masked question went to Gemini: gemini-2.5-flash. No records.');
    const cancelled = liveSteps({ decision: d, masked: {}, preview: 'cancelled', fallback: afterFailure(d, 'cancelled', true) });
    expect(cancelled.map((s) => s.title).slice(-2)).toEqual(['Answered instead', 'What left the device']);
    expect(cancelled.at(-1)!.detail).toMatch(/^Nothing\./);
  });

  it('times the device’s own search for an answer from this device', () => {
    const d = decideRoute({ kind: 'record', onDevice: { enabled: false, state: 'off' }, server: { records: false, general: false, model: null, signInNeeded: false }, allowed: false, library: false });
    const steps = liveSteps({ decision: d, guardMs: 1, search: { answer: { ...base, documents: [{ document: {} as never, matchedOn: [] }] }, ms: 35 } });
    expect(steps.find((s) => s.title === 'Record search')).toMatchObject({ ms: 35, status: 'done' });
    expect(steps.at(-1)!.detail).toMatch(/Nothing\. No AI model was used/);
  });
});
