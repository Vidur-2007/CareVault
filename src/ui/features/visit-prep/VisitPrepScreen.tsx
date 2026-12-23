// Get ready for the visit (/passport/visit-prep): one button runs CareVault's own checks as a plan
// (plan.ts) through the executor (executor.ts), shows each step live by stage with its timing, then
// a checklist for the visit in order, each line with a link to where it is fixed. Everything runs
// on this device; nothing is sent. A step that fails is tried once more; what depends on it is
// skipped and said so, and the checklist is made from what the other steps found.
import {
  ArrowLeft, Check, Circle, CircleAlert, CircleSlash, CircleX, ClipboardCheck, FileText, LoaderCircle, Play, Printer, RotateCcw, ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { EmptyState } from '../../components/EmptyState';
import { Fold } from '../../components/Fold';
import { SegmentedControl } from '../../components/SegmentedControl';
import { useProfile, useServices } from '../../hooks/useContexts';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cx } from '../../lib/cx';
import { planStates, runPlan, runSummary, type RunReport, type StepState, type StepStatus } from './executor';
import { ACTION_LABEL, visitPrepPlan, type ChecklistItem, type StepWrapper, type VisitPrepOutputs } from './plan';

const STAGE_NAME = ['Gather', 'Check', 'Put in order', 'Get the brief ready'];
const stageName = (n: number) => STAGE_NAME[n] ?? `Stage ${n + 1}`;

type Practice = 'none' | 'once' | 'always';

const STATUS: Record<StepStatus, { label: string; icon: typeof Check; tone: string }> = {
  waiting: { label: 'Waiting', icon: Circle, tone: 'text-ink-3' },
  running: { label: 'Running', icon: LoaderCircle, tone: 'text-teal' },
  done: { label: 'Done', icon: Check, tone: 'text-ink-2' },
  flagged: { label: 'Found something', icon: CircleAlert, tone: 'text-amber-ink' },
  failed: { label: 'Failed', icon: CircleX, tone: 'text-red-ink' },
  skipped: { label: 'Skipped', icon: CircleSlash, tone: 'text-ink-3' },
};

const formatMs = (ms: number) => `${ms < 10 ? ms.toFixed(1) : String(Math.round(ms))} ms`;

