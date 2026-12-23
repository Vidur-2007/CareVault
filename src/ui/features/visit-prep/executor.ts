// Runs a plan of steps that depend on each other (a directed acyclic graph). Pure: the step
// functions, the clock and the timer are passed in, so it runs the same in a test as on the page.
//
// - A step starts as soon as every step it needs has finished, so independent steps run at the
//   same time.
// - `needs`: the step uses their results; if one of them failed or was skipped, the step is skipped.
// - `after`: the step waits for them to finish but runs whatever happened to them (it uses what is
//   there). This is how a last step can still gather what the others found when one of them failed.
// - A step that throws (or takes longer than its time limit) is tried again `retries` times (once
//   by default), then marked failed; the steps that do not depend on it carry on.
//
// Each step records its status, when it started and ended (ms from the start of the run), how many
// tries it took and what it found, in counts and short plain text.

export type StepStatus = 'waiting' | 'running' | 'done' | 'flagged' | 'failed' | 'skipped';

/** What a step returns: the value its dependents use, and what it found, in plain words. */
export interface StepResult<V = unknown> {
  value: V;
  /** "8 medicines on the list", never a judgement about health. */
  found: string;
  /** How many things it found to look at (shown as a count). */
  count?: number;
  /** Something for the visit was found: shown as "Found something", never as an alarm. */
  flagged?: boolean;
}

export interface PlanStep<O extends object = Record<string, unknown>> {
  id: keyof O & string;
  /** Who does it: "Medicine list". */
  label: string;
  /** What it does: "Reads the medicine list on this device". */
  does: string;
  needs?: (keyof O & string)[];
  after?: (keyof O & string)[];
  /** Overrides the plan's time limit for this step, in ms. */
  timeoutMs?: number;
  run: (inputs: Partial<O>, context: { attempt: number }) => Promise<StepResult<O[keyof O]>>;
}

export interface StepState {
  id: string;
  label: string;
  does: string;
  needs: string[];
  after: string[];
  /** 0 for the steps that need nothing, then one more than the deepest step it waits for. */
  stage: number;
  status: StepStatus;
  /** ms from the start of the run. */
  startedAt: number | null;
  endedAt: number | null;
  attempts: number;
  found: string | null;
  count: number | null;
  /** Why the last try failed (also kept when a retry then worked). */
  error: string | null;
  /** The step it was skipped for. */
  skippedFor: string | null;
}

export interface RunReport<O extends object = Record<string, unknown>> {
  steps: StepState[];
  /** What each step that worked returned. */
  outputs: Partial<O>;
  durationMs: number;
  /** The most steps that were running at the same moment. */
  maxParallel: number;
  stages: number;
  done: number;
  flagged: number;
  failed: number;
  skipped: number;
  retried: number;
}

export interface RunOptions {
  /** Tries after the first one. Default 1. */
  retries?: number;
  /** Time limit of one try, in ms. Default 15 s. */
  timeoutMs?: number;
  /** A clock in ms. Default performance.now. */
  now?: () => number;
  /** Called with a fresh copy of every step on each change. */
  onChange?: (steps: StepState[]) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class PlanError extends Error {}

const deps = <O extends object>(s: PlanStep<O>): string[] => [...(s.needs ?? []), ...(s.after ?? [])];

/** Each step's stage (its depth in the graph). Throws PlanError on an unknown id, a repeated id or a cycle. */
export function stagesOf<O extends object>(steps: readonly PlanStep<O>[]): Map<string, number> {
  const byId = new Map<string, PlanStep<O>>();
  for (const s of steps) {
    if (byId.has(s.id)) throw new PlanError(`Two steps are called ${s.id}`);
    byId.set(s.id, s);
  }
  for (const s of steps) {
    for (const d of deps(s)) if (!byId.has(d)) throw new PlanError(`${s.id} waits for ${d}, which is not in the plan`);
  }
  const stage = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (id: string): number => {
    const known = stage.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) throw new PlanError(`The plan goes round in a circle at ${id}`);
    visiting.add(id);
    const ds = deps(byId.get(id)!);
    const value = ds.length === 0 ? 0 : 1 + Math.max(...ds.map(visit));
    visiting.delete(id);
    stage.set(id, value);
    return value;
  };
  for (const s of steps) visit(s.id);
  return stage;
}

const fresh = <O extends object>(s: PlanStep<O>, stage: number): StepState => ({
  id: s.id, label: s.label, does: s.does, needs: [...(s.needs ?? [])], after: [...(s.after ?? [])], stage,
  status: 'waiting', startedAt: null, endedAt: null, attempts: 0, found: null, count: null, error: null, skippedFor: null,
});

/** Every step waiting, as before a run: to show the plan before it runs. */
export function planStates<O extends object>(steps: readonly PlanStep<O>[]): StepState[] {
  const stage = stagesOf(steps);
  return steps.map((s) => fresh(s, stage.get(s.id)!));
}

const settled = (st: StepStatus) => st === 'done' || st === 'flagged' || st === 'failed' || st === 'skipped';
const succeeded = (st: StepStatus) => st === 'done' || st === 'flagged';

