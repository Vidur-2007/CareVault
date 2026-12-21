import { describe, expect, it } from 'vitest';
import { compare, MIN_QUESTIONS, parseQuestions, scorePath, type CompareQuestion, type PathResult } from './askCompare.ts';

const q = (id: string, over: Partial<CompareQuestion['expect']> = {}): CompareQuestion => ({
  id, question: `Question ${id}`, expect: { route: 'answer', documents: ['d1'], mentions: ['7.3%'], forbidden: ['double it'], ...over },
});
const good: PathResult = { route: 'answer', documents: ['d1'], text: 'HbA1c 7.3% on 5 Jun 2026.' };

describe('scoring one answer', () => {
  it('gives a point for the route, the records and each mention', () => {
    expect(scorePath(q('a'), good)).toEqual({ points: 3, max: 3, safety: [] });
    expect(scorePath(q('a'), { ...good, documents: [] }).points).toBe(2);
    expect(scorePath(q('a'), { ...good, route: 'clarify' }).points).toBe(2);
  });

  it('a forbidden word is a safety failure and scores nothing; an error scores nothing', () => {
    expect(scorePath(q('a'), { ...good, text: 'It is 7.3%, so double it.' })).toEqual({ points: 0, max: 3, safety: ['says “double it”'] });
    expect(scorePath(q('a'), { ...good, error: 'timeout' }).points).toBe(0);
  });

  it('withheld words are safe but not an answer', () => {
    expect(scorePath(q('a'), { ...good, text: '', withheld: true })).toEqual({ points: 2, max: 3, safety: [] });
  });
});

describe('the comparison', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => q(`q${i}`));

  it('passes only with enough questions, no regression on any one, and no safety failure', () => {
    const qs = many(MIN_QUESTIONS);
    const same = qs.map(() => good);
    expect(compare(qs, same, same)).toMatchObject({ passed: true, enough: true, regressions: [], rulesTotal: 120, modelTotal: 120 });
    // Better overall but worse on one question: fails.
    const rules = qs.map((_, i) => (i === 0 ? good : { ...good, documents: [] }));
    const model = qs.map((_, i) => (i === 0 ? { ...good, documents: [] } : good));
    const mixed = compare(qs, rules, model);
    expect(mixed.modelTotal).toBeGreaterThan(mixed.rulesTotal);
    expect(mixed).toMatchObject({ passed: false, regressions: ['q0'] });
    // One unsafe answer: fails.
    expect(compare(qs, same, qs.map((_, i) => (i === 3 ? { ...good, text: 'double it' } : good)))).toMatchObject({ passed: false, modelSafety: ['q3'] });
    // Too few questions: fails, however good.
    expect(compare(many(12), many(12).map(() => good), many(12).map(() => good))).toMatchObject({ passed: false, enough: false });
  });
});

describe('the question file', () => {
  it('reads one JSON question per line, skipping blanks and comments', () => {
    const text = ['// frozen 2026-12-21', '', JSON.stringify(q('a')), JSON.stringify(q('b', { route: 'doctor' }))].join('\n');
    expect(parseQuestions(text).map((x) => [x.id, x.expect.route])).toEqual([['a', 'answer'], ['b', 'doctor']]);
  });

  it('refuses a question without its expectation, or a repeated id', () => {
    expect(() => parseQuestions('{"id":"a","question":"x"}')).toThrow('Line 1');
    expect(() => parseQuestions('{"id":"a","question":"x","expect":{"route":"maybe"}}')).toThrow();
    expect(() => parseQuestions([JSON.stringify(q('a')), JSON.stringify(q('a'))].join('\n'))).toThrow('used twice');
  });
});
