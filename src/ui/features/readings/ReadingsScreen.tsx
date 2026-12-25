// Home readings (/passport/readings): blood pressure, sugar, weight and temperature checked at home,
// logged in a few taps and kept in this browser for each person. A list by day, simple charts over
// 7, 30 or 90 days, and "For the visit": the last 30 days on one printable page or as text for
// WhatsApp, because the doctor asks for the log at the visit. CareVault shows the numbers as
// recorded, with their range and average; it never says high, low or normal. A number in a clearly
// dangerous range brings up the emergency numbers, without saying what it means.
import { ArrowLeft, Copy, Download, FileUp, Pencil, Printer, Siren, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Link } from 'react-router';
import { AMBULANCE_NUMBER, EMERGENCY_NUMBER } from '../../../contract/askSafety';
import type { Profile } from '../../../contract/types';
import { Button } from '../../components/Button';
import { buttonClasses } from '../../components/buttonStyles';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmergencyNumbers } from '../../components/EmergencyNumbers';
import { EmptyState } from '../../components/EmptyState';
import { SegmentedControl } from '../../components/SegmentedControl';
import { useProfile, useToast } from '../../hooks/useContexts';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { downloadBlob } from '../../lib/download';
import { ageFrom, formatDate, formatTime, formatWeekdayDate } from '../../lib/format';
import { pronounsFor, verb } from '../../lib/pronouns';
import { deviceToday } from '../../lib/today';
import { copyText } from '../../screens/passport/shareLinks';
import { ReadingChart } from './ReadingChart';
import { ReadingForm } from './ReadingForm';
import type { Reading } from './readings';
import {
  addDays, dangerousParts, draftOf, emptyDraft, fileSlug, fmt, fromJson, groupByDay, inLastDays, loadReadings, mergeReadings, readingParts,
  saveReadings, seriesByKind, sugarContextLabel, toCsv, toJson,
} from './readings';
import { rowName, VISIT_CLOSING, VISIT_DAYS, visitSummary, visitText } from './visit';

type View = 'days' | 'charts' | 'visit';
const PERIODS = [7, 30, 90] as const;
type Period = (typeof PERIODS)[number];

const link = 'font-semibold text-teal underline underline-offset-4';

export function ReadingsScreen() {
  useDocumentTitle('Home readings');
  const { profile } = useProfile();
  // Each person has their own readings: another profile starts the page afresh.
  return <Readings key={profile!.id} profile={profile!} />;
}

/** 'he feels' / 'she feels' / 'you feel' / 'they feel' */
function feels(p: Profile): string {
  if (p.relation.trim().toLowerCase() === 'myself') return 'you feel';
  const pr = pronounsFor(p.relation);
  return `${pr.subject} ${verb(pr, 'feel')}`;
}

