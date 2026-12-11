// Compare prescriptions (/records/:id/compare?with=<id>): this prescription beside an earlier one,
// by default the same doctor's previous one. Lines are matched by active ingredients and shown as
// changed, added, no longer listed or the same. It shows what was printed, not what is taken.
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { DocumentRecord } from '../../contract/types';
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
import { comparePrescriptions, compareSummary, previousPrescription, type LineChange } from './insights/compare';

const PILL: Record<LineChange, { tone: 'amber' | 'blue' | 'grey' | 'teal'; label: string }> = {
  changed: { tone: 'amber', label: 'Changed' },
  added: { tone: 'blue', label: 'Added' },
  removed: { tone: 'grey', label: 'No longer listed' },
  same: { tone: 'teal', label: 'Same' },
};

export function ComparePrescriptionsScreen() {
  useDocumentTitle('Compare prescriptions');
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { profile, prescribers } = useProfile();
  const pid = profile!.id;
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const all = owned(documents.data ?? []);
  const later = all.find((d) => d.id === id && d.kind === 'prescription') ?? null;
  const others = all.filter((d) => d.kind === 'prescription' && d.id !== id);
  const fallback = later ? previousPrescription(later, all) : null;
  const earlier = others.find((d) => d.id === params.get('with')) ?? fallback;
  const lines = useServiceQuery(
    async (s) => ({ earlier: await s.prescriptions.lines(earlier!.id), later: await s.prescriptions.lines(id) }),
    [id, earlier?.id ?? null],
    { enabled: later !== null && earlier !== null },
  );
  const label = (d: DocumentRecord) => [prescribers.find((p) => p.id === d.prescriberId)?.name ?? 'No doctor', d.clinicalDate ? formatDate(d.clinicalDate) : 'date not known'].join(', ');

  const back = (
    <Link to={`/records/${id}`} className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
      <ArrowLeft aria-hidden className="size-5" />
      Back to the record
    </Link>
  );
  const frame = (body: ReactNode) => (
    <div className="page-gutter py-6 md:py-12">
      {back}
      <h1 className="mt-2 text-page-sm md:text-page">Compare prescriptions</h1>
      <div className="mt-6 flex max-w-4xl flex-col gap-6">{body}</div>
    </div>
  );

  if (documents.loading) return frame(<SkeletonList count={2} label="Loading the prescriptions" />);
  if (documents.error) return frame(<ErrorPanel title="The prescriptions could not be loaded" message={documents.error.message} onRetry={documents.reload} />);
  if (!later) return frame(<ErrorPanel title="This prescription is not in these records" message="It may have been deleted, or the link is for another profile." />);
  if (others.length === 0) {
    return frame(<EmptyState level={2} title="No other prescription to compare with">This profile has only one prescription in the records.</EmptyState>);
  }

  const compared = lines.data ? comparePrescriptions(lines.data.earlier, lines.data.later) : [];
  return frame(
    <>
      <p className="text-ink-2">This shows what each prescription lists. It does not change the medicine list; to record what is taken, use Review changes on the prescription.</p>
      <Field
        as="select"
        id="compare-with"
        label="Compare with"
        value={earlier?.id ?? ''}
        onChange={(e) => setParams({ with: e.target.value }, { replace: true })}
        options={[...(earlier ? [] : [{ value: '', label: 'Choose a prescription' }]), ...others.map((d) => ({ value: d.id, label: `${d.title} · ${label(d)}` }))]}
      />
      {!earlier ? null : lines.loading ? (
        <SkeletonList count={2} label="Comparing" />
      ) : lines.error ? (
        <ErrorPanel title="The medicines could not be loaded" message={lines.error.message} onRetry={lines.reload} />
      ) : (
        <section aria-labelledby="compare-title">
          <h2 id="compare-title" className="font-sans text-card-sm font-semibold">{label(earlier)} → {label(later)}</h2>
          <p className="mt-1 text-ink-2">{compareSummary(compared)}</p>
          <table className="mt-4 w-full text-left">
            <thead>
              <tr className="border-b-2 border-ink text-secondary text-ink-3">
                <th scope="col" className="py-2 pr-3 font-semibold">Earlier: {label(earlier)}</th>
                <th scope="col" className="py-2 pr-3 font-semibold">Later: {label(later)}</th>
                <th scope="col" className="py-2 font-semibold">Change</th>
              </tr>
            </thead>
            <tbody>
              {compared.map((c, i) => (
                <tr key={i} className="border-b border-line align-top max-sm:grid max-sm:grid-cols-1 max-sm:py-2">
                  <td className="py-2.5 pr-3 max-sm:py-0.5">
                    {c.earlier ? <><span className="block font-semibold text-ink">{c.earlier.productName}</span><span className="text-secondary text-ink-2">{howTaken(c.earlier)}{uncheckedNote(c.earlier)}</span></> : <span className="text-ink-3">Not listed</span>}
                  </td>
                  <td className="py-2.5 pr-3 max-sm:py-0.5">
                    {c.later ? <><span className="block font-semibold text-ink">{c.later.productName}</span><span className="text-secondary text-ink-2">{howTaken(c.later)}{uncheckedNote(c.later)}</span></> : <span className="text-ink-3">Not listed</span>}
                  </td>
                  <td className="py-2.5 max-sm:py-0.5">
                    <Pill tone={PILL[c.change].tone}>{PILL[c.change].label}</Pill>
                    {c.differences.length > 0 && <ul className="mt-1 text-secondary text-ink-2">{c.differences.map((d) => <li key={d}>{d}</li>)}</ul>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>,
  );
}
