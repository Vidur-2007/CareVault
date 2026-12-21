import { describe, expect, it } from 'vitest';
import { askSteps, assistantSteps, guardrailSteps } from './agentTrace';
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
    expect(outcomes(steps)).toEqual(['Asked back:skipped', 'General question:stopped', 'What left the device:passed']);
    expect(steps[1].detail).toContain('No record was read');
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
      'HbA1c values:flagged', 'About the test, in general:used', 'What left the device:passed',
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
    expect(outcomes(steps)).toEqual(['Records chosen on the device:used', 'AI model:used', 'Advice check:flagged', 'Quotes and links:used', 'Same ingredient twice:flagged', 'What left the device:flagged']);
  });
});