const message = (err: unknown) => {
  const text = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return text.trim() || 'It could not finish.';
};

export class StepTimeout extends Error {
  constructor(ms: number) {
    super(`It took longer than ${ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} s`}.`);
  }
}

/** Runs the plan to the end. Never rejects for a failing step; rejects with PlanError for a broken plan. */
export async function runPlan<O extends object>(steps: readonly PlanStep<O>[], options: RunOptions = {}): Promise<RunReport<O>> {
  const stage = stagesOf(steps);
  const retries = options.retries ?? 1;
  const limit = options.timeoutMs ?? 15_000;
  const now = options.now ?? (() => performance.now());
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const start = now();
  const at = () => Math.max(0, Math.round((now() - start) * 10) / 10);

  const state = new Map<string, StepState>(steps.map((s) => [s.id, fresh(s, stage.get(s.id)!)]));
  const values = new Map<string, unknown>();
  let running = 0;
  let maxParallel = 0;
  const emit = () => options.onChange?.(steps.map((s) => ({ ...state.get(s.id)! })));

  const withLimit = <T,>(p: Promise<T>, ms: number): Promise<T> => new Promise<T>((resolve, reject) => {
    const timer = setTimer(() => reject(new StepTimeout(ms)), ms);
    p.then((v) => { clearTimer(timer); resolve(v); }, (e: unknown) => { clearTimer(timer); reject(e); });
  });

  return new Promise<RunReport<O>>((resolve) => {
    const finish = () => {
      const list = steps.map((s) => ({ ...state.get(s.id)! }));
      const count = (st: StepStatus) => list.filter((s) => s.status === st).length;
      resolve({
        steps: list,
        outputs: Object.fromEntries(values) as Partial<O>,
        durationMs: at(),
        maxParallel,
        stages: steps.length ? Math.max(...list.map((s) => s.stage)) + 1 : 0,
        done: count('done'), flagged: count('flagged'), failed: count('failed'), skipped: count('skipped'),
        retried: list.filter((s) => s.attempts > 1).length,
      });
    };

    /** A step's end: its status, its end time and the running count change together, before anything else is scheduled. */
    const settle = (s: StepState, status: StepStatus) => {
      s.status = status;
      s.endedAt = at();
      running -= 1;
    };

    const attempt = async (step: PlanStep<O>, inputs: Partial<O>) => {
      const s = state.get(step.id)!;
      for (;;) {
        s.attempts += 1;
        try {
          // A step that throws before returning a promise is a failed try too.
          const result = await withLimit(Promise.resolve().then(() => step.run(inputs, { attempt: s.attempts })), step.timeoutMs ?? limit);
          values.set(step.id, result.value);
          s.found = result.found;
          s.count = result.count ?? null;
          settle(s, result.flagged ? 'flagged' : 'done');
          return;
        } catch (err) {
          s.error = message(err);
          if (s.attempts > retries) {
            settle(s, 'failed');
            return;
          }
          emit(); // still running: shows the try that failed
        }
      }
    };

    const schedule = () => {
      let changed = true;
      // Skips cascade first, then every ready step starts.
      while (changed) {
        changed = false;
        for (const step of steps) {
          const s = state.get(step.id)!;
          if (s.status !== 'waiting') continue;
          const blocker = (step.needs ?? []).find((d) => { const st = state.get(d)!.status; return st === 'failed' || st === 'skipped'; });
          if (blocker) {
            s.status = 'skipped';
            s.skippedFor = blocker;
            s.startedAt = s.endedAt = at();
            changed = true;
          }
        }
      }
      for (const step of steps) {
        const s = state.get(step.id)!;
        if (s.status !== 'waiting') continue;
        if (!(step.needs ?? []).every((d) => succeeded(state.get(d)!.status))) continue;
        if (!(step.after ?? []).every((d) => settled(state.get(d)!.status))) continue;
        const inputs = Object.fromEntries(deps(step).filter((d) => values.has(d)).map((d) => [d, values.get(d)])) as Partial<O>;
        s.status = 'running';
        s.startedAt = at();
        running += 1;
        maxParallel = Math.max(maxParallel, running);
        void attempt(step, inputs).then(schedule);
      }
      emit();
      if (running === 0 && [...state.values()].every((s) => settled(s.status))) finish();
    };

    schedule();
  });
}

/** "16 steps, up to 7 at the same time, 38 ms, 3 found something to look at, 1 failed". */
export function runSummary(r: Pick<RunReport, 'steps' | 'maxParallel' | 'durationMs' | 'flagged' | 'failed' | 'skipped' | 'retried'>): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const parts = [
    n(r.steps.length, 'step', 'steps'),
    `up to ${r.maxParallel} at the same time`,
    `${Math.round(r.durationMs)} ms`,
    `${r.flagged} found something`,
  ];
  if (r.retried) parts.push(`${r.retried} tried again`);
  if (r.failed) parts.push(`${r.failed} failed`);
  if (r.skipped) parts.push(`${r.skipped} skipped`);
  return parts.join(', ');
}
