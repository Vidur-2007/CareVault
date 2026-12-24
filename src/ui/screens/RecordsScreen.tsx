// Records, UI spec 4.3: one search field with filters, "Matched:" labels, Grid and Timeline views
// (undated records in a final "Date not known" group), and the way to add a record. "?needs=check",
// "?needs=date" or "?needs=filing" (from the Visit brief) shows only the records that need it.
import { BookOpen, FolderOpen, Grid2x2, List, Plus, Search, SlidersHorizontal, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import type { RecordHit } from '../../contract/types';
import { Button } from '../components/Button';
import { DocumentCard } from '../components/DocumentCard';
import { DocumentThumbnail } from '../components/DocumentThumbnail';
import { EmptyState } from '../components/EmptyState';
import { ErrorPanel } from '../components/ErrorPanel';
import { Field } from '../components/Field';
import { SegmentedControl } from '../components/SegmentedControl';
import { Skeleton, SkeletonList } from '../components/Skeleton';
import { TimelineItem } from '../components/TimelineItem';
import { useProfile } from '../hooks/useContexts';
import { useIsDesktop } from '../hooks/useMediaQuery';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { cx } from '../lib/cx';
import { formatDate, formatShortDate } from '../lib/format';
import { KIND_LABEL, KIND_PLURAL, sourceLabel, sourceShort } from '../lib/labels';
import { cameFromBrief, isRecordNeed, RECORD_NEED_TEXT, recordsNeeding } from './passport/completeness';
import {
  facilitiesOf, filtersActive, groupByMonth, kindCounts, matchedText, NO_FILTERS, toQuery, UNDATED_KEY,
} from './records/recordsText';
import type { Filters } from './records/recordsText';

type View = 'grid' | 'timeline';
const VIEW_KEY = 'cv.recordsView';

function readView(): View {
  try {
    return globalThis.localStorage?.getItem(VIEW_KEY) === 'timeline' ? 'timeline' : 'grid';
  } catch {
    return 'grid';
  }
}

function storeView(view: View) {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, view);
  } catch {
    // remembered for this visit only
  }
}

function Chip({ pressed, onClick, children, tone = 'teal' }: { pressed: boolean; onClick: () => void; children: ReactNode; tone?: 'teal' | 'amber' }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-secondary font-semibold transition-colors',
        pressed
          ? tone === 'amber' ? 'border-amber-ink/50 bg-amber-tint text-amber-ink' : 'border-teal bg-teal-tint text-teal-ink'
          : 'border-line-strong bg-surface text-ink-2 hover:border-ink-3',
      )}
    >
      {children}
    </button>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const without = (params: URLSearchParams, key: string) => {
  const next = new URLSearchParams(params);
  next.delete(key);
  return next;
};

