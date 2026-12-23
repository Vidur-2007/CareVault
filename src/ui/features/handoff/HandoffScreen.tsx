// Hand over care (/passport/handoff): when one family member hands the care of the person to
// another (a sibling flying in, a night attendant, a neighbour for the weekend), a one-page note
// made on this device from what is already recorded: who they are, the medicines by time of day
// with what is logged today, what is running out, what changed recently and what is still open.
// It lists what is recorded and never says what to do. Print it, or copy it as plain text.
import { ArrowLeft, Copy, Printer } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { REFILL_DAYS } from '../../../contract/doses';
import type { Profile } from '../../../contract/types';
import { Button } from '../../components/Button';
import { EmergencyNumbers } from '../../components/EmergencyNumbers';
import { ErrorPanel } from '../../components/ErrorPanel';
import { Field } from '../../components/Field';
import { SkeletonList } from '../../components/Skeleton';
import { useProfile, useToast } from '../../hooks/useContexts';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { formatDate, formatTime, formatWeekday, formatWeekdayDate } from '../../lib/format';
import { copyText } from '../../screens/passport/shareLinks';
import type { HandoverNote } from './handoffData';
import { buildHandover, RECENT_DAYS, RUNNING_OUT_CHOICES, TODAY_LABEL } from './handoffData';
import { HANDOVER_CLOSING, handoverText, withoutOtherNames } from './handoffText';
import { readNotes, writeNotes } from './notes';

function Block({ id, title, children, action }: { id: string; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-7 break-inside-avoid print:mt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={id} className="font-sans text-[length:calc(20px*var(--text-scale))] font-semibold text-ink print:text-[12pt]">{title}</h3>
        {action}
      </div>
      <div className="mt-2 text-ink-2">{children}</div>
    </section>
  );
}

const link = 'font-semibold text-teal underline underline-offset-4';

export function HandoffScreen() {
  useDocumentTitle('Hand over care');
  const { profile } = useProfile();
  // Each profile has its own notes: a new profile starts the page afresh.
  return <Handoff key={profile!.id} />;
}

