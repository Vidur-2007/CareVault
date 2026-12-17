// Home: what to give today and what needs doing. From the top: a small passport card with today's
// medicines by time (the week grid's data, for the device's date), adding a record, one short list
// of what needs an answer (one line and one action each), and the history, folded.
import { ChevronRight, Mail } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { SLOT_LABEL } from '../../contract/schedule';
import type { AttentionItem, RoutineMedicine } from '../../contract/types';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Dialog } from '../components/Dialog';
import { ErrorPanel } from '../components/ErrorPanel';
import { Fold } from '../components/Fold';
import { Pill } from '../components/Pill';
import { SkeletonList } from '../components/Skeleton';
import { amountOf } from '../components/weekGridText';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { unresolvedText } from '../lib/changes';
import { cx } from '../lib/cx';
import { formatDate, formatWeekdayDate } from '../lib/format';
import { openFoldFor } from '../lib/fold';
import { KIND_LABEL } from '../lib/labels';
import { deviceToday, isSampleProfile } from '../lib/today';
import { AssignDialog } from './home/AssignDialog';
import { attentionAction, backupDue, historyDate, homeItems, medicinesOn } from './home/homeText';
import { DuplicateCard } from './passport/DuplicateCard';
import { LegacyBatch } from './passport/MedicinesSection';
import { currentOrder, unconfirmedOf } from './passport/passportText';

const h2 = 'font-sans text-card-sm font-semibold';
const textLink = 'inline-flex min-h-11 shrink-0 items-center gap-1 font-semibold text-teal underline-offset-4 hover:text-teal-ink hover:underline';
const HISTORY_COUNT = 5;

