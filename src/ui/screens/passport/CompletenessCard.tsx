// "Record completeness" on the Passport: what has been recorded, as plain yes/no checks with a
// link to fix each gap. It measures the record, never the patient's health.
import { Check, CircleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { completenessSummary, type CompletenessCheck } from './completeness';

export function CompletenessCard({ checks }: { checks: CompletenessCheck[] }) {
  const { done, total, percent } = completenessSummary(checks);
  return (
    <div>
      <p className="text-ink-2">{`${done} of ${total} complete (${percent}%)`}</p>
      <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-grey-tint">
        <div className="h-full rounded-full bg-ink-3" style={{ width: `${percent}%` }} />
      </div>
      <ul className="mt-4 flex flex-col gap-2">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2">
            {c.done ? <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" /> : <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-amber-ink" />}
            <span className="min-w-0">
              <span className="sr-only">{c.done ? 'Done: ' : 'Missing: '}</span>
              <span className={c.done ? 'text-ink-2' : 'font-semibold text-ink'}>{c.label}</span>
              {!c.done && (
                <span className="block text-secondary text-ink-2">
                  {c.detail}{' '}
                  <Link to={c.to} aria-label={`Fix: ${c.label}`} className="inline-flex min-h-11 min-w-11 items-center justify-center font-semibold text-teal underline underline-offset-4">Fix</Link>
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