function Handoff() {
  const { profile, profiles, prescribers, today } = useProfile();
  const toast = useToast();
  const p = profile!;
  const pid = p.id;
  const [days, setDays] = useState<number>(REFILL_DAYS);
  const [by, setBy] = useState('');
  const [to, setTo] = useState('');
  const [notes, setNotes] = useState(() => readNotes(pid));
  const [notKept, setNotKept] = useState(false);

  const live = useServiceQuery((s) => s.passport.live(pid), [pid]);
  const routine = useServiceQuery((s) => s.routine.list(pid), [pid]);
  const logs = useServiceQuery((s) => s.doses.list(pid, today, today), [pid, today]);
  const supplies = useServiceQuery((s) => s.doses.supplies(pid), [pid]);
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const visit = useServiceQuery((s) => s.visits.next(pid), [pid]);
  const all = [live, routine, logs, supplies, documents, visit];
  const loading = all.some((q) => q.loading);
  const error = all.find((q) => q.error)?.error ?? null;

  const back = (
    <Link to="/" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
      <ArrowLeft aria-hidden className="size-5" />
      Home
    </Link>
  );
  const intro = (
    <div className="max-w-2xl">
      <h1 className="text-page-sm md:text-page">Hand over care</h1>
      <p className="mt-2 text-ink-2">
        A one-page note for whoever looks after {p.name} next, made on this device from what is already recorded. It lists what is recorded; it does not say what to do.
      </p>
    </div>
  );

  const note = loading || error ? null : buildHandover({
    profile: p, prescribers, passport: live.data!, routine: routine.data ?? [], logs: logs.data ?? [], supplies: supplies.data ?? [],
    documents: documents.data ?? [], visit: visit.data ?? null, today, runningOutDays: days,
  });

  const copy = async (n: HandoverNote) => {
    const text = withoutOtherNames(handoverText(n, { by, to, notes }), p, profiles);
    toast.show(await copyText(text)
      ? { message: 'Copied. Paste it only where you mean to send it.', tone: 'success' }
      : { message: 'This browser would not copy it. Print the note instead.', tone: 'error' });
  };
  const onNotes = (text: string) => {
    setNotes(text);
    setNotKept(!writeNotes(pid, text));
  };

  // The heading stays the same element while the note loads, so it is never swapped out.
  return (
    <div className="page-gutter py-6 md:py-12 print:p-0">
      <div data-print-hide className="flex flex-col gap-4 print:hidden">
        {back}
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          {intro}
          {note && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button icon={<Printer aria-hidden className="size-5" />} onClick={() => window.print()}>Print the note</Button>
              <Button variant="secondary" icon={<Copy aria-hidden className="size-5" />} aria-describedby="handoff-copy-note" onClick={() => void copy(note)}>Copy as text</Button>
            </div>
          )}
        </div>
        {note && (
          <p id="handoff-copy-note" className="max-w-2xl rounded-panel bg-amber-tint px-4 py-3 text-ink">
            Copy as text puts {p.name}&apos;s health details on this device&apos;s clipboard, where other apps can read them. Paste it only where you mean to send it. The names of the other people on this device are left out.
          </p>
        )}
      </div>

      {!note ? (
        <div className="mx-auto mt-6 max-w-[900px]">
          {loading ? <SkeletonList count={3} label="Preparing the note" />
            : <ErrorPanel title="The note could not be prepared" message={error?.message} onRetry={() => all.forEach((q) => q.reload())} />}
        </div>
      ) : (
        <article aria-labelledby="handoff-title" className="mx-auto mt-6 max-w-[900px] rounded-card bg-surface px-5 py-8 shadow-card md:px-12 md:py-10 print:mt-0 print:max-w-none print:rounded-none print:p-0 print:text-[9.5pt] print:shadow-none">
          <h2 id="handoff-title" className="text-page-sm md:text-[length:calc(30px*var(--text-scale))] print:text-[18pt]">
            Handover note: {note.name}{note.age !== null ? `, ${note.age}` : ''}
          </h2>
          <p className="mt-1 text-ink-2">Prepared {formatDate(today)}, from what is recorded.</p>
          <HandedOver by={by} to={to} setBy={setBy} setTo={setTo} />

          <WhoBlock note={note} />
          <TodayBlock note={note} days={days} setDays={setDays} />

          <Block id="handoff-changes" title="What changed recently">
            <h4 className="font-semibold text-ink">Medicine changes, last {RECENT_DAYS} days</h4>
            {note.changes.length === 0 ? <p>No medicine change recorded in the last {RECENT_DAYS} days.</p> : (
              <ul aria-label="Medicine changes" className="mt-1 flex flex-col gap-0.5">
                {note.changes.map((c, i) => <li key={`${c.on}-${i}`}><span className="font-semibold text-ink">{c.label}:</span> {c.text} · {formatDate(c.on)}</li>)}
              </ul>
            )}
            <h4 className="mt-3 font-semibold text-ink">Records, last {RECENT_DAYS} days</h4>
            {note.records.length === 0 ? <p>No record from the last {RECENT_DAYS} days.</p> : (
              <ul aria-label="Recent records" className="mt-1 flex flex-col gap-0.5">
                {note.records.map((r, i) => (
                  <li key={`${r.title}-${i}`}><span className="font-semibold text-ink">{r.title}</span>, {r.kind.toLowerCase()}, {r.date ? formatDate(r.date) : `date not known, added ${formatDate(r.addedOn)}`}</li>
                ))}
              </ul>
            )}
            <h4 className="mt-3 font-semibold text-ink">Next visit</h4>
            <p>{note.visit ? `${formatWeekday(note.visit.at)}, ${formatDate(note.visit.at)} at ${formatTime(note.visit.at)}${note.visit.doctor ? ` with ${note.visit.doctor}` : ''}` : 'None planned.'}</p>
          </Block>

          <Block id="handoff-open" title="Open items">
            <h4 className="font-semibold text-ink">Current use not confirmed</h4>
            {note.unconfirmed.length === 0 ? <p>None.</p> : (
              <ul aria-label="Current use not confirmed" className="mt-1 list-disc pl-6">{note.unconfirmed.map((u) => <li key={u} className="text-ink">{u}</li>)}</ul>
            )}
            {note.flags.length > 0 && (
              <>
                <h4 className="mt-3 font-semibold text-ink">Possible same ingredient</h4>
                <ul aria-label="Possible same ingredient" className="mt-1 list-disc pl-6">{note.flags.map((f) => <li key={f} className="text-ink">{f}</li>)}</ul>
              </>
            )}
            <h4 className="mt-3 font-semibold text-ink">Questions saved for the doctor</h4>
            {note.questions.length === 0 ? <p>None saved.</p> : (
              <ol aria-label="Questions saved for the doctor" className="mt-1 list-decimal pl-6">{note.questions.map((q, i) => <li key={`${i}-${q}`} className="text-ink">{q}</li>)}</ol>
            )}
          </Block>

          <NotesBlock name={p.name} notes={notes} onNotes={onNotes} notKept={notKept} />

          <footer className="mt-8 border-t border-line pt-3 text-secondary text-ink-3 print:mt-4 print:text-[7.5pt]">
            <p>{HANDOVER_CLOSING}</p>
            <p data-print-hide className="mt-2 print:hidden">
              For a link to the full passport, use <Link to="/passport#copies" className={link}>Share on the Passport</Link>. Doses are logged on <Link to="/doses" className={link}>Doses</Link>.
            </p>
          </footer>
        </article>
      )}
    </div>
  );
}

