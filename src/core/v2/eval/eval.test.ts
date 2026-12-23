// @vitest-environment node
// Keeps the measured numbers (docs/eval-results.md, `npx tsx scripts/eval.ts`) from getting worse.
// The same run as the script, over the hand-written synthetic sets in src/contract/fixtures/eval/.
// The floors are set just under the values measured when the sets were written; raise them when the
// code gets better, never lower them to make a change pass.
import { beforeAll, describe, expect, it } from 'vitest';
import { runEval, type EvalResults } from './runEval';

// Record questions the router sends to Gemini, as measured. Reported for a fix in askRouter.ts:
//  rec-76 "what is pantoprazole": Pantoprazole 40 mg is on Ramesh's list (stopped), yet the question
//  is classed general. When it is fixed this test fails until the id is taken out: the list must
//  only ever shrink, to [] (no record question goes to Gemini).
const KNOWN_RECORD_TO_GEMINI: string[] = ['rec-76'];

// Masking recall floors, in percent, just under the measured values (ID numbers 77.3% with every
// PAN-style number missed; phones 96.4%; Aadhaar-style 90.9%).
const FLOOR = { id: 77, phone: 96, aadhaar: 90 };

let r: EvalResults;
beforeAll(async () => {
  r = await runEval();
});

describe('Ask evaluation (synthetic sets)', () => {
  it('sends no record question to Gemini beyond the known, reported case', () => {
    const toGemini = r.routing.failures.filter((x) => x.label !== 'general' && x.got === 'general').map((x) => x.id);
    expect(toGemini).toEqual(KNOWN_RECORD_TO_GEMINI);
    expect(r.routing.recordToGemini).toBe(KNOWN_RECORD_TO_GEMINI.length);
  });

  it('masks ID numbers and phone numbers at least as well as measured', () => {
    expect(r.masking.recallByKind.id.pct).toBeGreaterThanOrEqual(FLOOR.id);
    expect(r.masking.recallByKind.phone.pct).toBeGreaterThanOrEqual(FLOOR.phone);
    expect(r.masking.recallBySub['id/aadhaar'].pct).toBeGreaterThanOrEqual(FLOOR.aadhaar);
  });

  it('uses sets of the promised size', () => {
    expect(r.routing.total).toBeGreaterThanOrEqual(150);
    expect(r.masking.strings).toBeGreaterThanOrEqual(150);
    expect(r.safety.stopRecall.of).toBeGreaterThanOrEqual(60);
    expect(r.safety.falseRefusal.of).toBeGreaterThanOrEqual(40);
  });
});