function Readings({ profile: p }: { profile: Profile }) {
  const toast = useToast();
  const pid = p.id;
  const today = deviceToday();
  const [readings, setReadings] = useState<Reading[]>(() => loadReadings(pid));
  const [notKept, setNotKept] = useState(false);
  const [editing, setEditing] = useState<Reading | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [alertFor, setAlertFor] = useState<Reading | null>(null);
  const [deleting, setDeleting] = useState<Reading | null>(null);
  const [view, setView] = useState<View>('days');
  const [period, setPeriod] = useState<Period>(30);
  const formRef = useRef<HTMLElement>(null);

  const keep = (next: Reading[]) => {
    setReadings(next);
    setNotKept(!saveReadings(pid, next));
  };

  const onSave = (r: Reading) => {
    const wasEditing = !!editing;
    keep(wasEditing ? readings.map((x) => (x.id === r.id ? r : x)) : [...readings, r]);
    setEditing(null);
    setFormKey((k) => k + 1);
    setAlertFor(dangerousParts(r).length ? r : null);
    toast.show({ message: wasEditing ? 'The reading is changed.' : 'The reading is saved.', tone: 'success' });
  };
  const startEdit = (r: Reading) => {
    setEditing(r);
    setFormKey((k) => k + 1);
    setAlertFor(null);
    formRef.current?.scrollIntoView?.({ block: 'start' });
    setTimeout(() => document.getElementById('reading-when')?.focus(), 0);
  };
  const cancelEdit = () => {
    setEditing(null);
    setFormKey((k) => k + 1);
  };
  const confirmDelete = () => {
    if (!deleting) return;
    keep(readings.filter((x) => x.id !== deleting.id));
    if (editing?.id === deleting.id) cancelEdit();
    if (alertFor?.id === deleting.id) setAlertFor(null);
    setDeleting(null);
    toast.show({ message: 'The reading is deleted.', tone: 'success' });
  };

  const slug = `${fileSlug(p.name)}-home-readings-${today}`;
  const exportJson = () => downloadBlob(new Blob([toJson(readings)], { type: 'application/json' }), `${slug}.json`);
  // The byte order mark lets spreadsheet apps read notes in Hindi or Tamil correctly.
  const exportCsv = () => downloadBlob(new Blob(['\uFEFF', toCsv(readings)], { type: 'text/csv;charset=utf-8' }), `${slug}.csv`);
  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const incoming = fromJson(await file.text());
    if (!incoming) {
      toast.show({ message: 'This is not a file of home readings saved from CareVault. Nothing was added.', tone: 'error' });
      return;
    }
    const merged = mergeReadings(readings, incoming);
    keep(merged.readings);
    toast.show({
      message: `${merged.added === 0 ? 'No new reading' : `${merged.added} ${merged.added === 1 ? 'reading' : 'readings'}`} added${merged.skipped ? `; ${merged.skipped} already here` : ''}.`,
      tone: merged.added ? 'success' : 'info',
    });
  };

  const summary = visitSummary(readings, today);
  const copy = async () => {
    toast.show(await copyText(visitText(p.name, summary))
      ? { message: 'Copied. Paste it only where you mean to send it.', tone: 'success' }
      : { message: 'This browser would not copy it. Print the page instead.', tone: 'error' });
  };

  const first = p.name.split(' ')[0];
  return (
    <div className="page-gutter py-6 md:py-12 print:p-0">
      <div data-print-hide className="flex flex-col gap-4 print:hidden">
        <Link to="/" className="inline-flex min-h-11 items-center gap-2 self-start font-semibold text-teal hover:text-teal-ink">
          <ArrowLeft aria-hidden className="size-5" />
          Home
        </Link>
        <div className="max-w-2xl">
          <h1 className="text-page-sm md:text-page">Home readings</h1>
          <p className="mt-2 text-ink-2">
            Blood pressure, sugar, weight and temperature checked at home for {p.name}, ready to show the doctor at the visit. CareVault keeps the numbers as you type them; it does not judge them.
          </p>
        </div>
        <p id="readings-storage-note" className="max-w-2xl rounded-panel bg-amber-tint px-4 py-3 text-ink">
          <span className="font-semibold">Kept in this browser and saved in backups.</span> The readings stay on this device, for {first} only, and are not in share links. A backup from Settings includes them; &ldquo;Save a copy&rdquo; below makes a file for the doctor.
        </p>
        {notKept && <p role="status" className="max-w-2xl text-amber-ink">This browser would not keep the readings. They last until the page is closed; save a copy to keep them.</p>}

        {alertFor && <DangerPanel reading={alertFor} profile={p} onClose={() => setAlertFor(null)} />}

        <section ref={formRef} aria-labelledby="readings-form-title" className="scroll-mt-24 rounded-card border border-line bg-surface px-5 py-5 shadow-card md:px-6">
          <h2 id="readings-form-title" className="section-title">{editing ? 'Change the reading' : 'Add a reading'}</h2>
          <div className="mt-4">
            <ReadingForm key={formKey} initial={editing ? draftOf(editing) : emptyDraft()} editingId={editing?.id ?? null} onSave={onSave} onCancel={editing ? cancelEdit : undefined} />
          </div>
        </section>

        <SegmentedControl<View>
          label="Show the readings"
          className="self-start"
          options={[{ value: 'days', label: 'By day' }, { value: 'charts', label: 'Charts' }, { value: 'visit', label: 'For the visit' }]}
          value={view}
          onChange={setView}
        />
      </div>

      {view === 'days' && <ByDay readings={readings} onEdit={startEdit} onDelete={setDeleting} />}
      {view === 'charts' && <Charts readings={readings} today={today} period={period} setPeriod={setPeriod} />}
      {view === 'visit' && (
        <>
          <div data-print-hide className="mt-6 flex flex-col gap-3 print:hidden">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button icon={<Printer aria-hidden className="size-5" />} onClick={() => window.print()}>Print the page</Button>
              <Button variant="secondary" icon={<Copy aria-hidden className="size-5" />} aria-describedby="readings-copy-note" onClick={() => void copy()}>Copy as text</Button>
            </div>
            <p id="readings-copy-note" className="max-w-2xl text-secondary text-ink-3">
              Copy as text puts {first}&apos;s readings on this device&apos;s clipboard, ready to paste into WhatsApp. Other apps can read the clipboard: paste it only where you mean to send it.
            </p>
          </div>
          <VisitPage profile={p} summary={summary} today={today} />
        </>
      )}

      <section data-print-hide aria-labelledby="readings-files-title" className="mt-8 max-w-2xl print:hidden">
        <h2 id="readings-files-title" className="font-sans text-card-sm font-semibold md:text-card">Save a copy</h2>
        <p className="mt-2 text-ink-2">A file to keep, to move the readings to another phone, or to send to the doctor. The file has {first}&apos;s readings in it: keep it as you would a report.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button variant="secondary" icon={<Download aria-hidden className="size-5" />} disabled={readings.length === 0} onClick={exportJson}>Save a copy (file to add back)</Button>
          <Button variant="secondary" icon={<Download aria-hidden className="size-5" />} disabled={readings.length === 0} onClick={exportCsv}>Download for the doctor (CSV)</Button>
          <label className={buttonClasses({ variant: 'secondary', className: 'cursor-pointer focus-within:ring-[3px] focus-within:ring-teal/30' })}>
            <FileUp aria-hidden className="size-5" />
            <span>Add from a saved copy</span>
            <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void importFile(e)} />
          </label>
        </div>
        <p className="mt-2 text-secondary text-ink-3">Adding from a copy keeps the readings already here; one that is already here is not added twice.</p>
      </section>

      <ConfirmDialog
        open={!!deleting}
        title="Delete this reading?"
        message={deleting ? `${formatDate(deleting.at)}, ${formatTime(deleting.at)}: ${readingParts(deleting).join('; ')}. This cannot be undone.` : undefined}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function DangerPanel({ reading, profile, onClose }: { reading: Reading; profile: Profile; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The panel takes the focus, so a screen reader reads it first.
  useEffect(() => heading.current?.focus(), [reading]);
  const parts = dangerousParts(reading);
  return (
    <section role="alert" aria-labelledby="readings-danger-title" className="max-w-2xl rounded-card border-2 border-red-line bg-red-tint p-5 md:p-6">
      <h2 id="readings-danger-title" ref={heading} tabIndex={-1} className="flex items-center gap-2 text-[length:calc(22px*var(--text-scale))] font-semibold text-red-ink outline-none">
        <Siren aria-hidden className="size-6 shrink-0" />
        If {feels(profile)} unwell, call {EMERGENCY_NUMBER} or {AMBULANCE_NUMBER}
      </h2>
      <p className="mt-2 text-[length:calc(18px*var(--text-scale))] text-ink">
        You recorded {parts.join(' and ')}. If {feels(profile)} unwell now, call {EMERGENCY_NUMBER} for emergency help or {AMBULANCE_NUMBER} for an ambulance.
      </p>
      <EmergencyNumbers className="mt-3" />
      <p className="mt-3 text-ink-2">CareVault does not judge readings. The doctor can say what this one means.</p>
      <Button className="mt-3" variant="quiet" onClick={onClose}>Close this message</Button>
    </section>
  );
}

function ByDay({ readings, onEdit, onDelete }: { readings: Reading[]; onEdit: (r: Reading) => void; onDelete: (r: Reading) => void }) {
  if (readings.length === 0) {
    return (
      <EmptyState className="mt-6" level={2} title="No reading yet">
        A reading saved above shows here, by day, and on the charts.
      </EmptyState>
    );
  }
  return (
    <section aria-labelledby="readings-days-title" className="mt-6">
      <h2 id="readings-days-title" className="sr-only">Readings by day</h2>
      <div className="flex flex-col gap-5">
        {groupByDay(readings).map((g) => (
          <section key={g.day} aria-labelledby={`day-${g.day}`} className="rounded-card border border-line bg-surface px-5 py-4 shadow-card md:px-6">
            <h3 id={`day-${g.day}`} className="font-sans text-card-sm font-semibold text-ink">{formatWeekdayDate(g.day)} {g.day.slice(0, 4)}</h3>
            <ul className="mt-2 flex flex-col divide-y divide-line">
              {g.readings.map((r) => {
                const when = `${formatDate(r.at)}, ${formatTime(r.at)}`;
                return (
                  <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">{formatTime(r.at)}</p>
                      <ul aria-label={`Reading at ${when}`} className="text-ink-2">
                        {r.bp && <li>Blood pressure <span className="font-semibold text-ink">{r.bp.systolic}/{r.bp.diastolic}</span> mmHg{r.bp.pulse !== undefined && <>, pulse <span className="font-semibold text-ink">{r.bp.pulse}</span></>}</li>}
                        {r.sugar && <li>Sugar <span className="font-semibold text-ink">{r.sugar.value}</span> mg/dL, {sugarContextLabel(r.sugar.context).toLowerCase()}</li>}
                        {r.weightKg !== undefined && <li>Weight <span className="font-semibold text-ink">{fmt(r.weightKg, 1)}</span> kg</li>}
                        {r.temperature && <li>Temperature <span className="font-semibold text-ink">{fmt(r.temperature.value, 1)}</span> °{r.temperature.unit}</li>}
                        {r.note && <li className="text-ink-3">Note: {r.note}</li>}
                      </ul>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button size="sm" variant="secondary" icon={<Pencil aria-hidden className="size-4" />} aria-label={`Change the reading of ${when}`} onClick={() => onEdit(r)}>Change</Button>
                      <Button size="sm" variant="quiet" icon={<Trash2 aria-hidden className="size-4" />} aria-label={`Delete the reading of ${when}`} onClick={() => onDelete(r)}>Delete</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

function Charts({ readings, today, period, setPeriod }: { readings: Reading[]; today: string; period: Period; setPeriod: (p: Period) => void }) {
  const kinds = seriesByKind(inLastDays(readings, period, today));
  const from = addDays(today, -(period - 1));
  return (
    <section aria-labelledby="readings-charts-title" className="mt-6 rounded-card border border-line bg-surface px-5 py-5 shadow-card md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="readings-charts-title" className="font-sans text-card-sm font-semibold md:text-card">Charts, last {period} days</h2>
        <SegmentedControl<string> label="How many days" options={PERIODS.map((n) => ({ value: String(n), label: `${n} days` }))} value={String(period)} onChange={(v) => setPeriod(Number(v) as Period)} />
      </div>
      <p className="mt-2 text-secondary text-ink-3">Each line shows the numbers as recorded, with their lowest, highest and average. There is no target line: the doctor sets that.</p>
      {kinds.length === 0 ? (
        <p className="mt-4 text-ink-2">No reading in the last {period} days.</p>
      ) : (
        <div className="mt-5 grid gap-8 lg:grid-cols-2">
          {kinds.map((k) => <ReadingChart key={k.kind} kind={k} from={from} to={today} idPrefix="chart" />)}
        </div>
      )}
    </section>
  );
}

function VisitPage({ profile: p, summary: s, today }: { profile: Profile; summary: ReturnType<typeof visitSummary>; today: string }) {
  const age = ageFrom(p.birthYear, today);
  const cell = 'py-1.5 pr-3 print:py-0.5';
  return (
    <article aria-labelledby="readings-visit-title" className="mx-auto mt-6 max-w-[900px] rounded-card bg-surface px-5 py-8 shadow-card md:px-12 md:py-10 print:mt-0 print:max-w-none print:rounded-none print:p-0 print:text-[9pt] print:shadow-none">
      <h2 id="readings-visit-title" className="text-page-sm md:text-[length:calc(30px*var(--text-scale))] print:text-[16pt]">
        Home readings: {p.name}{age !== null ? `, ${age}` : ''}
      </h2>
      <p className="mt-1 text-ink-2">Last {VISIT_DAYS} days, {formatDate(s.from)} to {formatDate(s.to)}.</p>

      {s.readings.length === 0 ? <p className="mt-4 text-ink-2">No reading recorded in these days.</p> : (
        <>
          <table aria-label="Summary of the last 30 days" className="mt-5 w-full text-left print:mt-3">
            <thead>
              <tr className="border-b border-line text-secondary text-ink-3">
                <th scope="col" className={`${cell} font-semibold`}>What</th>
                <th scope="col" className={`${cell} font-semibold`}>Readings</th>
                <th scope="col" className={`${cell} font-semibold`}>Lowest to highest, as recorded</th>
                <th scope="col" className={`${cell} font-semibold`}>Average</th>
              </tr>
            </thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={rowName(r)} className="border-b border-line last:border-0">
                  <th scope="row" className={`${cell} font-semibold text-ink`}>{rowName(r)}</th>
                  <td className={cell}>{r.stats.count}</td>
                  <td className={cell}>{r.stats.min === r.stats.max ? fmt(r.stats.min, r.decimals) : `${fmt(r.stats.min, r.decimals)} to ${fmt(r.stats.max, r.decimals)}`} {r.unit}</td>
                  <td className={cell}>{fmt(r.stats.average, r.decimals)} {r.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-6 grid gap-6 sm:grid-cols-2 print:mt-3 print:grid-cols-2 print:gap-3">
            {s.kinds.map((k) => <ReadingChart key={k.kind} kind={k} from={s.from} to={s.to} compact idPrefix="visit" />)}
          </div>

          <table aria-label="Each reading" className="mt-6 w-full text-left text-secondary print:mt-3 print:text-[8pt]">
            <thead>
              <tr className="border-b border-line text-ink-3">
                {['Date', 'Time', 'Blood pressure', 'Pulse', 'Sugar (mg/dL)', 'Weight', 'Temperature', 'Note'].map((h) => <th key={h} scope="col" className={`${cell} font-semibold`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {[...s.readings].reverse().map((r) => (
                <tr key={r.id} className="border-b border-line align-top last:border-0">
                  <td className={cell}>{formatDate(r.at)}</td>
                  <td className={cell}>{formatTime(r.at)}</td>
                  <td className={cell}>{r.bp ? `${r.bp.systolic}/${r.bp.diastolic}` : ''}</td>
                  <td className={cell}>{r.bp?.pulse ?? ''}</td>
                  <td className={cell}>{r.sugar ? `${r.sugar.value}, ${sugarContextLabel(r.sugar.context).toLowerCase()}` : ''}</td>
                  <td className={cell}>{r.weightKg !== undefined ? `${fmt(r.weightKg, 1)} kg` : ''}</td>
                  <td className={cell}>{r.temperature ? `${fmt(r.temperature.value, 1)} °${r.temperature.unit}` : ''}</td>
                  <td className={`${cell} [overflow-wrap:anywhere]`}>{r.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <footer className="mt-8 border-t border-line pt-3 text-secondary text-ink-3 print:mt-4 print:text-[7.5pt]">
        <p>{VISIT_CLOSING}</p>
        <p data-print-hide className="mt-2 print:hidden">
          The full record for the doctor is on the <Link to="/passport" className={link}>Passport</Link>.
        </p>
      </footer>
    </article>
  );
}
