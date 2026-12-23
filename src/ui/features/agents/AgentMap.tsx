// The agent map: each lane as an ordered list of steps joined by drawn arrows, each step a button
// that opens what the agent does. Built from HTML and SVG, so a screen reader reads it as a list
// and every detail is text. With a demo run, the steps of Ask show whether they ran.
import { Ban, Check, ChevronDown, CircleDashed, ExternalLink, Minus } from 'lucide-react';
import { useState } from 'react';
import { cx } from '../../lib/cx';
import { AGENTS, LANES, sourceUrl, WHERE_DETAIL, WHERE_LABEL, WHERE_TONE, type AgentId, type Lane, type Stage, type Where } from './agents';
import { STATUS_TEXT, type DemoStatus } from './demo';

export function WhereBadge({ where }: { where: Where }) {
  return <span className={cx('inline-flex items-center rounded-[7px] px-2 py-0.5 text-pill font-semibold whitespace-nowrap', WHERE_TONE[where])}>{WHERE_LABEL[where]}</span>;
}

const STATUS_STYLE: Record<DemoStatus, { ring: string; icon: typeof Check; tone: string }> = {
  ran: { ring: 'border-teal border-2', icon: Check, tone: 'text-teal' },
  stopped: { ring: 'border-amber-ink border-2', icon: Ban, tone: 'text-amber-ink' },
  would: { ring: 'border-dashed border-line-strong border-2', icon: CircleDashed, tone: 'text-ink-3' },
  skipped: { ring: 'border-line opacity-60', icon: Minus, tone: 'text-ink-3' },
};

/** A drawn arrow down to the next step. */
function Arrow() {
  return (
    <svg aria-hidden viewBox="0 0 24 28" className="mx-auto my-1 block h-7 w-6 text-line-strong" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2v22" />
      <path d="M6 18l6 6 6-6" />
    </svg>
  );
}