function HandedOver({ by, to, setBy, setTo }: { by: string; to: string; setBy: (v: string) => void; setTo: (v: string) => void }) {
  const line = [by.trim() && `Handed over by ${by.trim()}`, to.trim() && `to ${to.trim()}`].filter(Boolean).join(' ');
  return (
    <>
      <div data-print-hide className="mt-4 grid gap-3 sm:grid-cols-2 print:hidden">
        <Field label="Handed over by" value={by} onChange={(e) => setBy(e.currentTarget.value)} autoComplete="off" hint="Optional. Not saved." />
        <Field label="Handed over to" value={to} onChange={(e) => setTo(e.currentTarget.value)} autoComplete="off" hint="Optional. Not saved." />
      </div>
      {line && <p className="mt-1 hidden font-semibold text-ink print:block">{line}</p>}
    </>
  );
}

function WhoBlock({ note }: { note: HandoverNote }) {
  const item = (label: string, value: ReactNode, wide = false) => (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="text-secondary font-semibold text-ink-3">{label}</dt>
      <dd className="text-ink">{value}</dd>
    </div>
  );
  return (
    <Block id="handoff-who" title="Who">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 print:grid-cols-2 print:gap-y-1.5">
        {item('Name', <span className="font-semibold">{note.name}{note.age !== null ? `, ${note.age}` : ''}</span>)}
        {item('Blood group', <span className="font-semibold">{note.bloodGroup ?? 'Not recorded'}</span>)}
        <div className="rounded-panel bg-red-tint px-3 py-2 sm:col-span-2 print:col-span-2">
          <dt className="text-secondary font-semibold text-red-ink">Allergies</dt>
          <dd className="font-semibold text-ink">{note.allergies}</dd>
        </div>
        {item('Conditions', note.conditions.length ? note.conditions.join(', ') : 'None recorded')}
        {item('Emergency contact', note.emergencyContact ?? 'Not added')}
        {item('Doctors', note.doctors.length ? note.doctors.join('; ') : 'None recorded', true)}
        {item('Emergency numbers', <EmergencyNumbers />, true)}
      </dl>
    </Block>
  );
}

