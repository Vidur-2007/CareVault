// The parts of a visit share that follow the passport on the shared page: the visit brief (what
// changed and what to ask), the reports with the values read from them, and test results over
// time. Everything comes from the link itself, frozen when it was made: nothing here reads the
// patient's device. It lists and charts; it does not interpret.
import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Passport, SharedReport } from '../../../contract/types';
import { cx } from '../../lib/cx';
import { formatDate, formatLongDate, formatTime, formatWeekday } from '../../lib/format';
import { CHANGE_LABEL, changeDates, changeText as recentChangeText } from '../../lib/changes';
import { againstPrintedRange, buildSeries, changeText, formatResult, rangeLabel, type Series } from '../results/resultsText';
import { TrendChart } from '../results/TrendChart';
import { ORIGINALS_NOTE, reportMeta, reportSummary, resultsOf } from './visitShareText';

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mx-auto mt-8 w-full max-w-[900px] bg-surface px-5 py-8 shadow-card md:rounded-card md:px-12 md:py-10 print:mt-4 print:break-before-page print:p-0 print:shadow-none">
      <h2 id={id} className="text-page-sm md:text-[length:calc(30px*var(--text-scale))] print:text-[16pt]">{title}</h2>
      <div className="mt-4 text-ink-2">{children}</div>
    </section>
  );
}

function Sub({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-6 break-inside-avoid first:mt-0">
      <h3 className="font-sans text-[length:calc(18px*var(--text-scale))] font-semibold text-ink">{title}</h3>
      <div className="mt-2">{children}</div>
    </div>
  );
}