/** A drawn fork: one line splitting into the answerers. */
function Fork() {
  return (
    <svg aria-hidden viewBox="0 0 120 28" preserveAspectRatio="none" className="mx-auto my-1 block h-7 w-full max-w-xs text-line-strong" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M60 2v10M20 26V12h80v14M60 12v14" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Details({ id }: { id: AgentId }) {
  const a = AGENTS[id];
  const row = (term: string, text: string) => (
    <div>
      <dt className="text-secondary font-semibold text-ink-3">{term}</dt>
      <dd className="mt-0.5 text-ink">{text}</dd>
    </div>
  );
  return (
    <dl className="flex flex-col gap-3">
      {row('Its one job', a.job)}
      {row('What it reads', a.reads)}
      {row('What it returns', a.returns)}
      {row('What it may never do', a.never)}
      <div>
        <dt className="text-secondary font-semibold text-ink-3">Where it runs</dt>
        <dd className="mt-1 flex flex-col gap-1">
          <span className="flex flex-wrap gap-1.5">{a.where.map((w) => <WhereBadge key={w} where={w} />)}</span>
          <span className="text-ink">{a.whereNote ?? a.where.map((w) => WHERE_DETAIL[w]).join(' ')}</span>
        </dd>
      </div>
      {a.canStop && row('When it stops the run', a.canStop)}
      <div>
        <dt className="text-secondary font-semibold text-ink-3">Source</dt>
        <dd className="mt-0.5">
          <ul className="flex flex-col gap-1">
            {a.files.map((f) => (
              <li key={f}>
                <a href={sourceUrl(f)} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 font-mono text-secondary text-teal-ink underline underline-offset-2 [overflow-wrap:anywhere]">
                  {f}
                  <ExternalLink aria-hidden className="size-3.5 shrink-0" />
                  <span className="sr-only">(opens GitHub)</span>
                </a>
              </li>
            ))}
          </ul>
        </dd>
      </div>
    </dl>
  );
}

interface NodeProps {
  id: AgentId;
  open: boolean;
  onToggle: () => void;
  status?: DemoStatus;
}

function Node({ id, open, onToggle, status }: NodeProps) {
  const a = AGENTS[id];
  const s = status ? STATUS_STYLE[status] : null;
  const StatusIcon = s?.icon;
  const panel = `agent-${id}-details`;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={onToggle}
        className={cx(
          'flex min-h-14 w-full items-center gap-3 rounded-panel border bg-surface px-4 py-3 text-left shadow-card transition-colors hover:border-teal focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/25',
          s?.ring ?? 'border-line',
          open && 'border-teal',
        )}
      >
        {StatusIcon && <StatusIcon aria-hidden className={cx('size-5 shrink-0', s.tone)} />}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">{a.name}</span>
          <span className="mt-1 flex flex-wrap gap-1">
            {a.where.map((w) => <WhereBadge key={w} where={w} />)}
            {a.kind === 'model' && <span className="inline-flex items-center rounded-[7px] border border-line-strong px-2 py-0.5 text-pill font-semibold text-ink-2">AI model</span>}
            {a.kind === 'person' && <span className="inline-flex items-center rounded-[7px] border border-line-strong px-2 py-0.5 text-pill font-semibold text-ink-2">You</span>}
          </span>
          {status && <span className="sr-only">. {STATUS_TEXT[status]}</span>}
        </span>
        <ChevronDown aria-hidden className={cx('size-5 shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>
      <div id={panel} hidden={!open} className="col-span-full rounded-panel bg-surface-muted p-4">
        {open && <Details id={id} />}
      </div>
    </>
  );
}

function StageView({ stage, open, toggle, status }: { stage: Stage; open: Set<AgentId>; toggle: (id: AgentId) => void; status?: Partial<Record<AgentId, DemoStatus>> }) {
  const stops = stage.agents.map((id) => AGENTS[id]).find((a) => a.canStop);
  if (stage.agents.length === 1) {
    const id = stage.agents[0];
    return (
      <div className="flex flex-col gap-2">
        <Node id={id} open={open.has(id)} onToggle={() => toggle(id)} status={status?.[id]} />
        {(stops || stage.note) && (
          <p className="px-1 text-secondary text-ink-3">{stops ? 'Can stop the run here.' : ''}{stops && stage.note ? ' ' : ''}{stage.note ? `${stage.note}.` : ''}</p>
        )}
      </div>
    );
  }
  const labelId = `stage-${stage.agents[0]}-label`;
  return (
    <div role="group" aria-labelledby={labelId} className="rounded-card-sm border border-dashed border-line-strong/70 p-3">
      <p id={labelId} className="font-semibold text-ink">{stage.label}</p>
      {stage.note && <p className="mt-0.5 text-secondary text-ink-3">{stage.note}</p>}
      <Fork />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {stage.agents.map((id) => <Node key={id} id={id} open={open.has(id)} onToggle={() => toggle(id)} status={status?.[id]} />)}
      </div>
    </div>
  );
}

function LaneView({ lane, open, toggle, status }: { lane: Lane; open: Set<AgentId>; toggle: (id: AgentId) => void; status?: Partial<Record<AgentId, DemoStatus>> }) {
  const titleId = `lane-${lane.id}-title`;
  return (
    <section aria-labelledby={titleId} className="rounded-card-sm border border-line bg-surface px-4 py-5 shadow-card md:rounded-card md:px-6">
      <h3 id={titleId} className="font-sans text-card-sm font-semibold md:text-card">{lane.title}</h3>
      <p className="mt-1 text-ink-2">{lane.summary}</p>
      <ol aria-label={`${lane.title}: the steps in order`} className="mt-4">
        {lane.stages.map((stage, i) => (
          <li key={stage.agents.join('+')}>
            {i > 0 && <Arrow />}
            <StageView stage={stage} open={open} toggle={toggle} status={status} />
          </li>
        ))}
      </ol>
    </section>
  );
}

export function AgentMap({ status }: { status?: Partial<Record<AgentId, DemoStatus>> }) {
  const [open, setOpen] = useState<Set<AgentId>>(() => new Set());
  const all = LANES.flatMap((l) => l.stages.flatMap((s) => s.agents));
  const allOpen = open.size === all.length;
  const toggle = (id: AgentId) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2">Tap a step to see its one job, what it reads and returns, what it may never do, and where it runs.</p>
        <button type="button" onClick={() => setOpen(allOpen ? new Set() : new Set(all))} className="min-h-11 rounded-button px-2 font-semibold text-teal underline underline-offset-4 hover:text-teal-ink">
          {allOpen ? 'Close every step' : 'Open every step'}
        </button>
      </div>
      <div>
        <p className="text-secondary font-semibold text-ink-3">Where each step runs</p>
        <ul aria-label="Where each step runs" className="mt-1.5 flex flex-col gap-1.5">
          {(Object.keys(WHERE_LABEL) as Where[]).map((w) => (
            <li key={w} className="flex flex-wrap items-baseline gap-2 text-secondary text-ink-2">
              <WhereBadge where={w} />
              <span>{WHERE_DETAIL[w]}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {LANES.map((lane) => <LaneView key={lane.id} lane={lane} open={open} toggle={toggle} status={lane.id === 'ask' ? status : undefined} />)}
      </div>
    </div>
  );
}
