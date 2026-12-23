// Doses (/doses): log each dose of the day as taken, taken late or skipped, see the last seven days,
// and what is left of each medicine at home. What the family records here never changes the
// medicine list.
import { ArrowLeft, Bell } from 'lucide-react';
import { Link } from 'react-router';
import { addDays, DOSE_STATUS_LABEL, DOSE_STATUSES, doseCounts, estimateSupply } from '../../contract/doses';
import { SLOT_LABEL } from '../../contract/schedule';
import type { DoseLog, DoseSlot, DoseStatus, ISODate, RoutineMedicine } from '../../contract/types';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { ReadAloudButton } from '../components/ReadAloudButton';
import { ErrorPanel } from '../components/ErrorPanel';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { formatWeekdayDate } from '../lib/format';
import { medicinesOn } from '../lib/medicinesOn';
import { scheduleSpeech } from '../lib/scheduleSpeech';
import { currentOrder } from './passport/passportText';
import { SupplyPills } from './passport/SupplySection';
import { supplyText } from './passport/supplyText';
import { useState } from 'react';

const DAYS = 7;

export function DosesScreen() {
  useDocumentTitle('Doses');
  const { profile, prescribers, today } = useProfile();
  const pid = profile!.id;
  const from = addDays(today, -(DAYS - 1));
  const [day, setDay] = useState<ISODate>(today);
  const routine = useServiceQuery((s) => s.routine.list(pid), [pid]);
  const logs = useServiceQuery((s) => s.doses.list(pid, from, today), [pid, from, today]);
  const supplies = useServiceQuery((s) => s.doses.supplies(pid), [pid]);
  const log = useServiceAction(
    (s, input: { medicineId: string; slot: DoseSlot; status: DoseStatus }) => s.doses.log(input.medicineId, { day, slot: input.slot, status: input.status }),
    { errorPrefix: 'The dose could not be logged' },
  );
  const remove = useServiceAction((s, id: string) => s.doses.remove(id), { errorPrefix: 'The log could not be removed' });

  const loading = routine.loading || logs.loading || supplies.loading;
  const error = routine.error ?? logs.error ?? supplies.error;
  const current = currentOrder(routine.data ?? [], null, prescribers);
  const all = logs.data ?? [];
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, -i));

  const body = () => {
    if (loading) return <SkeletonList count={3} label="Loading the doses" />;
    if (error) return <ErrorPanel title="The doses could not be loaded" message={error.message} onRetry={() => { routine.reload(); logs.reload(); supplies.reload(); }} />;
    if (current.length === 0) return <EmptyState level={2} title="No medicines listed yet">Add the medicines that are taken, and their times, to log doses here.</EmptyState>;
    const { slots, asNeeded, unset } = medicinesOn(current, day);
    const onDay = all.filter((l) => l.day === day);
    const busy = log.pending || remove.pending;
    return (
      <>
        <div role="group" aria-label="Day" className="flex flex-wrap gap-2">
          {days.map((d) => (
            <Button key={d} size="sm" variant={d === day ? 'primary' : 'secondary'} aria-pressed={d === day} onClick={() => setDay(d)}>
              {d === today ? 'Today' : formatWeekdayDate(d)}
            </Button>
          ))}
        </div>

        <section aria-labelledby="doses-day-title" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="doses-day-title" className="font-sans text-card-sm font-semibold">{day === today ? 'Today' : formatWeekdayDate(day)}</h2>
            <ReadAloudButton lines={() => scheduleSpeech(`${day === today ? 'Today' : formatWeekdayDate(day)}.`, { slots, asNeeded, unset }, onDay)} />
          </div>
          {slots.length === 0 && <p className="text-ink-2">No medicine is due at a set time on this day.</p>}
          {slots.map(({ slot, medicines }) => (
            <div key={slot} className="rounded-panel border border-line bg-surface p-4">
              <h3 className="font-semibold text-ink-2">{SLOT_LABEL[slot]}</h3>
              <ul className="mt-2 flex flex-col divide-y divide-line">
                {medicines.map((m) => {
                  const done = onDay.find((l) => l.medicineId === m.id && l.slot === slot);
                  return (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">{m.productName}</span>
                      <div role="group" aria-label={`${m.productName}, ${SLOT_LABEL[slot].toLowerCase()}`} className="flex flex-wrap gap-2">
                        {DOSE_STATUSES.map((status) => (
                          <Button
                            key={status}
                            size="sm"
                            variant={done?.status === status ? 'primary' : 'secondary'}
                            aria-pressed={done?.status === status}
                            disabled={busy}
                            onClick={() => void (done?.status === status ? remove.run(done.id) : log.run({ medicineId: m.id, slot, status }))}
                          >
                            {DOSE_STATUS_LABEL[status]}
                          </Button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {asNeeded.length > 0 && (
            <div className="rounded-panel border border-line bg-surface p-4">
              <h3 className="font-semibold text-ink-2">Only when needed</h3>
              <ul className="mt-2 flex flex-col divide-y divide-line">
                {asNeeded.map((m) => {
                  const mine = onDay.filter((l) => l.medicineId === m.id && l.slot === 'as_needed');
                  return (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <span className="font-semibold text-ink">{m.productName}</span>
                        <span className="block text-secondary text-ink-2">{mine.length === 0 ? 'None logged' : mine.length === 1 ? 'Taken once' : `Taken ${mine.length} times`}</span>
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" disabled={busy} aria-label={`Log a dose of ${m.productName}`} onClick={() => void log.run({ medicineId: m.id, slot: 'as_needed', status: 'taken' })}>Log a dose</Button>
                        {mine.length > 0 && <Button size="sm" variant="quiet" disabled={busy} aria-label={`Remove the last dose of ${m.productName}`} onClick={() => void remove.run(mine[mine.length - 1].id)}>Remove the last</Button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {unset.length > 0 && (
            <p className="text-ink-2">
              No time is set for {unset.map((m) => m.productName).join(', ')}: set one on the medicine&apos;s page to log its doses here.
            </p>
          )}
        </section>

        <WeekSummary current={current} logs={all} today={today} />

        <section aria-labelledby="supply-list-title" className="flex flex-col gap-3">
          <h2 id="supply-list-title" className="font-sans text-card-sm font-semibold">At home</h2>
          <ul aria-label="At home" className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface px-4">
            {current.map((m) => {
              const e = estimateSupply(m, supplies.data?.find((s) => s.medicineId === m.id) ?? null, today);
              return (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="min-w-0">
                    <Link to={`/passport/medicines/${m.id}#supply`} className="font-semibold text-teal underline underline-offset-4">{m.productName}</Link>
                    <span className="block text-secondary text-ink-2">{supplyText(e)}</span>
                  </span>
                  <span className="flex flex-wrap gap-2"><SupplyPills estimate={e} /></span>
                </li>
              );
            })}
          </ul>
          <p className="text-secondary text-ink-3">The estimates assume each medicine is taken as scheduled since it was counted. Count again to correct them.</p>
        </section>

        <p className="flex items-center gap-2 text-ink-2">
          <Bell aria-hidden className="size-5" />
          <span>Reminders: <Link to="/settings#dose-reminders" className="font-semibold text-teal underline underline-offset-4">Settings › Dose reminders</Link>. They never show a medicine&apos;s name.</span>
        </p>
      </>
    );
  };

  return (
    <div className="page-gutter py-6 md:py-12">
      <Link to="/" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Home
      </Link>
      <h1 className="mt-2 text-page-sm md:text-page">Doses</h1>
      <p className="mt-3 max-w-2xl text-ink-2">
        Log each dose as taken, taken late or skipped. This is a record for the family and the doctor; it never changes the medicine list.
      </p>
      <div className="mt-6 flex max-w-3xl flex-col gap-6">{body()}</div>
    </div>
  );
}

/** For each medicine due at set times: how the last seven days were logged. */
function WeekSummary({ current, logs, today }: { current: RoutineMedicine[]; logs: DoseLog[]; today: ISODate }) {
  const rows = current.map((m) => {
    let due = 0;
    for (let i = 0; i < DAYS; i += 1) {
      const d = addDays(today, -i);
      due += medicinesOn([m], d).slots.length;
    }
    const mine = logs.filter((l) => l.medicineId === m.id && l.slot !== 'as_needed');
    return { m, due, ...doseCounts(mine), logged: mine.length };
  }).filter((r) => r.due > 0);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="week-title" className="flex flex-col gap-3">
      <h2 id="week-title" className="font-sans text-card-sm font-semibold">The last 7 days</h2>
      <ul aria-label="The last 7 days" className="flex flex-col gap-1">
        {rows.map((r) => (
          <li key={r.m.id} className="text-ink-2">
            <span className="font-semibold text-ink">{r.m.productName}</span>
            {`: ${r.due} due · ${r.taken} taken, ${r.late} late, ${r.skipped} skipped${r.due > r.logged ? `, ${r.due - r.logged} not logged` : ''}`}
          </li>
        ))}
      </ul>
    </section>
  );
}
