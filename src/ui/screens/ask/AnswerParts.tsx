// Parts of an Ask answer shared by the device's own answer and the assistant's: the library cards
// and the lab values, each with where it came from.
import { BookOpen, ChevronRight, FlaskConical } from 'lucide-react';
import { Link } from 'react-router';
import { labResultText } from '../../../contract/askLabs';
import type { AskAnswer } from '../../../contract/types';
import { formatDate } from '../../lib/format';

export const resultLink = 'flex min-h-11 items-center justify-between gap-3 rounded-panel border border-line bg-surface px-4 py-3 transition-colors hover:border-teal hover:bg-teal-tint/40';

// What a test is, from the bundled library, each card with its source. A link opens the exact
// page in a new tab with no referrer, so nothing about the question or the person goes with it.
export function LibraryCards({ cards, separate }: { cards: NonNullable<AskAnswer['library']>['cards']; separate: boolean }) {
  return (
    <section aria-label="General information" className={separate ? 'border-t border-line pt-4' : undefined}>
      {separate && <h2 className="font-sans font-semibold text-ink-2">About the test, in general</h2>}
      <div className="mt-2 flex flex-col gap-3">
        {cards.map((c) => (
          <article key={c.id} aria-labelledby={`card-${c.id}`} className="rounded-panel border border-line bg-surface px-4 py-3">
            <h3 id={`card-${c.id}`} className="flex items-center gap-2 font-semibold text-ink">
              <BookOpen aria-hidden className="size-5 shrink-0 text-ink-3" />
              {c.title}
            </h3>
            {c.summary.map((p) => <p key={p} className="mt-2 text-ink">{p}</p>)}
            <p className="mt-3 text-secondary text-ink-3">
              Source:{' '}
              {c.sources.map((src, i) => (
                <span key={src.url}>
                  {i > 0 && ', '}
                  <a href={src.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="font-semibold text-teal-ink underline underline-offset-2">
                    {src.name}{c.sources.length > 1 ? ` (${i + 1})` : ''}
                  </a>
                </span>
              ))}
              . {c.reviewed ? 'Checked by a clinician.' : 'Written for CareVault from this source, not yet checked by a clinician.'} General information, not medical advice.
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

// Each checked value with its date and where it came from. A value with no report says so; values
// not checked yet are only counted in the text above, never listed.
export function LabValues({ values }: { values: NonNullable<AskAnswer['labs']> }) {
  if (values.results.length === 0) return null;
  return (
    <ul aria-label={`${values.analyte} results`} className="mt-2 flex flex-col gap-2">
      {values.results.map((r) => {
        const body = (
          <span className="flex min-w-0 items-start gap-3">
            <FlaskConical aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
            <span className="min-w-0">
              <span className="block font-semibold text-ink">{values.analyte} {labResultText(r)}</span>
              <span className="block text-secondary text-ink-2">{r.takenOn ? formatDate(r.takenOn) : 'Date not known'}</span>
              <span className="block text-secondary text-ink-3">{r.documentId ? `From ${r.documentTitle ?? 'the report'}` : 'Typed in, no report attached'}</span>
            </span>
          </span>
        );
        return (
          <li key={r.id}>
            {r.documentId ? (
              <Link to={`/records/${r.documentId}`} className={resultLink}>
                {body}
                <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
              </Link>
            ) : (
              <div className="rounded-panel border border-line bg-surface px-4 py-3">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