/** A steady pause per step, so the run can be watched; the same for the same step. */
const pauseFor = (id: string) => 250 + ([...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 6) * 90;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function VisitPrepScreen() {
  useDocumentTitle('Get ready for the visit');
  const { profile, today } = useProfile();
  return <VisitPrep key={profile!.id} profileId={profile!.id} name={profile!.name} today={today} />;
}

function VisitPrep({ profileId, name, today }: { profileId: string; name: string; today: string }) {
  const services = useServices();
  const [slow, setSlow] = useState(false);
  const [practice, setPractice] = useState<Practice>('none');
  const plan = useMemo(() => visitPrepPlan(services, { profileId, today }), [services, profileId, today]);
  const [steps, setSteps] = useState<StepState[]>(() => planStates(plan));
  const [report, setReport] = useState<RunReport<VisitPrepOutputs> | null>(null);
  const [running, setRunning] = useState(false);
  const run = useRef(0);
  useEffect(() => () => { run.current += 1; }, []);

  const start = async () => {
    const id = ++run.current;
    const wrap: StepWrapper = (stepId, work) => async (inputs, context) => {
      if (slow) await sleep(pauseFor(stepId));
      if (stepId === 'results' && (practice === 'always' || (practice === 'once' && context.attempt === 1))) {
        throw new Error('Practice failure: the test results were not read on purpose.');
      }
      return work(inputs, context);
    };
    setRunning(true);
    setReport(null);
    const r = await runPlan(visitPrepPlan(services, { profileId, today }, wrap), {
      onChange: (next) => { if (id === run.current) setSteps(next); },
    });
    if (id !== run.current) return;
    setSteps(r.steps);
    setReport(r);
    setRunning(false);
  };

  const checklist = report?.outputs.checklist ?? null;
  const finished = steps.filter((s) => s.status !== 'waiting' && s.status !== 'running').length;
  const live = running
    ? `Getting ready: ${finished} of ${steps.length} steps finished.`
    : report
      ? `Ready. ${runSummary(report)}.${checklist ? ` ${checklist.items.length === 1 ? '1 thing' : `${checklist.items.length} things`} on the checklist.` : ''}`
      : `Not run yet. ${steps.length} steps are ready to run.`;
  const label = (id: string) => steps.find((s) => s.id === id)?.label ?? id;
  const failed = steps.filter((s) => s.status === 'failed');
  const skipped = steps.filter((s) => s.status === 'skipped');

  return (
    <div className="page-gutter py-6 md:py-12 print:p-0">
      <Link to="/passport" data-print-hide className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink print:hidden">
        <ArrowLeft aria-hidden className="size-5" />
        Passport
      </Link>
      <h1 className="mt-2 text-page-sm md:text-page print:text-[20pt]">Get ready for the visit</h1>
      <p className="mt-3 max-w-2xl text-ink-2 print:hidden">
        One tap runs CareVault&apos;s own checks on {name}&apos;s records, several at the same time, and puts what they find in one
        checklist for the visit.
      </p>
      <p className="mt-3 flex max-w-2xl items-start gap-2 rounded-panel bg-surface-muted px-4 py-3 text-secondary text-ink-2 print:hidden">
        <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-teal" />
        Everything runs on this device. Nothing is sent anywhere, and nothing in the records is changed.
      </p>

      <div data-print-hide className="mt-6 flex flex-wrap items-center gap-3 print:hidden">
        <Button cta onClick={() => void start()} loading={running} disabled={running}
          icon={report ? <RotateCcw aria-hidden className="size-5" /> : <Play aria-hidden className="size-5" />}>
          {running ? 'Getting ready' : report ? 'Run again' : 'Get ready for the visit'}
        </Button>
      </div>
      <p role="status" aria-live="polite" className="mt-3 text-secondary font-semibold text-ink-2 print:hidden">{live}</p>

      <div className="mt-6 grid items-start gap-6 wide:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section aria-labelledby="plan-title" data-print-hide className="rounded-card border border-line bg-surface px-5 py-5 shadow-card md:px-6 print:hidden">
          <h2 id="plan-title" className="flex items-center gap-2.5 font-sans text-card-sm font-semibold md:text-card">
            <ClipboardCheck aria-hidden className="size-[22px] text-teal" />
            The plan
          </h2>
          <p className="mt-1 text-secondary text-ink-3">
            Each step starts as soon as what it needs is ready, so the steps of a stage run at the same time.
          </p>
          <PlanView steps={steps} total={report?.durationMs ?? null} label={label} />
          {report && <p className="mt-4 rounded-panel bg-surface-muted px-4 py-3 text-secondary text-ink-2"><span className="font-semibold text-ink">This run:</span> {runSummary(report)}{slow ? ' (slowed down to watch)' : ''}.</p>}
          <div className="mt-4 border-t border-line">
            <Fold id="watch" title="Watch how it works">
              <Checkbox label="Slow down each step to watch it" description="Adds a short pause to every step, so the run can be followed." checked={slow} onChange={(e) => setSlow(e.currentTarget.checked)} disabled={running} />
              <p className="mt-3 text-secondary font-semibold text-ink-2" id="practice-label">Practise a failure</p>
              <p className="text-secondary text-ink-3">Makes the Test results step fail on purpose, to show that the rest still runs. Only for this run; the records are not touched.</p>
              <SegmentedControl<Practice>
                className="mt-2"
                label="Practise a failure"
                value={practice}
                onChange={setPractice}
                options={[{ value: 'none', label: 'No failure' }, { value: 'once', label: 'Fails once' }, { value: 'always', label: 'Fails every time' }]}
              />
            </Fold>
          </div>
        </section>

        <section aria-labelledby="checklist-title" className="rounded-card border border-line bg-surface px-5 py-5 shadow-card md:px-6 print:border-0 print:p-0 print:shadow-none">
          <h2 id="checklist-title" className="font-sans text-card-sm font-semibold md:text-card">Checklist for the visit</h2>
          {!checklist ? (
            <p className="mt-2 text-ink-2">{running ? 'The checklist appears when the checks are done.' : report ? 'The checklist could not be made this time.' : 'Run the plan to make the checklist.'}</p>
          ) : (
            <ChecklistView items={checklist.items} />
          )}
          {(failed.length > 0 || skipped.length > 0) && report && (
            <div role="group" aria-labelledby="not-checked-title" className="mt-5 rounded-panel border border-amber-ink/40 bg-amber-tint/40 px-4 py-3">
              <h3 id="not-checked-title" className="font-semibold text-ink">Not checked this time</h3>
              <ul className="mt-1 flex flex-col gap-1 text-secondary text-ink-2">
                {failed.map((s) => <li key={s.id}><span className="font-semibold text-ink">{s.label}</span> did not finish after {s.attempts === 1 ? '1 try' : `${s.attempts} tries`}: {s.error}</li>)}
                {skipped.map((s) => <li key={s.id}><span className="font-semibold text-ink">{s.label}</span> was skipped: it needs {label(s.skippedFor ?? '')}.</li>)}
              </ul>
              <p className="mt-2 text-secondary text-ink-2">The checklist has what the other steps found. Run it again to check the rest.</p>
            </div>
          )}
          {report && (
            <div data-print-hide className="mt-5 flex flex-wrap gap-2 print:hidden">
              <Button to="/passport/visit-brief" icon={<FileText aria-hidden className="size-5" />}>Open the visit brief</Button>
              <Button variant="secondary" onClick={() => window.print()} icon={<Printer aria-hidden className="size-5" />}>Print</Button>
            </div>
          )}
          <p className="mt-5 text-secondary text-ink-3">
            The checklist lists what the records say and what is missing. It is not medical advice; please discuss each point with the doctor.
          </p>
        </section>
      </div>
    </div>
  );
}

/** The plan by stage: an ordered list of stages, each with its steps, their timing and what they found. */
function PlanView({ steps, total, label }: { steps: StepState[]; total: number | null; label: (id: string) => string }) {
  const stages = [...new Set(steps.map((s) => s.stage))].sort((a, b) => a - b);
  return (
    <ol aria-label="Steps of the plan" className="mt-4 flex flex-col gap-4">
      {stages.map((n) => {
        const inStage = steps.filter((s) => s.stage === n);
        return (
          <li key={n} aria-labelledby={`stage-${n}`} style={{ marginInlineStart: `${Math.min(n, 3) * 0.75}rem` }} className="border-s-2 border-line ps-3">
            <h3 id={`stage-${n}`} className="font-semibold text-ink">
              Stage {n + 1}: {stageName(n)}
              <span className="ml-2 text-secondary font-normal text-ink-3">{inStage.length === 1 ? '1 step' : `${inStage.length} steps, at the same time`}</span>
            </h3>
            <ul aria-label={`Stage ${n + 1}: ${stageName(n)}`} className="mt-2 flex flex-col gap-2">
              {inStage.map((s) => <StepRow key={s.id} step={s} total={total} label={label} />)}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

function StepRow({ step: s, total, label }: { step: StepState; total: number | null; label: (id: string) => string }) {
  const st = STATUS[s.status];
  const Icon = st.icon;
  const status = s.status === 'running' && s.attempts > 1 ? 'Trying again' : s.status === 'flagged' && s.count ? `Found ${s.count}` : st.label;
  const waitsFor = [...s.needs, ...s.after];
  const timed = s.startedAt !== null && s.endedAt !== null && s.status !== 'skipped';
  return (
    <li aria-label={s.label} className={cx('rounded-panel border bg-surface-muted px-3 py-2.5', s.status === 'failed' ? 'border-red-ink/50' : s.status === 'flagged' ? 'border-amber-ink/40' : 'border-line')}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="flex min-w-0 items-center gap-2 font-semibold text-ink">
          <Icon aria-hidden className={cx('size-[18px] shrink-0', st.tone, s.status === 'running' && 'animate-spin')} />
          {s.label}
        </span>
        <span className={cx('text-secondary font-semibold', st.tone)}>
          {status}
          {timed && <span className="font-normal text-ink-3"> · {formatMs(s.endedAt! - s.startedAt!)}</span>}
        </span>
      </div>
      <p className="mt-0.5 text-secondary text-ink-3">
        {s.found ?? s.does}
        {waitsFor.length > 0 && <span className="block">{s.after.length && !s.needs.length ? 'After' : 'Needs'}: {waitsFor.length > 4 ? `${waitsFor.length} steps` : waitsFor.map(label).join(', ')}</span>}
        {timed && <span className="block">Started at {formatMs(s.startedAt!)}, ended at {formatMs(s.endedAt!)}</span>}
        {s.attempts > 1 && s.status !== 'failed' && <span className="block text-amber-ink">The first try failed, so it was tried again.</span>}
        {s.status === 'failed' && <span className="block text-red-ink">{s.error} Tried {s.attempts === 1 ? 'once' : `${s.attempts} times`}.</span>}
        {s.status === 'skipped' && s.skippedFor && <span className="block">Skipped: it needs {label(s.skippedFor)}, which did not finish.</span>}
      </p>
      {timed && total ? (
        <div aria-hidden className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-grey-tint">
          <div
            className={cx('absolute inset-y-0 rounded-full', s.status === 'failed' ? 'bg-red-ink' : 'bg-teal')}
            style={{ left: `${(s.startedAt! / total) * 100}%`, width: `${Math.max(1.5, ((s.endedAt! - s.startedAt!) / total) * 100)}%` }}
          />
        </div>
      ) : null}
    </li>
  );
}

function ChecklistView({ items }: { items: ChecklistItem[] }) {
  if (items.length === 0) {
    return (
      <EmptyState level={3} icon={<Check aria-hidden />} title="Nothing to add">
        <p>The checks found nothing to ask about, bring or fill in. The visit brief still has the medicines and results.</p>
      </EmptyState>
    );
  }
  return (
    <ol aria-label="Checklist for the visit" className="mt-3 flex flex-col divide-y divide-line">
      {items.map((item) => (
        <li key={item.id} className="py-3 break-inside-avoid">
          <p className="text-pretty text-ink [overflow-wrap:anywhere]"><span className="font-semibold">{ACTION_LABEL[item.action]}:</span> {item.text}</p>
          {item.detail && <p className="text-secondary text-ink-3">{item.detail}</p>}
          <Link to={item.to} aria-label={`${item.linkLabel}: ${item.text}`} data-print-hide
            className="inline-flex min-h-11 items-center text-secondary font-semibold text-teal underline-offset-4 hover:text-teal-ink hover:underline print:hidden">
            {item.linkLabel}
          </Link>
        </li>
      ))}
    </ol>
  );
}
