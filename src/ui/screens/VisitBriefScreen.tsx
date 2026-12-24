// Visit brief (/passport/visit-brief): one printable page that gathers, for the next visit, what
// the doctor may want to see: questions, what to discuss (unconfirmed medicines, unfinished
// prescription reviews, possible duplicate ingredients), the medicines now and recent changes,
// recent checked test results with their change, the reports to bring, and what is missing from
// the record, each with a link named for its task to the one record (or a list of only those) that
// needs it. It collects and lists; it does not interpret or advise.
import { ArrowLeft, Plus, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { DocumentRecord } from '../../contract/types';
import { PASSPORT_DISCLAIMER } from '../components/PassportView';
import { Button } from '../components/Button';
import { ErrorPanel } from '../components/ErrorPanel';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { CHANGE_LABEL, changeDates, changeText as recentChangeText, unresolvedText } from '../lib/changes';
import { owned } from '../lib/records';
import { ageFrom, formatDate, formatLongDate, formatTime, formatWeekday } from '../lib/format';
import { KIND_LABEL } from '../lib/labels';
import { completenessChecks, FROM_BRIEF, suggestedReports } from './passport/completeness';
import { howTaken } from './passport/passportText';
import { offeredRows } from './review/reviewText';
import { buildSeries, changeText, formatResult, rangeLabel, recentSeries, waitingForCheck } from './results/resultsText';
import { FindingsList } from '../components/FindingsList';
import { passportFindings } from '../../contract/safetyFindings';

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-7 break-inside-avoid print:mt-4">
      <h2 id={id} className="font-sans text-[length:calc(20px*var(--text-scale))] font-semibold text-ink print:text-[12.5pt]">{title}</h2>
      <div className="mt-2 text-ink-2">{children}</div>
    </section>
  );
}