export function HomeScreen() {
  useDocumentTitle('Home');
  const { profile, prescribers } = useProfile();
  const p = profile!;
  const pid = p.id;
  const routine = useServiceQuery((s) => s.routine.list(pid), [pid]);
  const totals = useServiceQuery((s) => s.routine.ingredientTotals(pid), [pid]);
  const live = useServiceQuery((s) => s.passport.live(pid), [pid]);
  const attention = useServiceQuery((s) => s.attention.list(pid), [pid]);
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const settings = useServiceQuery((s) => s.settings.get(), []);
  const [assigning, setAssigning] = useState<AttentionItem | null>(null);
  const [opened, setOpened] = useState<'duplicates' | 'legacy' | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);

  const meds = routine.data ?? [];
  const unconfirmed = unconfirmedOf(meds);
  const legacy = unconfirmed.filter((m) => m.legacyReviewPending);
  const asked = unconfirmed.filter((m) => !m.legacyReviewPending);
  const unresolved = live.data?.unresolved ?? [];
  const items = homeItems(attention.data ?? []);
  const unsaved = !settings.data || isSampleProfile(p.id) ? 0 : backupDue(documents.data ?? [], settings.data.lastBackupAt);
  const attentionLoading = attention.loading || routine.loading || live.loading;
  const attentionCount = items.length + asked.length + unresolved.length + (unsaved > 0 ? 1 : 0);
  const history = [...(documents.data ?? [])].sort((a, b) => b.addedAt.localeCompare(a.addedAt)).slice(0, HISTORY_COUNT);
  const answered = asked.find((m) => m.id === answering) ?? null;

  // "/#attention" (from the Passport) scrolls to the list once it is there.
  const { hash } = useLocation();
  useEffect(() => {
    if (attentionLoading || !hash) return;
    openFoldFor(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.({ block: 'start' });
  }, [attentionLoading, hash]);

  return (
    <div className="page-gutter flex flex-col gap-8 py-6 md:py-12">
      <TodayCard name={p.name} current={currentOrder(meds, null, prescribers)} loading={routine.loading} error={routine.error?.message ?? null} onRetry={routine.reload} />

      <div className="flex flex-wrap gap-2">
        <Button to="/records/add">Add a record</Button>
        <Button variant="secondary" to="/records/add?from=gmail" icon={<Mail aria-hidden className="size-5" />}>From Gmail</Button>
      </div>

      {attention.error ? (
        <ErrorPanel title="What needs attention could not be loaded" message={attention.error.message} onRetry={attention.reload} />
      ) : attentionLoading ? (
        <SkeletonList count={1} label="Loading what needs attention" />
      ) : attentionCount > 0 ? (
        <section id="attention" aria-labelledby="attention-title" className="scroll-mt-24">
          <h2 id="attention-title" className={h2}>Needs attention</h2>
          <ul aria-label="Needs attention" className="mt-2 flex flex-col divide-y divide-line border-y border-line">
            {items.map((item) => {
              const action = attentionAction(item, p);
              const alert = item.kind === 'possible_duplicate_ingredient';
              return (
                <Line key={item.id} text={item.title} alert={alert}>
                  {'to' in action ? (
                    <Link to={action.to} className={textLink}>{action.label}</Link>
                  ) : (
                    <button
                      type="button"
                      className={textLink}
                      onClick={() => (action.dialog === 'assign' ? setAssigning(item) : setOpened(action.dialog))}
                    >
                      {action.label}
                    </button>
                  )}
                </Line>
              );
            })}
            {asked.map((m) => (
              <Line key={m.id} text={`${m.productName}: use not confirmed`}>
                <button type="button" className={textLink} aria-label={`Answer for ${m.productName}`} onClick={() => setAnswering(m.id)}>Answer</button>
              </Line>
            ))}
            {unresolved.map((u, i) => (
              <Line key={`${u.documentId}-${i}`} text={`On a prescription, not settled: ${unresolvedText(u)}`}>
                <Link to={`/records/${u.documentId}`} className={textLink} aria-label={`Open the prescription: ${unresolvedText(u)}`}>Open</Link>
              </Line>
            ))}
            {unsaved > 0 && (
              <Line text={settings.data!.lastBackupAt ? `${unsaved} records added since the last backup` : `${unsaved} records are only on this device`}>
                <Link to="/settings#backup" className={textLink}>Make a backup</Link>
              </Line>
            )}
          </ul>
        </section>
      ) : null}

      <div className="border-t border-line">
        <Fold id="history" title="History">
          {documents.loading ? (
            <SkeletonList count={2} lines={1} label="Loading recent records" />
          ) : documents.error ? (
            <ErrorPanel title="The records could not be loaded" message={documents.error.message} onRetry={documents.reload} />
          ) : history.length === 0 ? (
            <p className="text-ink-2">No records yet.</p>
          ) : (
            <ul aria-label="Recent records" className="grid gap-3 md:grid-cols-2 wide:grid-cols-3">
              {history.map((d) => (
                <li key={d.id}>
                  <article className="relative flex h-full flex-col gap-2 rounded-card-sm border border-line bg-surface p-4">
                    <span><Pill tone="grey">{KIND_LABEL[d.kind]}</Pill></span>
                    <h3 className="font-sans text-[18px] font-semibold">
                      <Link to={`/records/${d.id}`} className="after:absolute after:inset-0 after:rounded-card-sm hover:underline">{d.title}</Link>
                    </h3>
                    <p className="text-secondary text-ink-3">{historyDate(d, formatDate)}</p>
                  </article>
                </li>
              ))}
            </ul>
          )}
          <Link to="/records" className={cx(textLink, 'mt-2')}>All records<ChevronRight aria-hidden className="size-5" /></Link>
        </Fold>
      </div>

      <AssignDialog key={assigning?.id ?? 'none'} item={assigning} onClose={() => setAssigning(null)} />
      <Dialog open={opened === 'duplicates'} onClose={() => setOpened(null)} title="Possible duplicate ingredients" size="lg">
        <div className="flex flex-col gap-4">
          {(totals.data ?? []).map((t) => <DuplicateCard key={t.ingredient} total={t} medicines={meds} />)}
        </div>
      </Dialog>
      <Dialog open={opened === 'legacy' && legacy.length > 0} onClose={() => setOpened(null)} title="Medicines from the earlier version" size="lg">
        {legacy.length > 0 && <LegacyBatch profile={p} entries={legacy} />}
      </Dialog>
      <AnswerDialog medicine={answered} onClose={() => setAnswering(null)} />
    </div>
  );
}

/** One line of "Needs attention": what it is, and its one action. */
function Line({ text, alert = false, children }: { text: string; alert?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-4 py-1.5">
      <span className={cx('min-w-0 [overflow-wrap:anywhere]', alert ? 'font-semibold text-red-ink' : 'text-ink')}>{text}</span>
      {children}
    </li>
  );
}

