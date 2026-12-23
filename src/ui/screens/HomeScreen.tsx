// Home: what to give today and what needs doing. From the top: a small passport card with today's
// medicines by time (the week grid's data, for the device's date), adding a record, one short list
// of what needs an answer (one line and one action each), and the history, folded.
import {
  ArrowRight, CalendarDays, ChevronRight, CircleAlert, Clock3, ClockAlert, History, Mail,
  Moon, Pill as PillIcon, Plus, Sun, Sunrise, TriangleAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { SLOT_LABEL } from '../../contract/schedule';
import type { AttentionItem, ISODate, MealSlot, RoutineMedicine } from '../../contract/types';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Dialog } from '../components/Dialog';
import { ErrorPanel } from '../components/ErrorPanel';
import { Fold } from '../components/Fold';
import { Pill } from '../components/Pill';
import { SkeletonList } from '../components/Skeleton';
import { amountOf } from '../components/weekGridText';
import { ReadAloudButton } from '../components/ReadAloudButton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { unresolvedText } from '../lib/changes';
import { cx } from '../lib/cx';
import { formatDate, formatWeekdayDate } from '../lib/format';
import { openFoldFor } from '../lib/fold';
import { KIND_LABEL } from '../lib/labels';
import { medicinesOn } from '../lib/medicinesOn';
import { scheduleSpeech } from '../lib/scheduleSpeech';
import { deviceToday, isSampleProfile } from '../lib/today';
import { AssignDialog } from './home/AssignDialog';
import { attentionAction, backupDue, historyDate, homeItems } from './home/homeText';
import { DuplicateCard } from './passport/DuplicateCard';
import { LegacyBatch } from './passport/MedicinesSection';
import { currentOrder, unconfirmedOf } from './passport/passportText';

const slotIcon = {
  before_breakfast: Sunrise, after_breakfast: Sunrise, before_lunch: Sun, after_lunch: Sun,
  before_dinner: Moon, after_dinner: Moon, bedtime: Moon,
} satisfies Record<MealSlot, typeof Sun>;
const textLink = 'inline-flex min-h-11 items-center gap-1 text-left text-secondary font-semibold text-teal underline-offset-4 hover:text-teal-ink hover:underline';
const HISTORY_COUNT = 5;
const actionArrow = <ArrowRight aria-hidden className="size-4 shrink-0" />;

