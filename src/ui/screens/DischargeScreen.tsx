// Discharge mode (/records/:id/discharge?hospital=<id>): the medicines before admission, in hospital
// and at discharge, side by side, then what was started, stopped and changed. It only compares:
// the medicine list changes through Review changes, one decision at a time.
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { holdsMedicines } from '../../contract/documentKinds';
import type { DocumentRecord } from '../../contract/types';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { ErrorPanel } from '../components/ErrorPanel';
import { Field } from '../components/Field';
import { Pill } from '../components/Pill';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { formatDate } from '../lib/format';
import { owned, uncheckedNote } from '../lib/records';
import { howTaken } from './passport/passportText';
import { dischargeRows, dischargeSummary, listAsOf, type DischargeChange, type DischargeRow, type MedicineLine } from './insights/discharge';

const PILL: Record<DischargeChange, { tone: 'amber' | 'blue' | 'grey' | 'teal'; label: string }> = {
  started: { tone: 'blue', label: 'Started' },
  stopped: { tone: 'grey', label: 'Stopped' },
  changed: { tone: 'amber', label: 'Changed' },
  same: { tone: 'teal', label: 'Same' },
  hospital_only: { tone: 'grey', label: 'In hospital only' },
};

const GROUPS: { change: DischargeChange; title: string; empty: string }[] = [
  { change: 'started', title: 'Started', empty: 'Nothing new on discharge.' },
  { change: 'stopped', title: 'Stopped', empty: 'Every medicine from before is still on the discharge list.' },
  { change: 'changed', title: 'Changed', empty: 'No medicine has a different strength, frequency or instruction.' },
];

function Cell({ line, verifiedKnown }: { line: MedicineLine | null; verifiedKnown: boolean }) {
  if (!line) return <span className="text-ink-3">Not listed</span>;
  return (
    <>
      <span className="block font-semibold text-ink">{line.productName}</span>
      <span className="text-secondary text-ink-2">{howTaken(line)}{verifiedKnown && line.verified !== undefined ? uncheckedNote({ verified: line.verified }) : ''}</span>
    </>
  );
}

const nameOf = (r: DischargeRow) => (r.after ?? r.before ?? r.hospital)!.productName;

