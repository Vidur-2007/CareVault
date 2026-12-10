// Medical journey (/passport/journey): records, medicine changes, results typed in from paper
// reports, saved passports and the next visit in one chronology, newest first, by month. Filters
// by kind. Anything without a known date is listed apart with the reason.
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ErrorPanel } from '../components/ErrorPanel';
import { Pill } from '../components/Pill';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { cx } from '../lib/cx';
import { formatDate } from '../lib/format';
import { buildJourney, type JourneyItem, type JourneyKind } from './insights/journey';

const KINDS: { kind: JourneyKind; label: string; tone: 'grey' | 'blue' | 'teal' | 'amber' }[] = [
  { kind: 'record', label: 'Records', tone: 'grey' },
  { kind: 'medicine', label: 'Medicine changes', tone: 'blue' },
  { kind: 'result', label: 'Typed-in results', tone: 'teal' },
  { kind: 'passport', label: 'Passports', tone: 'amber' },
  { kind: 'visit', label: 'Visits', tone: 'teal' },
];
const TAG: Record<JourneyKind, string> = { record: 'Record', medicine: 'Medicine', result: 'Result', passport: 'Passport', visit: 'Visit' };

export function JourneyScreen() {
  useDocumentTitle('Medical journey');
  const { profile, prescribers } = useProfile();
  const pid = profile!.id;
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const events = useServiceQuery((s) => s.routine.profileHistory(pid), [pid]);
  const labs = useServiceQuery((s) => s.labs.list(pid), [pid]);
  const snapshots = useServiceQuery((s) => s.passport.snapshots(pid), [pid]);
  const visit = useServiceQuery((s) => s.visits.next(pid), [pid]);
  const [shown, setShown] = useState<Set<JourneyKind>>(new Set(KINDS.map((k) => k.kind)));

  const loading = documents.loading || events.loading || labs.loading || snapshots.loading || visit.loading;
  const error = documents.error ?? events.error ?? labs.error ?? snapshots.error ?? visit.error;
  const journey = loading || error ? null : buildJourney({
    documents: documents.data ?? [], events: events.data ?? [], labs: labs.data ?? [], snapshots: snapshots.data ?? [], visit: visit.data ?? null, prescribers,
  });
  const keep = (items: JourneyItem[]) => items.filter((x) => shown.has(x.kind));
  const toggle = (kind: JourneyKind) => setShown((s) => {
    const next = new Set(s);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    return next;
  });

  return (
    <div className="page-gutter py-6 md:py-12">
      <Link to="/passport" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Passport
      </Link>
      <h1 className="mt-2 text-page-sm md:text-page">Medical journey</h1>
      <p className="mt-3 max-w-2xl text-ink-2">Everything recorded for {profile!.name.split(' ')[0]}, newest first. Dates are those on the documents, or the day a change was recorded.</p>

      <div role="group" aria-label="Show" className="mt-6 flex flex-wrap gap-2">
        {KINDS.map((k) => (
          <button key={k.kind} type="button" aria-pressed={shown.has(k.kind)} onClick={() => toggle(k.kind)}
            className={cx('inline-flex min-h-11 items-center rounded-full border px-4 text-secondary font-semibold',
              shown.has(k.kind) ? 'border-teal bg-teal-tint text-teal-ink' : 'border-line-strong bg-surface text-ink-2')}>
            {k.label}
          </button>
        ))}
      </div>

      <div className="mt-8 max-w-3xl">
        {loading ? <SkeletonList count={3} label="Loading the journey" /> : error ? (
          <ErrorPanel title="The journey could not be loaded" message={error.message} onRetry={() => { documents.reload(); events.reload(); }} />
        ) : (
          <>
            {journey!.months.map((m) => {
              const items = keep(m.items);
              if (!items.length) return null;
              return (
                <section key={m.key} aria-labelledby={`month-${m.key}`} className="mb-8">
                  <h2 id={`month-${m.key}`} className="mb-3 text-card-sm md:text-card">{m.label}</h2>
                  <ItemList items={items} />
                </section>
              );
            })}
            {keep(journey!.undated).length > 0 && (
              <section aria-labelledby="month-undated" className="mb-8">
                <h2 id="month-undated" className="mb-1 text-card-sm md:text-card">Date not known</h2>
                <p className="mb-3 text-ink-2">These have no date on them, so they are not placed in time.</p>
                <ItemList items={keep(journey!.undated)} />
              </section>
            )}
            {journey!.months.every((m) => keep(m.items).length === 0) && keep(journey!.undated).length === 0 && (
              <p className="text-ink-2">Nothing to show. Choose what to show above.</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ItemList({ items }: { items: JourneyItem[] }) {
  const tone = (k: JourneyKind) => KINDS.find((x) => x.kind === k)!.tone;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((x) => {
        const body = (
          <>
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <Pill tone={tone(x.kind)}>{TAG[x.kind]}</Pill>
                <span className="font-semibold text-ink">{x.title}</span>
              </span>
              {x.detail && <span className="text-secondary text-ink-2">{x.detail}</span>}
            </span>
            <span className="flex shrink-0 items-center gap-2 text-secondary text-ink-3">
              {x.date ? formatDate(x.date) : null}
              {x.to && <ChevronRight aria-hidden className="size-5" />}
            </span>
          </>
        );
        return (
          <li key={x.id}>
            {x.to ? (
              <Link to={x.to} className="flex min-h-11 items-center justify-between gap-3 rounded-panel border border-line bg-surface px-4 py-3 hover:border-teal">{body}</Link>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-panel border border-line bg-surface px-4 py-3">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
