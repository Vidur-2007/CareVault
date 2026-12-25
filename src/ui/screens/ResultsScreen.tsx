// Test results over time (/passport/results): one card per test, from results the user has
// checked or corrected, with a small chart, the values with their source, the change since the
// previous result, and the range as printed on the report. Results read automatically and not yet
// checked are counted and linked to their report; they are never drawn. Checked results whose
// report has no date are listed in their own group, with a link to add the date.
import { ArrowLeft, FileText, Plus, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { ErrorPanel } from '../components/ErrorPanel';
import { Pill } from '../components/Pill';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { formatDate } from '../lib/format';
import { AddResultDialog } from './results/AddResultDialog';
import { againstPrintedRange, buildSeries, changeText, formatResult, hasLimits, lastMeasured, RESULTS_NOTE, undatedChecked, waitingForCheck, type Series } from './results/resultsText';
import { TrendChart } from './results/TrendChart';
import { baselineText } from './results/baseline';

export function ResultsScreen() {
  useDocumentTitle('Test results');
  const { profile, today } = useProfile();
  const pid = profile!.id;
  const labs = useServiceQuery((s) => s.labs.list(pid), [pid]);
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const [adding, setAdding] = useState(false);

  const all = labs.data ?? [];
  const series = buildSeries(all);
  const waiting = waitingForCheck(all);
  const undated = undatedChecked(all);
  const titleOf = (id: string | null) => (id ? documents.data?.find((d) => d.id === id)?.title ?? 'the report' : null);
  const waitingDocs = [...new Set(waiting.map((r) => r.documentId).filter((d): d is string => d !== null))];

  return (
    <div className="page-gutter py-6 md:py-12">
      <Link to="/passport" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Passport
      </Link>
      <header className="mt-2 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-page-sm md:text-page">Test results</h1>
          <p className="mt-3 max-w-2xl text-ink-2">{RESULTS_NOTE}</p>
        </div>
        <Button icon={<Plus aria-hidden className="size-5" />} onClick={() => setAdding(true)}>Add a result</Button>
      </header>

      {waitingDocs.length > 0 && (
        <Card tone="action" className="mt-6" as="section" aria-labelledby="waiting-title">
          <h2 id="waiting-title" className="flex items-center gap-2 font-sans text-card-sm font-semibold">
            <TriangleAlert aria-hidden className="size-5 text-amber-ink" />
            {waiting.length === 1 ? '1 result waits for a check' : `${waiting.length} results wait for a check`}
          </h2>
          <p className="mt-1 text-ink-2">They were read automatically and are not shown below until you check them against the report.</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {waitingDocs.map((id) => (
              <li key={id}><Button size="sm" variant="secondary" to={`/records/${id}#results`}>Check {titleOf(id)}</Button></li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mt-8">
        {labs.loading ? (
          <SkeletonList count={3} label="Loading test results" />
        ) : labs.error ? (
          <ErrorPanel title="The results could not be loaded" message={labs.error.message} onRetry={labs.reload} />
        ) : series.length === 0 && undated.length === 0 ? (
          <EmptyState level={2} icon={<FileText aria-hidden />} title="No checked results yet" action={<Button onClick={() => setAdding(true)}>Add a result</Button>}>
            Open a lab report in Records and read its values, or add a result from a paper report.
          </EmptyState>
        ) : (
          <ul aria-label="Tests" className="grid gap-6 wide:grid-cols-2">
            {series.map((s) => <li key={s.key}><SeriesCard series={s} today={today} titleOf={titleOf} /></li>)}
          </ul>
        )}
      </div>

      {!labs.loading && !labs.error && undated.length > 0 && (
        <Card as="section" className="mt-8" aria-labelledby="undated-title">
          <h2 id="undated-title" className="font-sans text-card-sm font-semibold">Checked results without a date</h2>
          <p className="mt-1 text-ink-2">They are not drawn over time until the report has its date.</p>
          <ul className="mt-3 flex flex-col gap-4">
            {undated.map((g) => (
              <li key={g.documentId ?? 'typed'}>
                <p className="font-semibold text-ink">{titleOf(g.documentId) ?? 'Typed in, no report'}</p>
                <ul className="mt-1 flex flex-col gap-0.5 text-ink-2">
                  {g.results.map((r) => <li key={r.id}>{r.analyte}: {formatResult(r)} {r.unit}</li>)}
                </ul>
                {g.documentId && (
                  <Link to={`/records/${g.documentId}#date`} className="mt-1 inline-flex min-h-11 items-center font-semibold text-teal hover:text-teal-ink">
                    Add the date of {titleOf(g.documentId)}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <AddResultDialog open={adding} onClose={() => setAdding(false)} profileId={pid} documentId={null} today={today} />
    </div>
  );
}

function SeriesCard({ series: s, today, titleOf }: { series: Series; today: string; titleOf: (id: string | null) => string | null }) {
  const id = `series-${s.key.replace(/[^a-z0-9]/gi, '-')}`;
  const where = againstPrintedRange(s.latest);
  const change = changeText(s);
  return (
    <Card as="article" aria-labelledby={id} className="h-full">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={id} className="font-sans text-card-sm font-semibold">
          {s.analyte}
          {s.otherUnits.length > 0 && <span className="text-secondary font-normal text-ink-3"> · in {s.unit}</span>}
        </h2>
        {where && where !== 'within' && <Pill tone="amber">{where === 'above' ? 'Above printed range' : 'Below printed range'}</Pill>}
      </div>
      <p className="mt-2 text-[length:calc(28px*var(--text-scale))] font-semibold leading-tight text-ink">
        {formatResult(s.latest)} <span className="text-[length:calc(18px*var(--text-scale))] font-normal text-ink-2">{s.unit}</span>
      </p>
      <p className="text-ink-2">{lastMeasured(s.latest.date, today)}</p>
      {change && <p className="text-ink-2">{change}</p>}
      <p className="mt-1 text-secondary text-ink-2">{baselineText(s)}</p>
      {s.latest.referenceText && <p className="mt-1 text-secondary text-ink-3">Range printed on the report: {s.latest.referenceText}</p>}
      {hasLimits(s) && <p className="mt-1 text-secondary text-ink-3">A result printed as a limit, such as &gt;8, is drawn at the limit with a dashed ring.</p>}
      {s.otherUnits.length > 0 && <p className="mt-1 text-secondary text-ink-3">Also recorded in {s.otherUnits.join(', ')}: shown separately, never mixed.</p>}

      <div className="mt-4"><TrendChart series={s} /></div>

      <table className="mt-4 w-full text-left">
        <caption className="sr-only">{s.analyte} results</caption>
        <thead>
          <tr className="border-b border-line text-secondary text-ink-3">
            <th scope="col" className="py-2 pr-3 font-semibold">Date</th>
            <th scope="col" className="py-2 pr-3 font-semibold">Result</th>
            <th scope="col" className="py-2 font-semibold">From</th>
          </tr>
        </thead>
        <tbody>
          {[...s.points].reverse().map((p) => (
            <tr key={p.id} className="border-b border-line align-top last:border-0">
              <td className="py-2 pr-3 text-ink">{formatDate(p.date)}</td>
              <td className="py-2 pr-3 text-ink">
                {formatResult(p)} {s.unit}
                {p.status === 'corrected' && <span className="block text-secondary text-ink-3">Corrected by you</span>}
              </td>
              <td className="py-2 text-ink-2">
                {p.documentId ? (
                  <Link to={`/records/${p.documentId}`} className="inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">{titleOf(p.documentId)}</Link>
                ) : 'Typed from a paper report'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