export function VisitBriefScreen() {
  useDocumentTitle('Visit brief');
  const { profile, prescribers, today } = useProfile();
  const p = profile!;
  const pid = p.id;
  const visit = useServiceQuery((s) => s.visits.next(pid), [pid]);
  const live = useServiceQuery((s) => s.passport.live(pid), [pid]);
  const routine = useServiceQuery((s) => s.routine.list(pid), [pid]);
  const labs = useServiceQuery((s) => s.labs.list(pid), [pid]);
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const attention = useServiceQuery((s) => s.attention.list(pid), [pid]);
  // The newest prescription of each doctor: its review, if it still has questions without an answer.
  const latestRx = Object.values(
    owned(documents.data ?? []).filter((d) => d.kind === 'prescription' && d.prescriberId).reduce<Record<string, DocumentRecord>>((acc, d) => {
      const seen = acc[d.prescriberId!];
      if (!seen || (d.clinicalDate ?? '') > (seen.clinicalDate ?? '')) acc[d.prescriberId!] = d;
      return acc;
    }, {}),
  );
  const reviews = useServiceQuery(
    async (s) => (await Promise.all(latestRx.map(async (d) => ({ doc: d, open: offeredRows((await s.routine.proposalFor(d.id))?.rows ?? [], true).length })))).filter((r) => r.open > 0),
    [pid, latestRx.map((d) => d.id).join(',')],
    { enabled: documents.data !== undefined },
  );
  const share = useServiceAction((s, visitId: string, ids: string[]) => s.visits.setSharedDocuments(visitId, ids), { success: 'Added to the visit' });

  const loading = visit.loading || live.loading || routine.loading || labs.loading || documents.loading;
  const error = visit.error ?? live.error ?? routine.error ?? labs.error ?? documents.error;

  const back = (
    <Link to="/passport" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
      <ArrowLeft aria-hidden className="size-5" />
      Passport
    </Link>
  );
  // While loading, the page keeps the same frame as the brief (the back link, then the article
  // with its h1), so the heading stays the same element when the data arrives.
  if (loading || error) {
    return (
      <div className="page-gutter py-6 md:py-12 print:p-0">
        <div data-print-hide className="flex flex-col gap-3 print:hidden sm:flex-row sm:items-center sm:justify-between">{back}</div>
        <article aria-labelledby="brief-title" className="mx-auto mt-4 max-w-[900px] rounded-card bg-surface px-5 py-8 shadow-card md:px-12 md:py-10">
          <h1 id="brief-title" className="text-page-sm md:text-[length:calc(34px*var(--text-scale))]">Visit brief</h1>
          {loading
            ? <div className="mt-6"><SkeletonList count={3} label="Preparing the brief" /></div>
            : <ErrorPanel className="mt-6" title="The brief could not be prepared" message={error?.message} onRetry={() => { visit.reload(); live.reload(); }} />}
        </article>
      </div>
    );
  }

  const v = visit.data ?? null;
  const passport = live.data!;
  const doctor = v ? prescribers.find((x) => x.id === v.prescriberId) : undefined;
  const docs = owned(documents.data ?? []);
  const selected = v ? docs.filter((d) => v.sharedDocumentIds.includes(d.id)) : [];
  const suggestions = v ? suggestedReports(docs, today, v.sharedDocumentIds) : [];
  const series = recentSeries(buildSeries(labs.data ?? []), today);
  const waiting = waitingForCheck(labs.data ?? []).length;
  const missing = completenessChecks({
    profile: p, passport, routine: routine.data ?? [], documents: docs, attention: attention.data ?? [], labs: labs.data ?? [], visit: v, today,
  }).filter((c) => !c.done && c.id !== 'visit');
  const age = ageFrom(p.birthYear, today);
  const toDiscuss = (passport.unresolved ?? []).length + passport.unconfirmed.length + (reviews.data ?? []).length;
  const findings = passportFindings(passport);

  return (
    <div className="page-gutter py-6 md:py-12 print:p-0">
      <div data-print-hide className="flex flex-col gap-3 print:hidden sm:flex-row sm:items-center sm:justify-between">
        {back}
        <Button icon={<Printer aria-hidden className="size-5" />} onClick={() => window.print()}>Print the brief</Button>
      </div>

      <article aria-labelledby="brief-title" className="mx-auto mt-4 max-w-[900px] rounded-card bg-surface px-5 py-8 shadow-card md:px-12 md:py-10 print:max-w-none print:rounded-none print:p-0 print:text-[10pt] print:shadow-none">
        <h1 id="brief-title" className="text-page-sm md:text-[length:calc(34px*var(--text-scale))] print:text-[20pt]">Visit brief</h1>
        <p className="mt-1 font-semibold text-ink-2">
          {p.name}{age !== null ? `, ${age}` : ''} · prepared {formatDate(today)}{p.caregiverName && p.relation !== 'Myself' ? ` by ${p.caregiverName}` : ''}
        </p>
        <p className="mt-1 text-ink-2">
          {v ? `For the visit${doctor ? ` with ${doctor.name}${doctor.specialty ? `, ${doctor.specialty.toLowerCase()}` : ''}` : ''}, ${formatWeekday(v.at)}, ${formatLongDate(v.at)} at ${formatTime(v.at)}`
            : <>No visit is planned. <Link to="/passport#visit-title" className="font-semibold text-teal underline underline-offset-4 print:no-underline">Add the next visit</Link> to choose reports for it.</>}
        </p>

        <Block id="brief-allergies" title="Allergies">
          {passport.allergies.state === 'listed' ? (
            <ul className="flex flex-col gap-0.5 font-semibold text-red-ink">{passport.allergies.items.map((a) => <li key={a}>{a}</li>)}</ul>
          ) : passport.allergies.state === 'none_known' ? (
            <p className="font-semibold text-ink">No known allergies</p>
          ) : (
            <p><span className="font-semibold text-ink">Not recorded.</span> Allergies have not been entered; this is not the same as no allergies.</p>
          )}
        </Block>

        <Block id="brief-findings" title="Safety findings">
          <FindingsList findings={findings} />
        </Block>

        <Block id="brief-questions" title="Questions for the doctor">
          {v && v.questions.length ? <ol className="list-decimal pl-6">{v.questions.map((q) => <li key={q.id} className="py-0.5 text-ink">{q.text}</li>)}</ol>
            : <p>No questions saved yet. Add them on the Passport.</p>}
        </Block>

        <Block id="brief-discuss" title="To discuss">
          {toDiscuss === 0 ? <p>Nothing is waiting for an answer.</p> : (
            <ul className="flex flex-col gap-1 text-ink">
              {(passport.unresolved ?? []).map((u, i) => <li key={`${u.documentId}-${i}`}>On a prescription, not settled: <span className="font-semibold">{unresolvedText(u)}</span></li>)}
              {passport.unconfirmed.map((u) => <li key={u.productName}>Current use not confirmed: <span className="font-semibold">{u.productName}</span></li>)}
              {(reviews.data ?? []).map((r) => (
                <li key={r.doc.id}>
                  {`${r.open === 1 ? '1 medicine' : `${r.open} medicines`} on the prescription of ${formatDate(r.doc.clinicalDate ?? r.doc.addedAt)} not answered yet. `}
                  <Link to={`/records/${r.doc.id}/review`} className="font-semibold text-teal underline underline-offset-4 print:no-underline">Review changes</Link>
                </li>
              ))}
            </ul>
          )}
        </Block>

        <Block id="brief-medicines" title="Medicines now">
          {passport.currentMedicines.length === 0 ? <p>No medicine is recorded as taken.</p> : (
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {(routine.data ?? []).filter((m) => m.status === 'taking' && !m.legacyReviewPending).sort((a, b) => a.productName.localeCompare(b.productName)).map((m) => (
                <li key={m.id}><span className="font-semibold text-ink">{m.productName}</span>: {howTaken(m)}</li>
              ))}
            </ul>
          )}
          {passport.recentChanges.length > 0 && (
            <>
              <h3 className="mt-3 font-semibold text-ink">Changes in the last 90 days</h3>
              <ul className="mt-1 flex flex-col gap-0.5">
                {passport.recentChanges.map((c, i) => <li key={`${c.on}-${i}`}>{CHANGE_LABEL[c.kind]}: {recentChangeText(c)} · {changeDates(c)}</li>)}
              </ul>
            </>
          )}
        </Block>

        <Block id="brief-results" title="Test results, last 12 months">
          {series.length === 0 ? <p>No checked results from the last 12 months.</p> : (
            <table className="w-full text-left">
              <thead><tr className="border-b border-line text-secondary text-ink-3"><th scope="col" className="py-1.5 pr-3 font-semibold">Test</th><th scope="col" className="py-1.5 pr-3 font-semibold">Latest</th><th scope="col" className="py-1.5 font-semibold">Change</th></tr></thead>
              <tbody>
                {series.map((s) => (
                  <tr key={s.key} className="border-b border-line align-top last:border-0">
                    <th scope="row" className="py-1.5 pr-3 text-left font-semibold text-ink">{s.analyte}</th>
                    <td className="py-1.5 pr-3 text-ink">
                      {formatResult(s.latest)} {s.unit}, {formatDate(s.latest.date)}
                      {rangeLabel(s.latest) && <span className="block text-secondary text-ink-3">{s.latest.referenceText}: {rangeLabel(s.latest)!.toLowerCase()}</span>}
                    </td>
                    <td className="py-1.5">{changeText(s) ?? 'First result recorded'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {waiting > 0 && <p className="mt-2">{waiting === 1 ? '1 result was read automatically and is not checked yet.' : `${waiting} results were read automatically and are not checked yet.`} <Link to="/passport/results" className="font-semibold text-teal underline underline-offset-4 print:no-underline">Test results</Link></p>}
        </Block>

        <Block id="brief-reports" title="Reports to bring">
          {selected.length === 0 ? <p>No reports are chosen for this visit.</p> : (
            <ul className="flex flex-col gap-0.5">{selected.map((d) => <li key={d.id}><span className="font-semibold text-ink">{d.title}</span>, {KIND_LABEL[d.kind]}, {d.clinicalDate ? formatDate(d.clinicalDate) : 'date not known'}</li>)}</ul>
          )}
          {suggestions.length > 0 && (
            <div data-print-hide className="mt-3 print:hidden">
              <p className="text-secondary font-semibold text-ink-3">Recent reports not chosen yet</p>
              <ul aria-label="Recent reports not chosen yet" className="mt-1 flex flex-col gap-2">
                {suggestions.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-panel bg-surface-muted px-4 py-2">
                    <span className="text-ink">{d.title}, {formatDate(d.clinicalDate!)}</span>
                    <Button size="sm" variant="secondary" icon={<Plus aria-hidden className="size-4" />} loading={share.pending}
                      aria-label={`Add ${d.title} to the visit`} onClick={() => void share.run(v!.id, [...v!.sharedDocumentIds, d.id])}>Add to the visit</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Block>

        {missing.length > 0 && (
          <Block id="brief-missing" title="Missing from the record">
            <ul className="flex flex-col gap-1">
              {missing.map((c) => (
                <li key={c.id}>
                  <span className="font-semibold text-ink">{c.label}:</span> {c.detail}{' '}
                  <Link to={c.to} state={FROM_BRIEF} data-print-hide className="font-semibold text-teal underline underline-offset-4 print:hidden">{c.action}</Link>
                </li>
              ))}
            </ul>
          </Block>
        )}

        <footer className="mt-8 border-t border-line pt-3 text-secondary text-ink-3 print:text-[8pt]">{PASSPORT_DISCLAIMER}</footer>
      </article>
    </div>
  );
}
