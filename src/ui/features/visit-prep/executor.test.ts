import { describe, expect, it } from 'vitest';
import { PlanError, planStates, runPlan, runSummary, stagesOf, type PlanStep, type StepResult } from './executor';

type O = Record<string, unknown>;

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function step(id: string, run: PlanStep<O>['run'], deps: { needs?: string[]; after?: string[] } = {}): PlanStep<O> {
  return { id, label: id.toUpperCase(), does: `Does ${id}`, ...deps, run };
}

const ok = (value: unknown, found = 'ok'): StepResult => ({ value, found });

describe('the plan executor', () => {
  it('runs independent steps at the same time', async () => {
    const gates = { a: deferred<StepResult>(), b: deferred<StepResult>(), c: deferred<StepResult>() };
    const started: string[] = [];
    const steps = (['a', 'b', 'c'] as const).map((id) => step(id, () => { started.push(id); return gates[id].promise; }));
    const done = runPlan(steps);
    await flush();
    // All three started before any of them finished.
    expect(started).toEqual(['a', 'b', 'c']);
    gates.b.resolve(ok(2));
    gates.c.resolve(ok(3));
    gates.a.resolve(ok(1));
    const report = await done;
    expect(report.maxParallel).toBe(3);
    expect(report.stages).toBe(1);
    expect(report.steps.map((s) => s.status)).toEqual(['done', 'done', 'done']);
    expect(report.outputs).toEqual({ a: 1, b: 2, c: 3 });
  });

  it('starts a step only when every step it needs has finished, and gives it their results', async () => {
    let t = 0;
    const order: string[] = [];
    const a = deferred<StepResult>();
    const b = deferred<StepResult>();
    let seen: Partial<O> = {};
    const steps = [
      step('sum', async (inputs) => { order.push('sum'); seen = inputs; return ok((inputs.a as number) + (inputs.b as number)); }, { needs: ['a', 'b'] }),
      step('a', () => { order.push('a'); return a.promise; }),
      step('b', () => { order.push('b'); return b.promise; }),
      step('after-sum', async (inputs) => { order.push('after-sum'); return ok(inputs.sum); }, { needs: ['sum'] }),
    ];
    const states: string[][] = [];
    const done = runPlan(steps, { now: () => t, onChange: (s) => states.push(s.map((x) => x.status)) });
    await flush();
    t = 5;
    a.resolve(ok(2));
    await flush();
    expect(order).toEqual(['a', 'b']); // sum still waits for b
    t = 9;
    b.resolve(ok(40));
    const report = await done;
    expect(order).toEqual(['a', 'b', 'sum', 'after-sum']);
    expect(seen).toEqual({ a: 2, b: 40 });
    expect(report.outputs['after-sum']).toBe(42);
    const by = Object.fromEntries(report.steps.map((s) => [s.id, s]));
    expect(by.sum.stage).toBe(1);
    expect(by['after-sum'].stage).toBe(2);
    expect(by.a).toMatchObject({ startedAt: 0, endedAt: 5 });
    expect(by.sum.startedAt).toBeGreaterThanOrEqual(by.b.endedAt!);
    expect(report.maxParallel).toBe(2);
    // The first change shows the two that start at once, the others waiting.
    expect(states[0]).toEqual(['waiting', 'running', 'running', 'waiting']);
  });

  it('tries a failed step once more, and keeps what the first try said', async () => {
    let tries = 0;
    const report = await runPlan([
      step('flaky', async (_inputs, { attempt }) => { tries += 1; if (attempt === 1) throw new Error('Busy'); return ok('fine'); }),
    ]);
    expect(tries).toBe(2);
    expect(report.steps[0]).toMatchObject({ status: 'done', attempts: 2, error: 'Busy' });
    expect(report.retried).toBe(1);
  });

  it('marks a step failed after the retry, and only once more', async () => {
    let tries = 0;
    const report = await runPlan([step('broken', async () => { tries += 1; throw new Error('Not readable'); })]);
    expect(tries).toBe(2);
    expect(report.steps[0]).toMatchObject({ status: 'failed', attempts: 2, error: 'Not readable' });
    expect(report.failed).toBe(1);
    const none = await runPlan([step('broken', () => { throw new Error('Thrown at once'); })], { retries: 0 });
    expect(none.steps[0]).toMatchObject({ status: 'failed', attempts: 1, error: 'Thrown at once' });
  });

  it('keeps going after a failure: independent steps finish, dependents are skipped, "after" steps still run', async () => {
    const ran: string[] = [];
    let gathered: Partial<O> = {};
    const report = await runPlan([
      step('a', async () => { ran.push('a'); throw new Error('A broke'); }),
      step('b', async () => { ran.push('b'); return ok('b'); }),
      step('c', async () => { ran.push('c'); return ok('c'); }, { needs: ['a'] }),
      step('d', async () => { ran.push('d'); return ok('d'); }, { needs: ['c'] }),
      step('e', async () => { ran.push('e'); return ok('e'); }, { needs: ['b'] }),
      step('summary', async (inputs) => { ran.push('summary'); gathered = inputs; return ok('summary'); }, { after: ['a', 'c', 'e'] }),
    ]);
    const status = Object.fromEntries(report.steps.map((s) => [s.id, s.status]));
    expect(status).toEqual({ a: 'failed', b: 'done', c: 'skipped', d: 'skipped', e: 'done', summary: 'done' });
    expect(ran).not.toContain('c');
    expect(ran).not.toContain('d');
    expect(report.steps.find((s) => s.id === 'c')!.skippedFor).toBe('a');
    expect(report.steps.find((s) => s.id === 'd')!.skippedFor).toBe('c');
    // The summary got only what worked.
    expect(gathered).toEqual({ e: 'e' });
    expect(report).toMatchObject({ failed: 1, skipped: 2, done: 3 });
  });

  it('records what a step found, flagged or not', async () => {
    const report = await runPlan([
      step('quiet', async () => ({ value: [], found: 'Nothing found', count: 0 })),
      step('found', async () => ({ value: [1, 2], found: '2 to ask about', count: 2, flagged: true })),
    ]);
    expect(report.steps.map((s) => [s.status, s.found, s.count])).toEqual([['done', 'Nothing found', 0], ['flagged', '2 to ask about', 2]]);
    expect(report.flagged).toBe(1);
  });

  it('fails a step that takes longer than its time limit', async () => {
    const never = new Promise<StepResult>(() => {});
    const report = await runPlan([step('slow', () => never), step('quick', async () => ok(1))], { timeoutMs: 10, retries: 0 });
    expect(report.steps[0]).toMatchObject({ status: 'failed', error: 'It took longer than 10 ms.' });
    expect(report.steps[1].status).toBe('done');
  });

  it('refuses a plan with a circle, an unknown step or a repeated id', () => {
    const noop = async () => ok(null);
    expect(() => stagesOf([step('a', noop, { needs: ['b'] }), step('b', noop, { after: ['a'] })])).toThrow(PlanError);
    expect(() => stagesOf([step('a', noop, { needs: ['ghost'] })])).toThrow(/ghost/);
    expect(() => stagesOf([step('a', noop), step('a', noop)])).toThrow(/Two steps/);
    return expect(runPlan([step('a', noop, { needs: ['a'] })])).rejects.toBeInstanceOf(PlanError);
  });

  it('shows the plan before it runs, and an empty plan finishes at once', async () => {
    const noop = async () => ok(null);
    expect(planStates([step('a', noop), step('b', noop, { needs: ['a'] })]).map((s) => [s.id, s.stage, s.status])).toEqual([['a', 0, 'waiting'], ['b', 1, 'waiting']]);
    const empty = await runPlan([]);
    expect(empty).toMatchObject({ steps: [], stages: 0, maxParallel: 0 });
  });

  it('sums a run up in one line', () => {
    expect(runSummary({ steps: Array(16), maxParallel: 7, durationMs: 41.6, flagged: 5, failed: 0, skipped: 0, retried: 0 }))
      .toBe('16 steps, up to 7 at the same time, 42 ms, 5 found something');
    expect(runSummary({ steps: Array(16), maxParallel: 7, durationMs: 12, flagged: 2, failed: 1, skipped: 3, retried: 1 }))
      .toBe('16 steps, up to 7 at the same time, 12 ms, 2 found something, 1 tried again, 1 failed, 3 skipped');
  });
});