/** What changed and what to ask, for the visit. */
export function SharedVisitBrief({ passport: p, reports }: { passport: Passport; reports: SharedReport[] }) {
  const series = buildSeries(resultsOf(reports));
  return (
    <Part id="share-brief" title="Visit brief">
      {p.visit && (
        <p className="-mt-2 mb-4 text-ink-3">
          For the visit with {p.visit.prescriberName}{p.visit.specialty ? `, ${p.visit.specialty.toLowerCase()}` : ''}, {formatWeekday(p.visit.at)}, {formatLongDate(p.visit.at)} at {formatTime(p.visit.at)}
        </p>
      )}
      <Sub title="Questions for the doctor">
        {p.questions.length === 0 ? <p>No questions were added.</p> : (
          <ol className="list-decimal pl-6 text-ink">{p.questions.map((q) => <li key={q} className="py-0.5">{q}</li>)}</ol>
        )}
      </Sub>
      <Sub title="Changes in the last 90 days">
        {p.recentChanges.length === 0 ? <p>No medicine was started, changed or stopped.</p> : (
          <ul className="flex flex-col gap-1">
            {p.recentChanges.map((c, i) => (
              <li key={`${c.on}-${i}`}><span className="font-semibold text-ink">{CHANGE_LABEL[c.kind]}:</span> {recentChangeText(c)} <span className="text-ink-3">· {changeDates(c)}</span></li>
            ))}
          </ul>
        )}
      </Sub>
      <Sub title="Latest test results">
        {series.length === 0 ? <p>No checked test results in the reports shared.</p> : (
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-line text-secondary text-ink-3">
                <th scope="col" className="py-1.5 pr-3 font-semibold">Test</th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">Latest</th>
                <th scope="col" className="py-1.5 font-semibold">Change</th>
              </tr>
            </thead>
            <tbody>
              {series.map((s) => (
                <tr key={s.key} className="border-b border-line align-top last:border-0">
                  <th scope="row" className="py-1.5 pr-3 text-left font-semibold text-ink">{s.analyte}</th>
                  <td className="py-1.5 pr-3 text-ink">
                    {formatResult(s.latest)} {s.unit}, {formatDate(s.latest.date)}
                    {rangeLabel(s.latest) && <span className="block text-secondary text-ink-3">{s.latest.referenceText}: {rangeLabel(s.latest)!.toLowerCase()}</span>}
                  </td>
                  <td className="py-1.5">{changeText(s) ?? 'One result shared'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Sub>
    </Part>
  );
}

/** The reports, newest first; each opens to what was read from it. */
export function SharedReports({ reports }: { reports: SharedReport[] }) {
  return (
    <Part id="share-reports" title="Reports">
      <p className="-mt-1 text-secondary text-ink-3">{ORIGINALS_NOTE}</p>
      {reports.length === 0 ? <p className="mt-4">No reports were shared.</p> : (
        <ul aria-label="Reports" className="mt-4 divide-y divide-line border-y border-line">
          {reports.map((r) => <li key={r.documentId}><ReportRow report={r} /></li>)}
        </ul>
      )}
    </Part>
  );
}

function ReportRow({ report: r }: { report: SharedReport }) {
  const [open, setOpen] = useState(false);
  const bodyId = `report-${r.documentId}`;
  return (
    <div className="py-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-button py-2 text-left hover:bg-surface-muted print:hidden"
      >
        <span className="min-w-0">
          <span className="block font-semibold text-ink">{r.title}</span>
          <span className="block text-secondary text-ink-3">{reportMeta(r)} · {reportSummary(r)}</span>
        </span>
        <ChevronDown aria-hidden className={cx('size-5 shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>
      {/* On paper the title stays and every report is open. */}
      <p className="hidden font-semibold text-ink print:block">{r.title} <span className="font-normal text-ink-3">· {reportMeta(r)}</span></p>
      <div id={bodyId} className={cx('pb-4 pl-1', open ? 'block' : 'hidden print:block')}>
        {r.results.length > 0 && (
          <table className="w-full text-left">
            <caption className="sr-only">Values read from {r.title}</caption>
            <thead>
              <tr className="border-b border-line text-secondary text-ink-3">
                <th scope="col" className="py-1.5 pr-3 font-semibold">Test</th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">Result</th>
                <th scope="col" className="py-1.5 font-semibold">Range printed</th>
              </tr>
            </thead>
            <tbody>
              {r.results.map((v, i) => {
                const where = againstPrintedRange({ value: v.value, qualifier: v.qualifier, low: v.referenceLow, high: v.referenceHigh });
                return (
                  <tr key={i} className="border-b border-line align-top last:border-0">
                    <th scope="row" className="py-1.5 pr-3 text-left font-normal text-ink">{v.analyte}</th>
                    <td className="py-1.5 pr-3 text-ink">
                      <span className={cx(where && where !== 'within' && 'font-semibold')}>{formatResult(v)} {v.unit}</span>
                      {where === 'above' && <span className="text-ink-3"> · above</span>}
                      {where === 'below' && <span className="text-ink-3"> · below</span>}
                      {v.corrected && <span className="block text-secondary text-ink-3">Corrected by the family</span>}
                    </td>
                    <td className="py-1.5 text-ink-3">{v.referenceText ?? '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {r.medicines.length > 0 && (
          <ul aria-label={`Medicines on ${r.title}`} className="flex flex-col gap-1">
            {r.medicines.map((m, i) => (
              <li key={i}>
                <span className="font-semibold text-ink">{m.productName}</span>{m.instruction && <span>: {m.instruction}</span>}
                {!m.checked && <span className="text-secondary text-ink-3"> · not checked against the paper</span>}
              </li>
            ))}
          </ul>
        )}
        {r.results.length === 0 && r.medicines.length === 0 && <p className="text-ink-3">No values were read from this report. The original is on the patient’s phone.</p>}
        {r.uncheckedResults > 0 && (
          <p className="mt-2 text-secondary text-ink-3">
            {r.uncheckedResults === 1 ? '1 value was' : `${r.uncheckedResults} values were`} read automatically and not checked, so not shared.
          </p>
        )}
      </div>
    </div>
  );
}

/** Each test over time, as the app draws it on the Test results page. */
export function SharedTrends({ reports }: { reports: SharedReport[] }) {
  const series = buildSeries(resultsOf(reports));
  const titleOf = (id: string | null) => reports.find((r) => r.documentId === id)?.title ?? '';
  return (
    <Part id="share-trends" title="Test results over time">
      <p className="-mt-1 text-secondary text-ink-3">From the reports in this link, as checked by the family, with the range printed on each report.</p>
      {series.length === 0 ? <p className="mt-4">No checked test results in the reports shared.</p> : (
        <ul aria-label="Tests" className="mt-5 grid gap-8 md:grid-cols-2 print:grid-cols-2 print:gap-4">
          {series.map((s) => <li key={s.key} className="break-inside-avoid"><TrendCard series={s} titleOf={titleOf} /></li>)}
        </ul>
      )}
    </Part>
  );
}

function TrendCard({ series: s, titleOf }: { series: Series; titleOf: (id: string | null) => string }) {
  const id = `trend-${s.key.replace(/[^a-z0-9]/gi, '-')}`;
  const change = changeText(s);
  return (
    <article aria-labelledby={id}>
      <h3 id={id} className="font-sans text-[length:calc(18px*var(--text-scale))] font-semibold text-ink">
        {s.analyte}
        {s.otherUnits.length > 0 && <span className="text-secondary font-normal text-ink-3"> · in {s.unit}</span>}
      </h3>
      <p className="text-ink-2">
        Latest {formatResult(s.latest)} {s.unit}, {formatDate(s.latest.date)}{change ? ` · ${change}` : ''}
      </p>
      {s.latest.referenceText && <p className="text-secondary text-ink-3">Range printed on the report: {s.latest.referenceText}</p>}
      <div className="mt-3"><TrendChart series={s} /></div>
      <table className="mt-3 w-full text-left text-secondary">
        <caption className="sr-only">{s.analyte} results</caption>
        <thead>
          <tr className="border-b border-line text-ink-3">
            <th scope="col" className="py-1.5 pr-3 font-semibold">Date</th>
            <th scope="col" className="py-1.5 pr-3 font-semibold">Result</th>
            <th scope="col" className="py-1.5 font-semibold">Report</th>
          </tr>
        </thead>
        <tbody>
          {[...s.points].reverse().map((p) => (
            <tr key={p.id} className="border-b border-line last:border-0">
              <td className="py-1.5 pr-3 text-ink">{formatDate(p.date)}</td>
              <td className="py-1.5 pr-3 text-ink">{formatResult(p)} {s.unit}</td>
              <td className="py-1.5 text-ink-2">{titleOf(p.documentId)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
