// "Measured": the device-side numbers from the last eval run (docs/eval-results.json), with the
// date, the commit, the command to run it again and a link to every failing case.
import { ExternalLink } from 'lucide-react';
import { formatDate } from '../../lib/format';
import { FAILING_CASES_URL, MEASURED, type Figure, type Measured as MeasuredData } from './evalNumbers';

const COMMIT_URL = 'https://github.com/Vidur-2007/CareVault/commit/';

function value(f: Figure): { big: string; small?: string } {
  const v = f.value;
  if ('count' in v) return { big: String(v.count) };
  if ('n' in v) return { big: `${v.pct}%`, small: `${v.n} of ${v.of}` };
  return { big: `${v.pct}%` };
}

export function Measured({ data = MEASURED }: { data?: MeasuredData }) {
  return (
    <div className="flex flex-col gap-5">
      <p className="text-ink-2">
        From the last run of CareVault’s evaluation, on {formatDate(data.date)} at commit{' '}
        <a href={`${COMMIT_URL}${data.commit}`} target="_blank" rel="noreferrer" className="font-mono font-semibold text-teal-ink underline underline-offset-2">{data.commit}</a>.
        The test sets are made up for the evaluation, with no real patient data, and no AI model is called: these numbers measure the checks that run on the device.
      </p>
      {data.groups.map((g) => (
        <section key={g.id} aria-labelledby={`measured-${g.id}`}>
          <h3 id={`measured-${g.id}`} className="font-sans text-card-sm font-semibold">{g.title}</h3>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {g.figures.map((f) => {
              const v = value(f);
              return (
                <li key={f.id} data-figure={f.id} className="rounded-panel bg-grey-tint p-4">
                  <p className="font-heading text-[length:calc(28px*var(--text-scale))] font-bold leading-tight text-ink tabular-nums">
                    {v.big}
                    {v.small && <span className="ml-2 font-sans text-secondary font-semibold text-ink-2">{v.small}</span>}
                  </p>
                  <p className="mt-1 font-semibold text-ink">{f.label}</p>
                  <p className="mt-0.5 text-secondary text-ink-2">{f.detail}</p>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="flex flex-col gap-2">
        <p className="font-semibold text-ink">Run it yourself</p>
        <p className="rounded-panel bg-surface-muted px-3 py-2 font-mono text-secondary text-ink [overflow-wrap:anywhere]"><code>{data.command}</code></p>
        <a href={FAILING_CASES_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 self-start font-semibold text-teal underline underline-offset-4 hover:text-teal-ink">
          See every failing case
          <ExternalLink aria-hidden className="size-4" />
          <span className="sr-only">(opens GitHub)</span>
        </a>
      </div>
    </div>
  );
}