/** The passport, cut down to the name and what is taken today. */
function TodayCard({ name, current, loading, error, onRetry }: { name: string; current: RoutineMedicine[]; loading: boolean; error: string | null; onRetry: () => void }) {
  const today = deviceToday();
  const { slots, asNeeded, unset } = medicinesOn(current, today);
  const medicineLink = (m: RoutineMedicine, hash = '') => (
    <Link key={m.id} to={`/passport/medicines/${m.id}${hash}`} className="inline-flex min-h-8 items-center text-ink hover:underline">
      <span className="font-semibold">{m.productName}</span>
      {amountOf(m.instruction) && <span className="text-ink-3">&nbsp;· {amountOf(m.instruction)}</span>}
    </Link>
  );
  return (
    <Card as="section" aria-labelledby="today-title" aria-describedby="today-date">
      <h1 className="text-page-sm md:text-page">{name}</h1>
      <h2 id="today-title" className="mt-1 font-sans font-semibold text-ink-2">{"Today's medicines"}</h2>
      <p id="today-date" className="text-secondary text-ink-3">{formatWeekdayDate(today)}</p>

      {loading ? (
        <SkeletonList count={2} lines={1} label="Loading today's medicines" />
      ) : error ? (
        <ErrorPanel className="mt-3" title="The medicines could not be loaded" message={error} onRetry={onRetry} />
      ) : current.length === 0 ? (
        <p className="mt-3 text-ink-2">No medicines listed yet.</p>
      ) : (
        <>
          {slots.length === 0 ? (
            <p className="mt-3 text-ink-2">None at set times today.</p>
          ) : (
            <dl aria-label="Today, by time" className="mt-3 divide-y divide-line border-y border-line">
              {slots.map(({ slot, medicines }) => (
                <div key={slot} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4">
                  <dt className="w-[9.5rem] shrink-0 pt-1 text-secondary font-semibold text-ink-2">{SLOT_LABEL[slot]}</dt>
                  <dd className="flex flex-col">{medicines.map((m) => medicineLink(m))}</dd>
                </div>
              ))}
            </dl>
          )}
          {asNeeded.length > 0 && <SmallGroup id="today-as-needed" title="Only when needed">{asNeeded.map((m) => medicineLink(m))}</SmallGroup>}
          {unset.length > 0 && <SmallGroup id="today-unset" title="Time not set" amber>{unset.map((m) => medicineLink(m, '#when'))}</SmallGroup>}
        </>
      )}

      <Button className="mt-5" variant="secondary" to="/passport" icon={<ChevronRight aria-hidden className="size-5" />}>Open full passport</Button>
    </Card>
  );
}

function SmallGroup({ id, title, amber = false, children }: { id: string; title: string; amber?: boolean; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={id} className="mt-3">
      <h3 id={id} className={cx('text-secondary font-semibold uppercase tracking-wide', amber ? 'text-amber-ink' : 'text-ink-3')}>{title}</h3>
      <div className="flex flex-wrap gap-x-4">{children}</div>
    </div>
  );
}

/** "Is it still taken?" for one medicine whose use is not confirmed. */
function AnswerDialog({ medicine: m, onClose }: { medicine: RoutineMedicine | null; onClose: () => void }) {
  const answer = useServiceAction((s, id: string, taking: boolean) => s.routine.setStatus(id, taking ? 'taking' : 'stopped'), {
    success: (r) => (r.status === 'taking' ? `${r.productName} is listed as taken` : `${r.productName} is marked as stopped`),
    errorPrefix: 'The answer could not be saved',
  });
  const run = async (taking: boolean) => {
    if (m && (await answer.run(m.id, taking))) onClose();
  };
  return (
    <Dialog open={m !== null} onClose={onClose} title={m ? `Is ${m.productName} still taken?` : ''} description="A stopped medicine stays in the history." size="sm">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void run(true)} disabled={answer.pending}>Still taking</Button>
        <Button variant="secondary" onClick={() => void run(false)} disabled={answer.pending}>Stopped</Button>
        {m && <Button variant="secondary" to={`/passport/medicines/${m.id}`}>Open the medicine</Button>}
      </div>
    </Dialog>
  );
}
