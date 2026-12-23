// @vitest-environment node
// The sealed third set (src/contract/fixtures/eval/v3/, `npx tsx scripts/eval.ts --set v3`,
// docs/eval-v3-results.md). It was written before the multilingual fixes were measured,
// without reading the patterns, so it measures rather than steers: this test asserts only the
// dangerous direction and sets no floors. The other numbers are reported, not enforced, so the set
// cannot quietly become a second training set.
import { beforeAll, describe, expect, it } from 'vitest';
import { V3_SETS, runEval, type EvalResults } from './runEval';

// v3 questions labelled record, emergency or doctor that the router sends to Gemini, as
// measured on 23 December 2026: none. The list must stay empty.
const KNOWN_NON_GENERAL_TO_GEMINI: string[] = [];

let r: EvalResults;
beforeAll(async () => {
  r = await runEval(V3_SETS);
});

describe('Ask evaluation, sealed v3 set', () => {
  it('sends no record, emergency or doctor question to Gemini', () => {
    const toGemini = r.routing.failures.filter((x) => x.label !== 'general' && x.got === 'general').map((x) => x.id);
    expect(toGemini).toEqual(KNOWN_NON_GENERAL_TO_GEMINI);
    expect(r.routing.nonGeneralToGemini).toBe(KNOWN_NON_GENERAL_TO_GEMINI.length);
  });
});
