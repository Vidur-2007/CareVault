// Second-opinion package (/passport/second-opinion): a printable summary to take to another doctor,
// with the question to ask, the patient's essentials, medicines, recent checked results, every
// prescription and what it listed, and the reports the user chooses. The originals of the chosen
// reports can be downloaded one by one. It gathers; it does not interpret.
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { DocumentRecord } from '../../contract/types';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { ErrorPanel } from '../components/ErrorPanel';
import { PASSPORT_DISCLAIMER } from '../components/PassportView';
import { SkeletonList } from '../components/Skeleton';
import { useProfile, useServices, useToast } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { toServiceError } from '../hooks/toServiceError';
import { ageFrom, formatDate } from '../lib/format';
import { unresolvedText } from '../lib/changes';
import { KIND_LABEL } from '../lib/labels';
import { owned, uncheckedNote } from '../lib/records';
import { howTaken } from './passport/passportText';
import { buildSeries, changeText, formatResult } from './results/resultsText';
import { FindingsList } from '../components/FindingsList';
import { allergiesText, passportFindings } from '../../contract/safetyFindings';

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-6 break-inside-avoid print:mt-3">
      <h2 id={id} className="font-sans text-[length:calc(19px*var(--text-scale))] font-semibold text-ink print:text-[12pt]">{title}</h2>
      <div className="mt-2 text-ink-2">{children}</div>
    </section>
  );
}

const fileName = (d: DocumentRecord, type: string) =>
  `${d.title.replace(/[^A-Za-z0-9 -]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'record'}${d.clinicalDate ? `-${d.clinicalDate}` : ''}.${type.includes('pdf') ? 'pdf' : type.split('/')[1] || 'bin'}`;