export function HomeScreen() {
  useDocumentTitle('Home');
  const { profile, prescribers } = useProfile();
  const p = profile!;
  const today = deviceToday();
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
    <div className="page-gutter grid items-start gap-5 py-6 wide:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] wide:gap-6 wide:py-9">
      <header>
        <h1 className="section-title">{p.name}</h1>
        <p id="today-date" className="mt-1 flex items-center gap-2 text-secondary text-ink-2">
          <CalendarDays aria-hidden className="size-4 text-teal" />
          {formatWeekdayDate(today)}
        </p>
      </header>
      <TodayCard today={today} current={currentOrder(meds, null, prescribers)} loading={routine.loading} error={routine.error?.message ?? null} onRetry={routine.reload} />

      <div className="flex flex-wrap gap-2 max-sm:[&>a]:grow max-sm:[&>a]:px-2 wide:col-start-2 wide:row-start-1 wide:self-center wide:justify-self-end">
        <Button to="/records/add" icon={<Plus aria-hidden className="size-[18px]" />}>Add a record</Button>
        <Button variant="secondary" to="/records/add?from=gmail" icon={<Mail aria-hidden className="size-[18px]" />}>From Gmail</Button>
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        {attention.error ? (
          <ErrorPanel title="What needs attention could not be loaded" message={attention.error.message} onRetry={attention.reload} />
        ) : attentionLoading ? (
          <SkeletonList count={1} label="Loading what needs attention" />
        ) : attentionCount > 0 ? (
          <section id="attention" aria-labelledby="attention-title" className="scroll-mt-24 rounded-card border border-line bg-surface shadow-card">
            <h2 id="attention-title" className="flex items-center gap-2.5 border-b border-line px-5 py-5 text-card md:px-6">
              <CircleAlert aria-hidden className="size-[22px] text-amber-ink" />
              Needs attention
            </h2>
            <ul aria-label="Needs attention" className="divide-y divide-line px-5 md:px-6">
              {items.map((item) => {
                const action = attentionAction(item, p);
                const alert = item.kind === 'possible_duplicate_ingredient' || item.kind === 'allergy_match' || item.caution === 'interaction' || item.caution === 'same_class';
                return (
                  <Line key={item.id} text={item.title} alert={alert}>
                    {'to' in action ? (
                      <Link to={action.to} className={textLink}>{action.label}{actionArrow}</Link>
                    ) : (
                      <button
                        type="button"
                        className={textLink}
                        onClick={() => (action.dialog === 'assign' ? setAssigning(item) : setOpened(action.dialog))}
                      >
                        {action.label}{actionArrow}
                      </button>
                    )}
                  </Line>
                );
              })}
              {asked.map((m) => (
                <Line key={m.id} text={`${m.productName}: use not confirmed`}>
                  <button type="button" className={textLink} aria-label={`Answer for ${m.productName}`} onClick={() => setAnswering(m.id)}>Answer{actionArrow}</button>
                </Line>
              ))}
              {unresolved.map((u, i) => (
                <Line key={`${u.documentId}-${i}`} text={`On a prescription, not settled: ${unresolvedText(u)}`}>
                  <Link to={`/records/${u.documentId}`} className={textLink} aria-label={`Open the prescription: ${unresolvedText(u)}`}>Open{actionArrow}</Link>
                </Line>
              ))}
              {unsaved > 0 && (
                <Line text={settings.data!.lastBackupAt ? `${unsaved} records added since the last backup` : `${unsaved} records are only on this device`}>
                  <Link to="/settings#backup" className={textLink}>Make a backup{actionArrow}</Link>
                </Line>
              )}
            </ul>
          </section>
        ) : null}

        <div className="rounded-card border border-line bg-surface px-5 py-1 shadow-card md:px-6">
          <Fold id="history" title="History" icon={<History aria-hidden className="size-[22px] text-teal" />}>
            {documents.loading ? (
              <SkeletonList count={2} lines={1} label="Loading recent records" />
            ) : documents.error ? (
              <ErrorPanel title="The records could not be loaded" message={documents.error.message} onRetry={documents.reload} />
            ) : history.length === 0 ? (
              <p className="text-ink-2">No records yet.</p>
            ) : (
              <ul aria-label="Recent records" className="grid gap-3 sm:max-wide:grid-cols-2">
                {history.map((d) => (
                  <li key={d.id}>
                    <article className="relative flex h-full flex-col gap-2 rounded-panel border border-line bg-surface-muted p-4 hover:border-teal">
                      <span><Pill tone="grey">{KIND_LABEL[d.kind]}</Pill></span>
                      <h3 className="font-sans text-[length:calc(18px*var(--text-scale))] font-semibold">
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
    <li className="pt-4 pb-1.5">
      <span className={cx('flex items-start gap-2 text-pretty [overflow-wrap:anywhere]', alert ? 'font-semibold text-red-ink' : 'text-ink')}>
        {alert && <TriangleAlert aria-hidden className="mt-0.5 size-[18px] shrink-0" />}
        {text}
      </span>
      {children}
    </li>
  );
}

function TodayCard({ today, current, loading, error, onRetry }: { today: ISODate; current: RoutineMedicine[]; loading: boolean; error: string | null; onRetry: () => void }) {
  const { slots, asNeeded, unset } = medicinesOn(current, today);
  const medicineLink = (m: RoutineMedicine, hash = '') => (
    <Link key={m.id} to={`/passport/medicines/${m.id}${hash}`} className="group flex min-h-11 items-center justify-between gap-2 py-1.5 text-ink hover:text-teal">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-semibold">{m.productName}</span>
        {amountOf(m.instruction) && <span className="inline-block pl-1 text-secondary text-ink-3">· {amountOf(m.instruction)}</span>}
        {!hash && m.schedule && !m.schedule.confirmed && !m.schedule.asNeeded && (
          <span className="ml-2 inline-block text-min text-amber-ink">Suggested time</span>
        )}
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-teal" />
    </Link>
  );

  return (
    <Card as="section" aria-labelledby="today-title" aria-describedby="today-date" padded={false} className="min-w-0 wide:col-start-1 wide:row-start-2">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4 md:px-6">
        <h2 id="today-title" className="flex items-center gap-2.5 py-1 text-card">
          <PillIcon aria-hidden className="size-[22px] text-teal" />
          Today&apos;s medicines
        </h2>
        {!loading && !error && current.length > 0 && (
          <ReadAloudButton label="Read aloud" lines={() => scheduleSpeech("Today's medicines.", { slots, asNeeded, unset })} />
        )}
      </div>
      <div className="divide-y divide-line px-5 md:px-6">
        {loading ? (
          <SkeletonList count={2} lines={1} label="Loading today's medicines" />
        ) : error ? (
          <ErrorPanel className="my-3" title="The medicines could not be loaded" message={error} onRetry={onRetry} />
        ) : current.length === 0 ? (
          <p className="py-6 text-ink-2">No medicines listed yet.</p>
        ) : (
          <>
            {slots.length === 0 ? (
              <p className="py-6 text-ink-2">None at set times today.</p>
            ) : (
              <dl aria-label="Today, by time" className="divide-y divide-line">
                {slots.map(({ slot, medicines }) => {
                  const Icon = slotIcon[slot];
                  return (
                    <div key={slot} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]">
                      <dt className="flex items-center gap-2 self-start text-secondary font-semibold text-ink-2 sm:min-h-11">
                        <Icon aria-hidden className={cx('size-[18px]', Icon === Moon ? 'text-blue-ink' : 'text-amber-ink')} />
                        {SLOT_LABEL[slot]}
                      </dt>
                      <dd className="min-w-0 divide-y divide-line/60">{medicines.map((m) => medicineLink(m))}</dd>
                    </div>
                  );
                })}
              </dl>
            )}
            {asNeeded.length > 0 && <SmallGroup id="today-as-needed" title="Only when needed">{asNeeded.map((m) => medicineLink(m))}</SmallGroup>}
            {unset.length > 0 && <SmallGroup id="today-unset" title="Time not set" amber>{unset.map((m) => medicineLink(m, '#when'))}</SmallGroup>}
          </>
        )}
      </div>
      {current.length > 0 && (
        <Link to="/doses" className="flex min-h-12 items-center justify-center gap-2 border-t border-line text-secondary font-semibold text-teal hover:bg-teal-tint">
          Log doses and see what is left <ArrowRight aria-hidden className="size-4" />
        </Link>
      )}
      <Link to="/passport" className="flex min-h-14 items-center justify-center gap-2 rounded-b-card-sm border-t border-line bg-surface-muted text-secondary font-semibold text-teal hover:bg-teal-tint md:rounded-b-card">
        Open full passport <ArrowRight aria-hidden className="size-4" />
      </Link>
    </Card>
  );
}

function SmallGroup({ id, title, amber = false, children }: { id: string; title: string; amber?: boolean; children: ReactNode }) {
  const Icon = amber ? ClockAlert : Clock3;
  return (
    <div role="group" aria-labelledby={id} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]">
      <h3 id={id} className={cx('flex items-center gap-2 self-start text-secondary font-semibold sm:min-h-11', amber ? 'text-amber-ink' : 'text-ink-2')}>
        <Icon aria-hidden className="size-[18px]" />{title}
      </h3>
      <div className="min-w-0 divide-y divide-line/60">{children}</div>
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
