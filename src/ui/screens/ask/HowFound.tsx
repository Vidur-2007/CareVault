// "How this answer was found": the steps that ran for one answer (contract/agentTrace.ts), closed
// until asked for (open inside an answer's Details, which is closed itself) and live: a step still running shows as such, and each shows its time when known.
// Labels and counts only; nothing in it is sent or stored.
import { Ban, Check, ChevronRight, CircleAlert, Hourglass, LoaderCircle, Minus, Wrench } from 'lucide-react';
import { useState } from 'react';
import { AGENT_LABEL, type LiveStep, type TraceStep } from '../../../contract/agentTrace';
import { formatDuration } from '../../../contract/askRouter';

const OUTCOME = {
  passed: { icon: Check, label: 'Passed', tone: 'text-teal' },
  used: { icon: Wrench, label: 'Used', tone: 'text-teal' },
  skipped: { icon: Minus, label: 'Not needed', tone: 'text-ink-3' },
  stopped: { icon: Ban, label: 'Stopped here', tone: 'text-ink-2' },
  flagged: { icon: CircleAlert, label: 'Flagged', tone: 'text-amber-ink' },
} as const;

const STATUS = {
  pending: { icon: LoaderCircle, label: 'Running now', tone: 'text-teal motion-safe:animate-spin' },
  waiting: { icon: Hourglass, label: 'Waiting for you', tone: 'text-amber-ink' },
} as const;

export function HowFound({ steps, defaultOpen = false }: { steps: (TraceStep | LiveStep)[]; defaultOpen?: boolean }) {
  // Closed from the start unless it sits in Details; the family's choice stays for this answer.
  const [open, setOpen] = useState(defaultOpen);
  const running = steps.some((s) => 'status' in s && s.status !== 'done');
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="group rounded-panel border border-line px-4 py-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-secondary font-semibold text-ink-2">
        <ChevronRight aria-hidden className="size-4 group-open:rotate-90" />
        How this answer was found
      </summary>
      <ol aria-label="Steps that ran" aria-busy={running} className="mb-3 mt-1 flex flex-col gap-2">
        {steps.map((s, i) => {
          const status = 'status' in s && s.status !== 'done' ? STATUS[s.status] : null;
          const o = OUTCOME[s.outcome];
          const Icon = status?.icon ?? o.icon;
          const ms = 'ms' in s && typeof s.ms === 'number' ? s.ms : null;
          return (
            <li key={`${i}:${s.title}`} className="flex items-start gap-3">
              <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${status?.tone ?? o.tone}`} />
              <span className="min-w-0 text-secondary">
                <span className="font-semibold text-ink">{AGENT_LABEL[s.agent]} · {s.title}</span>
                {ms !== null && <span className="text-ink-3"> · {formatDuration(ms)}</span>}
                <span className="sr-only"> ({status?.label ?? o.label})</span>
                <span className="block text-ink-2">{s.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