export function DischargeScreen() {
  useDocumentTitle('Before, in hospital and after');
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { profile, prescribers } = useProfile();
  const pid = profile!.id;
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const all = owned(documents.data ?? []);
  const summary = all.find((d) => d.id === id && d.kind === 'discharge_summary') ?? null;
  const others = all.filter((d) => holdsMedicines(d.kind) && d.id !== id);
  const hospital = others.find((d) => d.id === params.get('hospital')) ?? null;
  const data = useServiceQuery(
    async (s) => ({
      after: await s.prescriptions.lines(id),
      hospital: hospital ? await s.prescriptions.lines(hospital.id) : [],
      routine: await s.routine.list(pid),
      events: await s.routine.profileHistory(pid),
    }),
    [id, hospital?.id ?? null, pid],
    { enabled: summary !== null },
  );
  const label = (d: DocumentRecord) => [d.title, prescribers.find((p) => p.id === d.prescriberId)?.name, d.clinicalDate ? formatDate(d.clinicalDate) : 'date not known'].filter(Boolean).join(' · ');

  const frame = (body: ReactNode) => (
    <div className="page-gutter py-6 md:py-12">
      <Link to={`/records/${id}`} className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Back to the record
      </Link>
      <h1 className="mt-2 text-page-sm md:text-page">Before, in hospital and after</h1>
      <div className="mt-6 flex max-w-5xl flex-col gap-6">{body}</div>
    </div>
  );

  if (documents.loading) return frame(<SkeletonList count={2} label="Loading the records" />);
  if (documents.error) return frame(<ErrorPanel title="The records could not be loaded" message={documents.error.message} onRetry={documents.reload} />);
  if (!summary) return frame(<ErrorPanel title="This discharge summary is not in these records" message="It may have been deleted, or the link is for another profile." />);
  if (data.loading) return frame(<SkeletonList count={3} label="Comparing the lists" />);
  if (data.error || !data.data) return frame(<ErrorPanel title="The medicines could not be loaded" message={data.error?.message ?? ''} onRetry={data.reload} />);

  const before = listAsOf(data.data.routine, data.data.events, summary.addedAt);
  const rows = dischargeRows(before, data.data.hospital, data.data.after);

  return frame(
    <>
      <p className="max-w-3xl text-ink-2">
        This puts three lists side by side. It does not change the medicine list: to record what is taken now, use Review changes,
        where each difference is answered on its own.
      </p>
      <dl className="grid gap-3 rounded-panel bg-surface-muted p-4 md:grid-cols-3">
        <div>
          <dt className="font-semibold text-ink">Before admission</dt>
          <dd className="text-ink-2">The medicine list as it was recorded just before this summary was added ({formatDate(summary.addedAt)}).</dd>
        </div>
        <div>
          <dt className="font-semibold text-ink">In hospital</dt>
          <dd className="text-ink-2">{hospital ? label(hospital) : 'Not recorded. Choose a record below if one lists them.'}</dd>
        </div>
        <div>
          <dt className="font-semibold text-ink">At discharge</dt>
          <dd className="text-ink-2">{label(summary)}</dd>
        </div>
      </dl>
      {others.length > 0 && (
        <Field
          as="select"
          id="discharge-hospital"
          label="Medicines given in hospital (optional)"
          hint="A record that lists them, such as a medication chart saved as a prescription."
          value={hospital?.id ?? ''}
          onChange={(e) => setParams(e.target.value ? { hospital: e.target.value } : {}, { replace: true })}
          options={[{ value: '', label: 'Not recorded' }, ...others.map((d) => ({ value: d.id, label: label(d) }))]}
        />
      )}

      {rows.length === 0 ? (
        <EmptyState level={2} title="No medicines to compare">Neither the medicine list nor this summary lists any medicine.</EmptyState>
      ) : (
        <>
          <p className="font-semibold text-ink">{dischargeSummary(rows)}</p>
          <div className="grid gap-4 md:grid-cols-3">
            {GROUPS.map((g) => {
              const mine = rows.filter((r) => r.change === g.change);
              return (
                <section key={g.change} aria-labelledby={`discharge-${g.change}`} className="rounded-panel border border-line bg-surface p-4">
                  <h2 id={`discharge-${g.change}`} className="font-sans text-card-sm font-semibold">{g.title} ({mine.length})</h2>
                  {mine.length === 0 ? <p className="mt-1 text-ink-2">{g.empty}</p> : (
                    <ul aria-label={g.title} className="mt-2 flex flex-col gap-2">
                      {mine.map((r) => (
                        <li key={nameOf(r)}>
                          <span className="font-semibold text-ink">{nameOf(r)}</span>
                          {r.differences.length > 0 && <ul className="text-secondary text-ink-2">{r.differences.map((d) => <li key={d}>{d}</li>)}</ul>}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>

          <section aria-labelledby="discharge-all">
            <h2 id="discharge-all" className="font-sans text-card-sm font-semibold">Side by side</h2>
            <table className="mt-3 w-full text-left">
              <thead>
                <tr className="border-b-2 border-ink text-secondary text-ink-3">
                  <th scope="col" className="py-2 pr-3 font-semibold">Before admission</th>
                  <th scope="col" className="py-2 pr-3 font-semibold">In hospital</th>
                  <th scope="col" className="py-2 pr-3 font-semibold">At discharge</th>
                  <th scope="col" className="py-2 font-semibold">Change</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={nameOf(r) + r.change} className="border-b border-line align-top max-sm:grid max-sm:grid-cols-1 max-sm:py-2">
                    <td className="py-2.5 pr-3 max-sm:py-0.5"><Cell line={r.before} verifiedKnown={false} /></td>
                    <td className="py-2.5 pr-3 max-sm:py-0.5">{hospital ? <Cell line={r.hospital} verifiedKnown /> : <span className="text-ink-3">Not recorded</span>}</td>
                    <td className="py-2.5 pr-3 max-sm:py-0.5"><Cell line={r.after} verifiedKnown /></td>
                    <td className="py-2.5 max-sm:py-0.5">
                      <Pill tone={PILL[r.change].tone}>{PILL[r.change].label}</Pill>
                      {r.differences.length > 0 && <ul className="mt-1 text-secondary text-ink-2">{r.differences.map((d) => <li key={d}>{d}</li>)}</ul>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
      <Button className="self-start" to={`/records/${id}/review`}>Review changes to the medicine list</Button>
    </>,
  );
}
