// "How this answer was found": the steps that ran for one answer (contract/agentTrace.ts), closed
// by default. Labels and counts only; nothing in it is sent or stored.
import { Ban, Check, ChevronRight, CircleAlert, Minus, Wrench } from 'lucide-react';
import { AGENT_LABEL, type TraceStep } from '../../../contract/agentTrace';

const OUTCOME = {
  passed: { icon: Check, label: 'Passed', tone: 'text-teal' },
  used: { icon: Wrench, label: 'Used', tone: 'text-teal' },
  skipped: { icon: Minus, label: 'Not needed', tone: 'text-ink-3' },
  stopped: { icon: Ban, label: 'Stopped here', tone: 'text-ink-2' },
  flagged: { icon: CircleAlert, label: 'Flagged', tone: 'text-amber-ink' },
} as const;

export function HowFound({ steps }: { steps: TraceStep[] }) {
  return (
    <details className="group rounded-panel border border-line px-4 py-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-secondary font-semibold text-ink-2">
        <ChevronRight aria-hidden className="size-4 group-open:rotate-90" />
        How this answer was found
      </summary>
      <ol aria-label="Steps that ran" className="mb-3 mt-1 flex flex-col gap-2">
        {steps.map((s, i) => {
          const o = OUTCOME[s.outcome];
          const Icon = o.icon;
          return (
            <li key={`${i}:${s.title}`} className="flex items-start gap-3">
              <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${o.tone}`} />
              <span className="min-w-0 text-secondary">
                <span className="font-semibold text-ink">{AGENT_LABEL[s.agent]} · {s.title}</span>
                <span className="sr-only"> ({o.label})</span>
                <span className="block text-ink-2">{s.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
