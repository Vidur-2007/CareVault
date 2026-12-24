// "Try it": the device-side steps of Ask, run on a question typed or picked here (tryIt.ts). It
// reads no record, asks no AI model and sends nothing; the page says so with every run.
import { ArrowUpRight, Ban, Check, CircleDashed, Play, Phone, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { SegmentedControl } from '../../components/SegmentedControl';
import { cx } from '../../lib/cx';
import { AGENTS } from './agents';
import { PRETEND, SAMPLE_QUESTIONS, SETUPS, STATUS_TEXT, type DemoRun, type DemoStatus, type Setup } from './demo';

const ICON: Record<Exclude<DemoStatus, 'skipped'>, { icon: typeof Check; tone: string }> = {
  ran: { icon: Check, tone: 'text-teal' },
  stopped: { icon: Ban, tone: 'text-amber-ink' },
  would: { icon: CircleDashed, tone: 'text-ink-3' },
};

export interface TryItProps {
  run: DemoRun | null;
  setup: Setup;
  onSetup: (setup: Setup) => void;
  /** The server answered: "This server now" can be chosen. */
  hasLive?: boolean;
  onRun: (question: string) => void;
}

function Result({ run }: { run: DemoRun }) {
  const stopped = AGENTS[run.stoppedAt];
  const shown = run.steps.filter((s) => s.status !== 'skipped');
  const notReached = run.steps.filter((s) => s.status === 'skipped').map((s) => AGENTS[s.agent].name);
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2.5 rounded-panel bg-teal-tint p-4 font-semibold text-teal-ink">
        <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span>Nothing was sent. These checks ran on this device only: no record was read and no AI model was asked.</span>
      </p>
      <p className="text-ink">
        <span className="font-semibold">Stopped at: {stopped.name}.</span>{' '}
        {run.kind && <span className="text-ink-2">Read as {run.kind === 'record' ? 'a question about this person’s records' : 'a general health question'}.</span>}
      </p>

      {run.emergency && (
        <div className="rounded-panel border-[1.5px] border-red-line bg-red-tint p-4 text-red-ink">
          <p className="font-semibold">{run.emergency.text}</p>
          <p className="mt-1 flex items-start gap-2"><Phone aria-hidden className="mt-1 size-4 shrink-0" />{run.emergency.call}</p>
          <p className="mt-1 text-secondary">In Ask, these numbers come first, before any answer.</p>
        </div>
      )}

      {run.masked && (
        <div>
          <p className="font-semibold text-ink">What would go to {run.masked.to}, masked on this device</p>
          <p className="mt-1 text-secondary text-ink-2">{run.masked.counts ? `Masked: ${run.masked.counts}.` : 'Nothing in it needed masking.'}{run.masked.withRecords ? ' With saved records, the records Ask chooses would go too, masked the same way.' : ' No records go with it.'}</p>
          <p aria-label="The masked question" className="mt-2 whitespace-pre-wrap rounded-panel bg-surface-muted px-3 py-2 font-mono text-secondary text-ink [overflow-wrap:anywhere]">{run.masked.question}</p>
        </div>
      )}

      <div>
        <p className="font-semibold text-ink">The steps</p>
        <ol aria-label="Steps in the demo" className="mt-2 flex flex-col gap-2">
          {shown.map((s) => {
            const st = ICON[s.status as Exclude<DemoStatus, 'skipped'>];
            const Icon = st.icon;
            return (
              <li key={s.agent} className={cx('flex items-start gap-3 rounded-panel border px-3 py-2', s.status === 'stopped' ? 'border-amber-ink/60 bg-amber-tint' : 'border-line')}>
                <Icon aria-hidden className={cx('mt-0.5 size-4 shrink-0', st.tone)} />
                <span className="min-w-0 text-secondary">
                  <span className="font-semibold text-ink">{AGENTS[s.agent].name}</span>
                  <span className="text-ink-3"> · {STATUS_TEXT[s.status]}</span>
                  <span className="block text-ink-2">{s.detail}</span>
                </span>
              </li>
            );
          })}
        </ol>
        {notReached.length > 0 && <p className="mt-2 text-secondary text-ink-3">Not reached: {notReached.join(', ')}.</p>}
      </div>
    </div>
  );
}

export function TryIt({ run, setup, onSetup, onRun, hasLive = false }: TryItProps) {
  const [draft, setDraft] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim()) onRun(draft);
  };
  const pick = (q: string) => {
    setDraft(q);
    onRun(q);
  };
  const detail = SETUPS.find((s) => s.value === setup)?.detail;
  return (
    <div className="flex flex-col gap-5">
      <p className="text-ink-2">
        Runs the same checks Ask runs on this device, on a pretend family: {PRETEND.name}, cared for by {PRETEND.caregiverName}, with {PRETEND.prescribers.map((p) => p.name).join(' and ')}.
        It reads no records, asks no AI model and sends nothing.
      </p>
      <form onSubmit={submit} aria-label="Try a question" className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Field label="A question" value={draft} maxLength={500} onChange={(e) => setDraft(e.currentTarget.value)} placeholder="For example: what is HbA1c?" />
        </div>
        <Button type="submit" icon={<Play aria-hidden className="size-5" />} disabled={!draft.trim()}>Run the checks</Button>
      </form>
      <div>
        <p className="text-secondary font-semibold text-ink-3">Or pick one</p>
        <ul className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {SAMPLE_QUESTIONS.map((q) => (
            <li key={q}>
              <button type="button" onClick={() => pick(q)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-button border border-line bg-surface-muted px-3 py-2 text-left font-medium text-teal-ink transition-colors hover:border-teal hover:bg-teal-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal">
                {q}
                <ArrowUpRight aria-hidden className="size-4 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="text-secondary font-semibold text-ink-3">Pretend this device has</p>
        <SegmentedControl className="mt-2" label="Pretend this device has" options={SETUPS.filter((s) => hasLive || s.value !== 'this-server').map((s) => ({ value: s.value, label: s.label }))} value={setup} onChange={onSetup} />
        {detail && <p className="mt-2 text-secondary text-ink-2">{detail}</p>}
      </div>
      <section aria-label="Demo result" aria-live="polite" className="empty:hidden">
        {run && <Result run={run} />}
      </section>
    </div>
  );
}