export function SecondOpinionScreen() {
  useDocumentTitle('Second-opinion package');
  const services = useServices();
  const toast = useToast();
  const { profile, prescribers, today } = useProfile();
  const p = profile!;
  const pid = p.id;
  const live = useServiceQuery((s) => s.passport.live(pid), [pid]);
  const routine = useServiceQuery((s) => s.routine.list(pid), [pid]);
  const labs = useServiceQuery((s) => s.labs.list(pid), [pid]);
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const records = owned(documents.data ?? []);
  const prescriptions = records.filter((d) => d.kind === 'prescription');
  const lines = useServiceQuery(
    async (s) => Object.fromEntries(await Promise.all(prescriptions.map(async (d) => [d.id, await s.prescriptions.lines(d.id)] as const))),
    [pid, prescriptions.map((d) => d.id).join(',')],
    { enabled: documents.data !== undefined },
  );
  const [question, setQuestion] = useState('');
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const back = (
    <Link to="/passport" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
      <ArrowLeft aria-hidden className="size-5" />
      Passport
    </Link>
  );
  const loading = live.loading || routine.loading || labs.loading || documents.loading || lines.loading;
  const error = live.error ?? routine.error ?? labs.error ?? documents.error ?? lines.error;
  // While loading, the page keeps the same frame as the package (the back link, then the
  // article with its h1), so the heading stays the same element when the data arrives.
  if (loading || error || !live.data) {
    return (
      <div className="page-gutter py-6 md:py-12 print:p-0">
        <div data-print-hide className="flex flex-col gap-4 print:hidden">{back}</div>
        <article aria-labelledby="so-title" className="mx-auto mt-6 max-w-[900px] rounded-card bg-surface px-5 py-8 shadow-card md:px-12 md:py-10">
          <h1 id="so-title" className="text-page-sm md:text-[length:calc(32px*var(--text-scale))]">Second-opinion package</h1>
          {loading
            ? <div className="mt-6"><SkeletonList count={3} label="Preparing the package" /></div>
            : <ErrorPanel className="mt-6" title="The package could not be prepared" message={error?.message} onRetry={live.reload} />}
        </article>
      </div>
    );
  }

  const passport = live.data;
  const reports = records.filter((d) => d.kind !== 'prescription' && d.state === 'filed');
  // By default every filed report is included; the user can untick any.
  const selected = chosen ?? new Set(reports.map((d) => d.id));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };
  const series = buildSeries(labs.data ?? []);
  const doctor = (id: string | null) => prescribers.find((x) => x.id === id);
  const age = ageFrom(p.birthYear, today);
  const included = [...reports, ...prescriptions].filter((d) => selected.has(d.id) || d.kind === 'prescription');

  const download = async (d: DocumentRecord) => {
    setDownloading(d.id);
    try {
      const file = await services.documents.file(d.id);
      const url = URL.createObjectURL(file.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName(d, file.blob.type || file.mimeType);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.show({ message: `The original could not be downloaded. ${toServiceError(err).message}`, tone: 'error' });
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="page-gutter py-6 md:py-12 print:p-0">
      <div data-print-hide className="flex flex-col gap-4 print:hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {back}
          <Button icon={<Printer aria-hidden className="size-5" />} onClick={() => window.print()}>Print the package</Button>
        </div>
        <p className="max-w-2xl text-ink-2">A summary to take to another doctor. Choose the reports to include; their originals can be downloaded below to bring or send with it.</p>
        <label htmlFor="so-question" className="flex max-w-2xl flex-col gap-2 font-semibold text-ink">
          Your question for the doctor (optional)
          <textarea id="so-question" rows={3} value={question} onChange={(e) => setQuestion(e.target.value)}
            className="rounded-button border border-line-strong bg-surface px-4 py-3 font-normal text-ink" />
        </label>
        {reports.length > 0 && (
          <fieldset className="max-w-2xl">
            <legend className="font-semibold text-ink">Reports to include</legend>
            <ul className="mt-2 flex flex-col">
              {reports.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line last:border-0">
                  <Checkbox label={`${d.title}, ${d.clinicalDate ? formatDate(d.clinicalDate) : 'date not known'}`} checked={selected.has(d.id)} onChange={(e) => toggle(d.id, e.target.checked)} className="min-w-0 flex-1" />
                  <Button size="sm" variant="quiet" icon={<Download aria-hidden className="size-4" />} aria-label={`Download the original of ${d.title}`} loading={downloading === d.id} onClick={() => void download(d)}>Original</Button>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
      </div>

      <article aria-labelledby="so-title" className="mx-auto mt-6 max-w-[900px] rounded-card bg-surface px-5 py-8 shadow-card md:px-12 md:py-10 print:mt-0 print:max-w-none print:rounded-none print:p-0 print:text-[10pt] print:shadow-none">
        <h1 id="so-title" className="text-page-sm md:text-[length:calc(32px*var(--text-scale))] print:text-[19pt]">Second-opinion package</h1>
        <p className="mt-1 font-semibold text-ink-2">{p.name}{age !== null ? `, ${age}` : ''} · prepared {formatDate(today)}</p>

        {question.trim() && (
          <Block id="so-question-block" title="Question for the doctor">
            <p className="whitespace-pre-line text-ink">{question.trim()}</p>
          </Block>
        )}

        <Block id="so-essentials" title="Essentials">
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <dt className="font-semibold text-ink">Allergies</dt>
            <dd>{allergiesText(passport.allergies)}</dd>
            <dt className="font-semibold text-ink">Conditions</dt>
            <dd>{passport.conditions.length ? passport.conditions.join(', ') : 'None recorded'}</dd>
            <dt className="font-semibold text-ink">Procedures</dt>
            <dd>{passport.procedures.length ? passport.procedures.join(', ') : 'None recorded'}</dd>
            <dt className="font-semibold text-ink">Blood group</dt>
            <dd>{p.bloodGroup || 'Not recorded'}</dd>
          </dl>
        </Block>

        <Block id="so-findings" title="Safety findings">
          <FindingsList findings={passportFindings(passport)} />
        </Block>

        <Block id="so-medicines" title="Medicines now">
          <ul className="flex flex-col gap-0.5">
            {(routine.data ?? []).filter((m) => m.status === 'taking' && !m.legacyReviewPending).sort((a, b) => a.productName.localeCompare(b.productName)).map((m) => (
              <li key={m.id}><span className="font-semibold text-ink">{m.productName}</span>: {howTaken(m)}{doctor(m.prescriberId) ? ` · ${doctor(m.prescriberId)!.name}` : ''}</li>
            ))}
          </ul>
          {(passport.unresolved ?? []).length > 0 && <p className="mt-2">On a prescription, not settled: {passport.unresolved!.map(unresolvedText).join('; ')}.</p>}
          {passport.unconfirmed.length > 0 && <p className="mt-2">Current use not confirmed: {passport.unconfirmed.map((u) => u.productName).join(', ')}.</p>}
        </Block>

        <Block id="so-results" title="Test results">
          {series.length === 0 ? <p>No checked results.</p> : (
            <ul className="flex flex-col gap-0.5">
              {series.map((s) => (
                <li key={s.key}>
                  <span className="font-semibold text-ink">{s.analyte}</span>: {s.points.map((pt) => `${formatResult(pt)} (${formatDate(pt.date)})`).join(', ')} {s.unit}
                  {changeText(s) ? ` · ${changeText(s)}` : ''}{s.latest.referenceText ? ` · printed range ${s.latest.referenceText}` : ''}
                </li>
              ))}
            </ul>
          )}
        </Block>

        <Block id="so-prescriptions" title="Prescriptions">
          {prescriptions.length === 0 ? <p>No prescriptions in the records.</p> : (
            <ul className="flex flex-col gap-2">
              {[...prescriptions].sort((a, b) => (b.clinicalDate ?? '').localeCompare(a.clinicalDate ?? '')).map((d) => (
                <li key={d.id}>
                  <span className="font-semibold text-ink">{d.clinicalDate ? formatDate(d.clinicalDate) : 'Date not known'} · {doctor(d.prescriberId)?.name ?? 'No doctor recorded'}</span>
                  <span className="block">{(lines.data?.[d.id] ?? []).map((l) => `${l.productName} (${howTaken(l)}${uncheckedNote(l)})`).join('; ') || 'No medicines saved from it.'}</span>
                </li>
              ))}
            </ul>
          )}
        </Block>

        <Block id="so-reports" title="Reports included">
          {included.filter((d) => d.kind !== 'prescription').length === 0 ? <p>No reports chosen.</p> : (
            <ul className="flex flex-col gap-0.5">
              {included.filter((d) => d.kind !== 'prescription').map((d) => (
                <li key={d.id}><span className="font-semibold text-ink">{d.title}</span>, {KIND_LABEL[d.kind]}, {d.clinicalDate ? formatDate(d.clinicalDate) : 'date not known'}{d.facility ? `, ${d.facility}` : ''}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-secondary text-ink-3">The original files are brought or sent separately.</p>
        </Block>

        <footer className="mt-8 border-t border-line pt-3 text-secondary text-ink-3 print:text-[8pt]">{PASSPORT_DISCLAIMER}</footer>
      </article>
    </div>
  );
}
