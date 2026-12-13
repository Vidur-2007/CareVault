// Home, UI spec 4.2. Name, blood group and allergies first; then "Needs attention" (four kinds only,
// one action each, nothing when empty), adding and finding a record, the newest records, and beside
// them the passport summary and the next visit. A profile with nothing in it yet gets two buttons.
// No medicine status question and no prescription review ever appear here.
import { ArrowRight, CalendarDays, ChevronRight, Mail, Search } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { AttentionItem } from '../../contract/types';
import { Button } from '../components/Button';
import { DocumentCard } from '../components/DocumentCard';
import { ErrorPanel } from '../components/ErrorPanel';
import { Pill } from '../components/Pill';
import { Skeleton, SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { cx } from '../lib/cx';
import { ageFrom, formatTime, formatWeekdayDate } from '../lib/format';
import { useGmailConnected } from '../lib/gmailSession';
import { isSampleProfile } from '../lib/today';
import { AssignDialog } from './home/AssignDialog';
import { allergyLine, ATTENTION_PILL, attentionAction, backupDue, homeItems, profileLine, takenLine, waitingLine } from './home/homeText';

const h2 = 'font-sans text-card-sm font-semibold';
const textLink = 'inline-flex min-h-11 items-center gap-1 font-semibold text-teal underline-offset-4 hover:text-teal-ink hover:underline';

export function HomeScreen() {
  useDocumentTitle('Home');
  const { profile, prescribers, today } = useProfile();
  const p = profile!;
  const pid = p.id;
  const live = useServiceQuery((s) => s.passport.live(pid), [pid]);
  const visit = useServiceQuery((s) => s.visits.next(pid), [pid]);
  const attention = useServiceQuery((s) => s.attention.list(pid), [pid]);
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const settings = useServiceQuery((s) => s.settings.get(), []);
  const gmail = useGmailConnected();
  const [assigning, setAssigning] = useState<AttentionItem | null>(null);
  const age = ageFrom(p.birthYear, today);

  const items = homeItems(attention.data ?? []);
  const recent = [...(documents.data ?? [])].sort((a, b) => b.addedAt.localeCompare(a.addedAt)).slice(0, 3);
  const v = visit.data ?? null;
  const fresh = !documents.loading && !documents.error && documents.data?.length === 0
    && !!live.data && live.data.currentMedicines.length === 0 && live.data.unconfirmed.length === 0;
  const unsaved = !settings.data || isSampleProfile(p.id) ? 0 : backupDue(documents.data ?? [], settings.data.lastBackupAt);
  const doctor = v ? prescribers.find((x) => x.id === v.prescriberId) : undefined;
  const allergies = live.data?.allergies;

  return (
    <div className="page-gutter py-6 md:py-12">
      <header>
        <h1 className="text-page-sm md:text-page">{p.name}</h1>
        <p className="mt-1 text-[18px] text-ink-2">{profileLine(p, age)}</p>
        <p aria-label="Blood group and allergies" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-ink">
          <span><span className="text-ink-3">Blood group </span><span className="font-semibold">{p.bloodGroup || 'not recorded'}</span></span>
          {allergies && <span className={cx('font-semibold', allergies.state === 'listed' ? 'text-red-ink' : 'text-ink')}>{allergyLine(allergies)}</span>}
        </p>
      </header>

      {gmail && (
        <p className="mt-4 flex flex-wrap items-center gap-2 text-ink-2">
          <Mail aria-hidden className="size-5 text-ink-3" />
          <span>Gmail connected for this session ·</span>
          <Link to="/records/add?from=gmail" className="font-semibold text-teal underline underline-offset-2">Check for new reports</Link>
        </p>
      )}

      <div className="mt-8 grid gap-10 wide:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] wide:gap-12">
        <div className="flex min-w-0 flex-col gap-10">
          {attention.error ? (
            <ErrorPanel title="What needs attention could not be loaded" message={attention.error.message} onRetry={attention.reload} />
          ) : attention.loading ? (
            <SkeletonList count={1} label="Loading what needs attention" />
          ) : items.length > 0 ? (
            <section aria-labelledby="attention-title">
              <h2 id="attention-title" className={h2}>Needs attention</h2>
              <ul className="mt-2 flex flex-col divide-y divide-line border-y border-line">
                {items.map((item) => {
                  const action = attentionAction(item, p);
                  return (
                    <li key={item.id}>
                      <article aria-labelledby={`att-${item.id}`} className={cx('py-4', item.kind === 'possible_duplicate_ingredient' && 'border-l-4 border-red-line pl-4')}>
                        <Pill spec={ATTENTION_PILL[item.kind]} />
                        <h3 id={`att-${item.id}`} className="mt-2 font-sans text-[18px] font-semibold">{item.title}</h3>
                        <p className="mt-1 text-ink-2">{item.body}</p>
                        {'to' in action ? (
                          <Button size="sm" className="mt-3" to={action.to}>{action.label}</Button>
                        ) : (
                          <Button size="sm" className="mt-3" onClick={() => setAssigning(item)}>{action.label}</Button>
                        )}
                      </article>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {fresh && (
            <section aria-labelledby="first-title">
              <h2 id="first-title" className={h2}>Nothing here yet</h2>
              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <Button to="/records/add">Add the first record</Button>
                <Button to="/passport" variant="secondary">Type the medicines in</Button>
              </div>
            </section>
          )}

          {unsaved > 0 && (
            <section aria-labelledby="backup-due-title" className="flex flex-wrap items-center justify-between gap-3 border-y border-line py-4">
              <div>
                <h2 id="backup-due-title" className={h2}>Save a backup</h2>
                <p className="text-ink-2">{settings.data!.lastBackupAt ? `${unsaved} records added since the last one.` : `${unsaved} records are only on this device.`}</p>
              </div>
              <Button variant="secondary" to="/settings#backup">Make a backup</Button>
            </section>
          )}

          <section aria-labelledby="add-title" className={fresh ? 'hidden' : 'flex flex-col gap-4'}>
            <h2 id="add-title" className="sr-only">Add or find a record</h2>
            <div className="flex flex-wrap gap-2">
              <Button to="/records/add">Add a record</Button>
              <Button variant="secondary" to="/records/add?from=gmail" icon={<Mail aria-hidden className="size-5" />}>From Gmail</Button>
            </div>
            <FindBox />
          </section>

          <section aria-labelledby="recent-records-title" className={fresh ? 'hidden' : 'flex flex-col gap-3'}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="recent-records-title" className={h2}>Recently added</h2>
              <Link to="/records" className={textLink}>All records</Link>
            </div>
            {documents.loading ? (
              <SkeletonList count={2} lines={1} label="Loading recent records" />
            ) : documents.error ? (
              <ErrorPanel title="The records could not be loaded" message={documents.error.message} onRetry={documents.reload} />
            ) : recent.length === 0 ? (
              <p className="text-ink-2">No records yet.</p>
            ) : (
              <ul aria-label="Recently added records" className="grid gap-4 md:grid-cols-3">
                {recent.map((d) => <li key={d.id}><DocumentCard document={d} className="h-full" /></li>)}
              </ul>
            )}
          </section>
        </div>

        {/* On phones the passport and the next visit come first, as listed in UI spec 4.2. */}
        <aside aria-label="Passport and next visit" className="order-first flex min-w-0 flex-col gap-8 wide:order-none wide:border-l wide:border-line wide:pl-10">
          <section aria-labelledby="passport-card-title">
            <h2 id="passport-card-title" className={h2}>Passport</h2>
            {live.loading ? (
              <Skeleton className="mt-3 h-16 w-full" />
            ) : live.error ? (
              <ErrorPanel className="mt-3" title="The passport could not be loaded" message={live.error.message} onRetry={live.reload} />
            ) : live.data ? (
              <dl className="mt-1 flex flex-col gap-1 text-ink">
                <div>
                  <dt className="sr-only">Medicines</dt>
                  <dd>{takenLine(live.data.currentMedicines.length)}</dd>
                </div>
                {live.data.unconfirmed.length > 0 && (
                  <div>
                    <dt className="sr-only">Waiting for an answer</dt>
                    <dd>{waitingLine(live.data.unconfirmed.length)}: <span className="text-ink-2">{live.data.unconfirmed.map((u) => u.productName).join(', ')}</span></dd>
                  </div>
                )}
              </dl>
            ) : null}
            <Link to="/passport" className={textLink}>Open the passport<ChevronRight aria-hidden className="size-5" /></Link>
          </section>

          {v && (
            <section aria-labelledby="home-visit-title" className="border-t border-line pt-6">
              <p className="flex items-center gap-2 text-secondary font-semibold text-ink-3">
                <CalendarDays aria-hidden className="size-4" />
                Next visit
              </p>
              <h2 id="home-visit-title" className="mt-1 font-sans text-card-sm font-semibold">{formatWeekdayDate(v.at)}</h2>
              <p className="text-ink-2">{[doctor?.name, formatTime(v.at)].filter(Boolean).join(' · ')}</p>
              <Link to="/passport/visit-brief" className={textLink}>Prepare for the visit<ChevronRight aria-hidden className="size-5" /></Link>
            </section>
          )}
        </aside>
      </div>

      <AssignDialog key={assigning?.id ?? 'none'} item={assigning} onClose={() => setAssigning(null)} />
    </div>
  );
}

function FindBox() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(text.trim() ? `/records?q=${encodeURIComponent(text.trim())}` : '/records');
  };
  return (
    <form role="search" aria-label="Find a record" onSubmit={submit} className="flex max-w-xl gap-2">
      <span className="relative min-w-0 flex-1">
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
        <input
          type="search"
          aria-label="Find a record"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Find a test, doctor or hospital"
          autoComplete="off"
          className="min-h-12 w-full rounded-button border border-line-strong bg-surface pl-12 pr-4 text-[17px] text-ink placeholder:text-ink-3 focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30"
        />
      </span>
      <Button type="submit" variant="secondary" icon={<ArrowRight aria-hidden className="size-5" />}>Find</Button>
    </form>
  );
}