function TodayBlock({ note, days, setDays }: { note: HandoverNote; days: number; setDays: (n: number) => void }) {
  const { taken, skipped, due } = note.counts;
  const total = taken + skipped + due;
  const empty = note.routine.length === 0 && note.asNeeded.length === 0 && note.noTime.length === 0;
  return (
    <Block id="handoff-today" title="Today and the next days">
      {empty ? <p>No medicine is recorded as taken.</p> : (
        <>
          <p>
            <span className="font-semibold text-ink">Today, {formatWeekdayDate(note.today)}:</span>{' '}
            {total === 0 ? 'no dose is due at a set time.' : `${total} ${total === 1 ? 'dose' : 'doses'} at set times. Logged as taken: ${taken}. Skipped: ${skipped}. Not logged yet: ${due}.`}
          </p>
          {note.routine.length > 0 && (
            <table aria-label="Medicines by time of day" className="mt-3 w-full text-left">
              <thead>
                <tr className="border-b border-line text-secondary text-ink-3">
                  <th scope="col" className="py-1.5 pr-3 font-semibold">Medicine, as recorded</th>
                  <th scope="col" className="py-1.5 pr-3 font-semibold">When</th>
                  <th scope="col" className="py-1.5 font-semibold">Today</th>
                </tr>
              </thead>
              {note.routine.map((part) => (
                <tbody key={part.part}>
                  <tr>
                    <th scope="rowgroup" colSpan={3} className="bg-surface-muted px-2 pb-1 pt-2 text-left font-semibold text-ink print:bg-transparent print:px-0">{part.part}</th>
                  </tr>
                  {part.rows.map((r) => (
                    <tr key={`${r.medicineId}-${r.when}`} className="border-b border-line align-top last:border-0">
                      <td className="py-1.5 pr-3">
                        <span className="block font-semibold text-ink [overflow-wrap:anywhere]">{r.productName}</span>
                        <span className="block">{r.instruction}</span>
                      </td>
                      <td className="py-1.5 pr-3">
                        {r.when}
                        {r.days && <span className="block">{r.days}</span>}
                        {!r.timeConfirmed && <span className="block text-secondary text-ink-3">Time read from the instruction, not confirmed</span>}
                      </td>
                      <td className={r.today === 'due' ? 'py-1.5 font-semibold text-ink' : 'py-1.5'}>{TODAY_LABEL[r.today]}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          )}
          {note.asNeeded.length > 0 && (
            <>
              <h4 className="mt-3 font-semibold text-ink">Only when needed</h4>
              <ul aria-label="Only when needed" className="mt-1 flex flex-col gap-0.5">
                {note.asNeeded.map((m) => (
                  <li key={m.productName}><span className="font-semibold text-ink">{m.productName}:</span> {m.instruction} · {m.loggedToday === 0 ? 'none logged today' : `logged ${m.loggedToday} ${m.loggedToday === 1 ? 'time' : 'times'} today`}</li>
                ))}
              </ul>
            </>
          )}
          {note.noTime.length > 0 && (
            <>
              <h4 className="mt-3 font-semibold text-ink">No time set</h4>
              <ul aria-label="No time set" className="mt-1 flex flex-col gap-0.5">
                {note.noTime.map((m) => <li key={m.productName}><span className="font-semibold text-ink">{m.productName}:</span> {m.instruction}</li>)}
              </ul>
            </>
          )}
        </>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-ink">Running out in the next {days} days</h4>
        <label data-print-hide className="flex items-center gap-2 text-secondary text-ink-2 print:hidden">
          Look ahead
          <select value={days} onChange={(e) => setDays(Number(e.currentTarget.value))} className="min-h-11 rounded-button border border-line-strong bg-surface px-2 text-ink">
            {RUNNING_OUT_CHOICES.map((n) => <option key={n} value={n}>{n} days</option>)}
          </select>
        </label>
      </div>
      {note.runningOut.length === 0 ? <p>Nothing is recorded as running out. What is left is counted on each medicine&apos;s page.</p> : (
        <ul aria-label="Running out" className="mt-1 flex flex-col gap-0.5">
          {note.runningOut.map((r, i) => <li key={`${r.productName}-${i}`}><span className="font-semibold text-ink">{r.productName}:</span> {r.text}</li>)}
        </ul>
      )}
    </Block>
  );
}

function NotesBlock({ name, notes, onNotes, notKept }: { name: Profile['name']; notes: string; onNotes: (text: string) => void; notKept: boolean }) {
  return (
    <>
      <div data-print-hide className="mt-7 print:hidden">
        <Field
          as="textarea"
          label="Notes from me"
          value={notes}
          onChange={(e) => onNotes(e.currentTarget.value)}
          hint={`Kept only in this browser, on this device, for ${name}. Not in the records, backups or links. Printed and copied with the note.`}
        />
        {notKept && <p role="status" className="mt-2 text-amber-ink">This browser would not keep the notes. They last until the page is closed.</p>}
        {notes && <Button className="mt-2" size="sm" variant="quiet" onClick={() => onNotes('')}>Clear my notes</Button>}
      </div>
      {notes.trim() && (
        <section aria-label="Notes from me, as printed" className="mt-3 hidden break-inside-avoid print:block">
          <h3 className="font-sans text-[12pt] font-semibold text-ink">Notes from me</h3>
          <p className="mt-1 whitespace-pre-wrap text-ink">{notes}</p>
        </section>
      )}
    </>
  );
}