export function RecordsScreen() {
  useDocumentTitle('Records');
  const { profile, prescribers } = useProfile();
  const pid = profile!.id;
  const desktop = useIsDesktop();
  // A search in the address (?q=) is put in the box and taken out of the address, so the browser's
  // history does not keep what was searched for.
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(() => params.get('q') ?? '');
  useEffect(() => {
    if (params.has('q')) setParams((p) => without(p, 'q'), { replace: true });
  }, [params, setParams]);
  // "?needs=" names an action only, never a medical detail, so it can stay in the address.
  const need = params.get('needs');
  const needing = isRecordNeed(need) ? need : null;
  const { state } = useLocation();
  const [filters, setFilters] = useState<Filters>(() => ({ ...NO_FILTERS, text }));
  const [view, setView] = useState<View>(readView);
  const [moreOpen, setMoreOpen] = useState(false);
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((f) => ({ ...f, [key]: value }));

  // The search runs 250 ms after typing stops.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.text === text ? f : { ...f, text })), 250);
    return () => clearTimeout(t);
  }, [text]);

  const query = useMemo(() => toQuery(filters), [filters]);
  const all = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const found = useServiceQuery((s) => s.records.search(pid, query), [pid, query]);
  const attention = useServiceQuery((s) => s.attention.list(pid), [pid], { enabled: needing === 'check' });
  const labs = useServiceQuery((s) => s.labs.list(pid), [pid], { enabled: needing === 'check' });
  const star = useServiceAction((s, id: string, on: boolean) => s.documents.update(id, { starred: on }));
  const [starring, setStarring] = useState<string | null>(null);

  const docs = useMemo(() => all.data ?? [], [all.data]);
  const counts = useMemo(() => kindCounts(docs), [docs]);
  const facilities = useMemo(() => facilitiesOf(docs), [docs]);
  // Only the records, of this profile and not waiting for an owner, that need the action.
  const needIds = needing ? recordsNeeding(needing, { documents: docs.filter((d) => !d.ownerPending), attention: attention.data ?? [], labs: labs.data ?? [] }) : null;
  const hits = (found.data ?? []).filter((h) => !needIds || needIds.has(h.document.id));
  const needLoading = needing === 'check' && (attention.loading || labs.loading);
  const needError = needing === 'check' ? attention.error ?? labs.error : null;
  const unowned = docs.filter((d) => d.ownerPending);
  const active = filtersActive({ ...filters, text });
  const moreCount = [filters.kind, filters.starredOnly, filters.prescriberId, filters.facility, filters.from, filters.to].filter(Boolean).length;

  const toggleStar = async (hit: RecordHit, on: boolean) => {
    setStarring(hit.document.id);
    await star.run(hit.document.id, on);
    setStarring(null);
  };

  const clear = () => {
    setText('');
    setFilters(NO_FILTERS);
  };

  const header = (
    <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div className="md:max-w-[640px]">
        <h1 className="section-title">Records</h1>
        <p className="mt-2 text-ink-2">Prescriptions, reports and tests.</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 md:flex-row-reverse">
        <Button to="/records/add" icon={<Plus aria-hidden className="size-5" />}>
          Add a record
        </Button>
        <Link to="/records/glossary" className="inline-flex min-h-11 items-center gap-2 text-secondary font-semibold text-teal underline-offset-4 hover:underline">
          <BookOpen aria-hidden className="size-[18px]" />Glossary of terms
        </Link>
      </div>
    </header>
  );

  if (all.loading) {
    return (
      <div className="page-gutter py-6 md:py-9">
        {header}
        <div className="mt-8">
          <SkeletonList count={3} label="Loading records" />
        </div>
      </div>
    );
  }

  if (all.error) {
    return (
      <div className="page-gutter py-6 md:py-9">
        {header}
        <ErrorPanel className="mt-8" title="Records could not be loaded" message={all.error.message} onRetry={all.reload} />
      </div>
    );
  }

  if (docs.length === 0) {
    return (
      <div className="page-gutter py-6 md:py-9">
        {header}
        <EmptyState
          className="mt-8"
          icon={<FolderOpen />}
          title="No records yet"
          action={
            <Button to="/records/add" icon={<Plus aria-hidden className="size-5" />}>
              Add the first record
            </Button>
          }
        >
          A photo or PDF of a prescription, report or test.
        </EmptyState>
      </div>
    );
  }

  const timeline = groupByMonth(hits, (h) => h.document);

  return (
    <div className="page-gutter py-6 md:py-9">
      {header}

      {unowned.length > 0 && (
        <section className="mt-8 border-l-4 border-red-line pl-4" aria-labelledby="unowned-title">
          <h2 id="unowned-title" className="font-sans text-card-sm font-semibold">Whose record is this?</h2>
          <p className="mt-1 text-ink-2">Answer before {unowned.length === 1 ? 'it is' : 'they are'} used or searched.</p>
          <ul aria-label="Records waiting for an owner" className="mt-3 flex flex-col gap-2">
            {unowned.map((d) => (
              <li key={d.id}>
                <Link to={`/records/${d.id}`} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 rounded-panel bg-surface px-4 py-2 hover:underline">
                  <span className="font-semibold text-ink [overflow-wrap:anywhere]">{d.title}</span>
                  <span className="text-secondary text-ink-2">{d.patientNameRead ? `The name on it: ${d.patientNameRead}` : 'No name on it'}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div role="search" className="mt-5 grid items-center gap-3 md:mt-7 wide:grid-cols-[minmax(0,1fr)_auto] wide:gap-x-4" aria-label="Search and filters">
        <div className="relative">
          <label htmlFor="records-search" className="sr-only">
            Search by test, doctor, hospital or medicine
          </label>
          <Search aria-hidden className="pointer-events-none absolute bottom-3.5 left-4 size-5 text-ink-3" />
          <input
            id="records-search"
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={desktop ? 'Search by test, doctor, hospital or medicine' : 'Search records'}
            autoComplete="off"
            className="min-h-12 w-full rounded-button border border-line-strong bg-surface py-2 pl-12 pr-4 text-ink shadow-card placeholder:text-ink-3 focus-visible:border-teal focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/15"
          />
        </div>
        <div className="col-span-full flex items-center gap-3 text-secondary wide:row-start-2">
          <p className="font-medium text-ink-2">
            {found.loading ? 'Searching…' : active ? `${plural(hits.length, 'record matches', 'records match')}` : plural(hits.length, 'record', 'records')}
          </p>
          {active && <Button variant="quiet" size="sm" onClick={clear}>Clear</Button>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 max-[400px]:[&_svg]:hidden max-[400px]:[&_button]:px-2.5 wide:col-start-2 wide:row-start-1 wide:gap-4">
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-controls="records-more-filters"
            onClick={() => setMoreOpen((o) => !o)}
            className="inline-flex min-h-12 items-center gap-2 rounded-button border border-line-strong/70 bg-surface px-3 text-secondary font-semibold text-ink-2 shadow-card hover:border-teal aria-expanded:border-teal aria-expanded:bg-teal-tint"
          >
            <SlidersHorizontal aria-hidden className="size-4" />
            {moreOpen ? 'Hide filters' : 'Filter and sort'}
            {moreCount > 0 && <span className="rounded-full bg-ink px-2 text-min text-white">{moreCount}</span>}
          </button>
          <SegmentedControl
            label="View"
            value={view}
            onChange={(v) => {
              setView(v);
              storeView(v);
            }}
            options={[
              { value: 'grid', label: 'Grid', icon: <Grid2x2 aria-hidden className="size-4" /> },
              { value: 'timeline', label: 'Timeline', icon: <List aria-hidden className="size-4" /> },
            ]}
          />
        </div>
        <div id="records-more-filters" className={cx(moreOpen ? 'flex' : 'hidden', 'col-span-full flex-col gap-4 rounded-panel border border-line bg-surface p-4')}>
          <div role="group" aria-label="Type of record" className="flex flex-wrap gap-2">
            <Chip pressed={filters.kind === null} onClick={() => set('kind', null)}>
              All <span className="rounded-full bg-grey-tint px-2 text-min text-ink-2">{docs.length}</span>
            </Chip>
            {counts.map(({ kind, count }) => (
              <Chip key={kind} pressed={filters.kind === kind} onClick={() => set('kind', filters.kind === kind ? null : kind)}>
                {KIND_PLURAL[kind]} <span className="rounded-full bg-grey-tint px-2 text-min text-ink-2">{count}</span>
              </Chip>
            ))}
            <Chip tone="amber" pressed={filters.starredOnly} onClick={() => set('starredOnly', !filters.starredOnly)}>
              <Star aria-hidden className={cx('size-4', filters.starredOnly && 'fill-amber-ink')} />
              Starred
            </Chip>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            as="select"
            label="Doctor"
            value={filters.prescriberId}
            onChange={(e) => set('prescriberId', e.target.value)}
            options={[{ value: '', label: 'Any doctor' }, ...prescribers.map((p) => ({ value: p.id, label: p.specialty ? `${p.name}, ${p.specialty}` : p.name }))]}
          />
          <Field
            as="select"
            label="Hospital or lab"
            value={filters.facility}
            onChange={(e) => set('facility', e.target.value)}
            options={[{ value: '', label: 'Any hospital or lab' }, ...facilities.map((f) => ({ value: f, label: f }))]}
          />
          <Field type="date" label="From" value={filters.from} max={filters.to || undefined} onChange={(e) => set('from', e.target.value)} />
          <Field type="date" label="To" value={filters.to} min={filters.from || undefined} onChange={(e) => set('to', e.target.value)} />
        </div>
          <SegmentedControl
            label="Sort"
            value={filters.sort}
            onChange={(v) => set('sort', v)}
            options={[
              { value: 'newest', label: 'Newest first' },
              { value: 'oldest', label: 'Oldest first' },
            ]}
          />
        </div>
        {(filters.from || filters.to) && <p className="text-secondary text-ink-3">Records with no date are hidden while a date range is set.</p>}
      </div>

      {needing && (
        <section aria-labelledby="needs-title" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-panel border border-line bg-surface px-4 py-3">
          <h2 id="needs-title" className="font-sans text-body font-semibold text-ink">{`Only the records that need ${RECORD_NEED_TEXT[needing]}`}</h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {cameFromBrief(state) && <Link to="/passport/visit-brief" className="inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">Back to the visit brief</Link>}
            <Button variant="secondary" size="sm" onClick={() => setParams((p) => without(p, 'needs'))}>Show all records</Button>
          </div>
        </section>
      )}

      <p aria-live="polite" className="sr-only">
        {found.loading ? 'Searching' : `${plural(hits.length, 'record', 'records')} shown`}
      </p>

      <div className="mt-4">
        {found.loading || needLoading ? (
          <Skeleton className="h-40 w-full rounded-card" />
        ) : found.error ? (
          <ErrorPanel title="The search could not be run" message={found.error.message} onRetry={found.reload} />
        ) : needError ? (
          <ErrorPanel title="The records to check could not be found" message={needError.message} onRetry={() => { attention.reload(); labs.reload(); }} />
        ) : hits.length === 0 && needing && !active ? (
          <EmptyState icon={<Search />} title={`No record needs ${RECORD_NEED_TEXT[needing]} now`}>
            Show all records to see the rest.
          </EmptyState>
        ) : hits.length === 0 ? (
          <EmptyState
            icon={<Search />}
            title="No records match"
            action={active ? <Button variant="secondary" onClick={clear}>Clear the search and filters</Button> : undefined}
          >
            Try one word, or fewer filters.
          </EmptyState>
        ) : view === 'grid' ? (
          <>
          {/* The cards' titles are h3: this keeps the heading order (v1 finding). */}
          <h2 className="sr-only">{hits.length === 1 ? '1 record' : `${hits.length} records`}</h2>
          <ul aria-label="Records" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 md:gap-5">
            {hits.map((hit) => (
              <li key={hit.document.id} className="flex min-w-0 *:min-w-0">
                <DocumentCard
                  className="w-full"
                  document={hit.document}
                  thumbnail={<DocumentThumbnail document={hit.document} />}
                  note={active ? matchedText(hit.matchedOn) : null}
                  onToggleStar={(on) => void toggleStar(hit, on)}
                  starPending={starring === hit.document.id}
                />
              </li>
            ))}
          </ul>
          </>
        ) : (
          <div aria-label="Records by month" role="region" className="flex flex-col gap-8">
            {timeline.map((group) => (
              <section key={group.key} aria-labelledby={`month-${group.key}`}>
                <h2 id={`month-${group.key}`} className="mb-4 text-card-sm md:text-card">
                  {group.label}
                </h2>
                <ol>
                  {group.items.map((hit, i) => {
                    const d = hit.document;
                    return (
                      <TimelineItem
                        key={d.id}
                        date={group.key === UNDATED_KEY ? `Added ${formatShortDate(d.addedAt)} ${sourceShort(d)}` : formatDate(d.clinicalDate!)}
                        title={d.title}
                        type={d.kind}
                        to={`/records/${d.id}`}
                        detail={[
                          KIND_LABEL[d.kind],
                          sourceLabel(d),
                          d.state === 'pending_review' ? 'not added yet' : null,
                          d.starred ? 'starred' : null,
                          active ? matchedText(hit.matchedOn) : null,
                        ].filter(Boolean).join(' · ')}
                        last={i === group.items.length - 1}
                      />
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
