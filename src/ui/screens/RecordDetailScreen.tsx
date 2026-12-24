// Record detail, UI spec 4.5: the original with pages and zoom, the metadata (date source, patient
// match, pages read), edit, star, file and delete, Check the values, and for prescriptions
// "Review changes to the current medicine list", which reopens a skipped or put-off review.
// "#results", "#date" and "#filing" in the address open it at that control; a record opened from the
// Visit brief links back to the brief.
import { ArrowLeft, CircleCheck, Pencil, Star, Trash2 } from 'lucide-react';
import { holdsMedicines } from '../../contract/documentKinds';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { DocumentRecord, Profile } from '../../contract/types';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { ErrorPanel } from '../components/ErrorPanel';
import { Pill } from '../components/Pill';
import { SectionHeader } from '../components/SectionHeader';
import { Skeleton, SkeletonList } from '../components/Skeleton';
import { useProfile, useToast } from '../hooks/useContexts';
import { useOriginal } from '../hooks/useOriginal';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { cx } from '../lib/cx';
import { formatDate } from '../lib/format';
import { dateSourceText, KIND_LABEL, pagesText, sourceLabel } from '../lib/labels';
import { needsOwnAnswer } from '../../contract/review';
import { isWaiting, lineCheck, UNKNOWN_TEXT, type LineCheck } from './records/checkText';
import { OwnerQuestion } from './records/OwnerQuestion';
import { DeleteRecordDialog } from './records/DeleteRecordDialog';
import { DocumentPreview } from './records/DocumentPreview';
import { EditDetailsDialog } from './records/EditDetailsDialog';
import { LabResultsSection } from './records/LabResultsSection';
import { GlossaryList } from './GlossaryScreen';
import { previousPrescription } from './insights/compare';
import { cameFromBrief } from './passport/completeness';
import { termsIn } from './insights/glossary';
import { offeredRows } from './review/reviewText';

function patientText(doc: DocumentRecord, profile: Profile, confirmed: boolean): string {
  if (doc.patientMatch === 'not_found' || !doc.patientNameRead) return 'No patient name found on it';
  if (doc.patientMatch === 'match') return `${doc.patientNameRead} · matches ${profile.name}`;
  // Contract request v2-7: the name stays a mismatch; the user's answer is shown with it.
  const printed = `${doc.patientNameRead} · ${doc.patientMatch === 'uncertain' ? 'not enough to tell whose it is' : `does not match ${profile.name}`}`;
  return confirmed ? `${printed} · you confirmed it is ${profile.name}'s record` : printed;
}

const reviewText = (open: number) =>
  open === 0 ? 'Every difference with the medicine list has an answer.'
    : open === 1 ? '1 medicine on this prescription differs from the current medicine list and has no answer yet.'
      : `${open} medicines on this prescription differ from the current medicine list and have no answer yet.`;

export function RecordDetailScreen() {
  const { id = '' } = useParams();
  const { profile, prescribers, today } = useProfile();
  const navigate = useNavigate();
  const toast = useToast();
  const { hash, state } = useLocation();
  // "#date" (from the Visit brief) opens the details at the date once the record is shown.
  const [editing, setEditing] = useState<false | 'details' | 'date'>(hash === '#date' ? 'date' : false);
  const [deleting, setDeleting] = useState(false);

  const doc = useServiceQuery((s) => s.documents.get(id), [id]);
  // A record of another profile is never shown here, even from an old link.
  const mine = doc.data && doc.data.profileId === profile!.id ? doc.data : null;
  const file = useOriginal(id, mine !== null);
  const isPrescription = mine?.kind === 'prescription';
  const isDischarge = mine?.kind === 'discharge_summary';
  // A discharge summary's medicines on discharge are saved and reviewed like a prescription's.
  const hasMedicines = mine ? holdsMedicines(mine.kind) : false;
  const lines = useServiceQuery((s) => s.prescriptions.lines(id), [id, hasMedicines], { enabled: hasMedicines });
  const allDocs = useServiceQuery((s) => s.documents.list(profile!.id), [profile!.id, isPrescription], { enabled: isPrescription });
  const review = useServiceQuery((s) => s.routine.proposalFor(id), [id, hasMedicines], { enabled: hasMedicines });
  const fields = useServiceQuery((s) => s.documents.fields(id), [id], { enabled: mine !== null });
  const toCheck = (fields.data ?? []).filter(isWaiting);
  const flagged = toCheck.filter((e) => e.status === 'needs_verification' && needsOwnAnswer(e)).length;
  const uncheckedLines = new Set(toCheck.filter((e) => e.lineIndex !== null).map((e) => e.lineIndex)).size;
  // Never the record's own title: the page title goes into the browser's history.
  useDocumentTitle('Record');
  const hasResults = mine?.kind === 'lab_report' || mine?.kind === 'test';
  // "/records/:id#results" (from Test results) opens at the results once they are shown.
  useEffect(() => {
    if (hasResults && hash === '#results') document.getElementById('results')?.scrollIntoView?.({ block: 'start' });
  }, [hasResults, hash]);
  // "#filing" (from the Visit brief) opens at the way to add it, once its values are known.
  const fieldsKnown = mine !== null && !fields.loading;
  useEffect(() => {
    if (!fieldsKnown || hash !== '#filing') return;
    const at = document.getElementById('filing');
    at?.scrollIntoView?.({ block: 'start' });
    at?.querySelector<HTMLElement>('a[href], button:not([disabled])')?.focus({ preventScroll: true });
  }, [fieldsKnown, hash]);

  const star = useServiceAction((s, on: boolean) => s.documents.update(id, { starred: on }), {
    success: (d) => (d.starred ? 'Starred' : 'Removed the star'),
  });
  const fileIt = useServiceAction((s) => s.documents.fileRecord(id), { success: 'Added to the records' });

  const toBrief = cameFromBrief(state);
  const back = (
    <Link to={toBrief ? '/passport/visit-brief' : '/records'} className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
      <ArrowLeft aria-hidden className="size-5" />
      {toBrief ? 'Visit brief' : 'Records'}
    </Link>
  );

  if (doc.loading) {
    return (
      <div className="page-gutter py-6 md:py-9">
        {back}
        <Skeleton className="mt-4 h-11 w-2/3 max-w-md" />
        <div className="mt-8">
          <SkeletonList count={2} label="Loading the record" />
        </div>
      </div>
    );
  }

  if (!mine) {
    const notFound = !doc.error || doc.error.code === 'not_found';
    return (
      <div className="page-gutter py-6 md:py-9">
        {back}
        <h1 className="mt-2 text-page-sm md:text-page">{notFound ? 'Record not found' : 'Record'}</h1>
        <ErrorPanel
          className="mt-6"
          title={notFound ? 'This record is not in these records' : 'This record could not be loaded'}
          message={notFound ? 'It may have been deleted, or the link is for another profile.' : doc.error?.message}
          onRetry={notFound ? undefined : doc.reload}
        />
      </div>
    );
  }

  const d = mine;
  const prescriber = prescribers.find((p) => p.id === d.prescriberId) ?? null;
  const pending = d.state === 'pending_review';
  const pages = pagesText(d);
  // Medicines on it still have to be gone through, or its details were never saved (the kind is still
  // "other"): that is done in the add flow, which reads it again, not by one button.
  const resumable = pending && !d.ownerPending && (d.kind === 'prescription' || d.kind === 'medicine_pack' || d.kind === 'other' || uncheckedLines > 0);

  const rows: [string, string][] = [
    ['Type of record', KIND_LABEL[d.kind]],
    ['Date on the document', d.clinicalDate ? `${formatDate(d.clinicalDate)} · ${dateSourceText(d)}` : dateSourceText(d)],
    ['Doctor', prescriber ? [prescriber.name, prescriber.specialty].filter(Boolean).join(', ') : 'Not from a doctor'],
    ['Hospital or lab', d.facility ?? 'Not known'],
    ['Tests', d.testNames.length ? d.testNames.join(', ') : 'None listed'],
    ['Labels', d.tags.length ? d.tags.join(', ') : 'None'],
    ['Patient on the document', patientText(d, profile!, (fields.data ?? []).some((e) => e.field === 'patient_name' && e.status === 'user_confirmed'))],
    ...(pages ? [['Pages', pages] as [string, string]] : []),
    ['How it was added', `${sourceLabel(d)[0].toUpperCase()}${sourceLabel(d).slice(1)}, ${formatDate(d.addedAt)}`],
    ['Status', pending ? 'Not added yet' : 'In the records'],
  ];

  return (
    <div className="page-gutter py-6 md:py-9">
      {back}
      <header className="mt-2 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h1 className="text-page-sm md:text-page">{d.title}</h1>
          <div className="mt-3 flex flex-wrap gap-2">
            <Pill tone="grey">{KIND_LABEL[d.kind]}</Pill>
            {pending && <Pill tone="amber">Not added yet</Pill>}
            {!d.clinicalDate && <Pill tone="grey">Date not known</Pill>}
            {d.ownerPending && <Pill tone="red">Whose record?</Pill>}
            {d.starred && <Pill tone="amber">Starred</Pill>}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 self-start">
          <button
            type="button"
            aria-pressed={d.starred}
            onClick={() => void star.run(!d.starred)}
            disabled={star.pending}
            className={cx(
              'inline-flex min-h-12 items-center gap-2 rounded-button border px-4 text-[length:calc(15px*var(--text-scale))] font-semibold transition-colors disabled:opacity-60',
              d.starred ? 'border-amber-ink/50 bg-amber-tint text-amber-ink' : 'border-line-strong/70 bg-surface text-teal-ink shadow-card hover:border-teal hover:bg-surface-muted',
            )}
          >
            <Star aria-hidden className={cx('size-5', d.starred && 'fill-amber-ink')} />
            {d.starred ? 'Starred' : 'Star'}
          </button>
          <Button variant="secondary" icon={<Pencil aria-hidden className="size-5" />} onClick={() => setEditing('details')}>
            Edit the details
          </Button>
        </div>
      </header>

      <div className="mt-8 grid gap-6 wide:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] wide:gap-8">
        <DocumentPreview
          key={d.id}
          file={file.blob}
          title={d.title}
          error={file.error ? `The file could not be opened. ${file.error.message}` : null}
        />

        <div className="flex min-w-0 flex-col gap-6">
          {d.ownerPending && (
            <OwnerQuestion
              record={d}
              onConfirmed={doc.reload}
              onGone={(message) => {
                toast.show({ message, tone: 'success' });
                navigate('/records');
              }}
            />
          )}

          {d.ownerPending ? null : flagged > 0 || uncheckedLines > 0 ? (
            <Card tone="action" id={resumable ? 'filing' : undefined} className="scroll-mt-24">
              <h2 className="font-sans text-card-sm font-semibold">
                {flagged === 1 ? 'One value is not clear' : flagged > 1 ? `${flagged} values are not clear` : uncheckedLines === 1 ? 'One medicine is not checked yet' : `${uncheckedLines} medicines are not checked yet`}
              </h2>
              <p className="mt-2 text-ink-2">
                Compare {flagged + uncheckedLines === 1 ? 'it' : 'them'} with the original. What is not checked is kept here, but is not added to the medicine list.
              </p>
              <Button className="mt-4" to={resumable ? `/records/add?resume=${d.id}` : `/records/${d.id}/verify`}>
                {resumable ? 'Finish adding it' : 'Check the values'}
              </Button>
            </Card>
          ) : resumable ? (
            <Card tone="action" id="filing" className="scroll-mt-24">
              <h2 className="font-sans text-card-sm font-semibold">Not added yet</h2>
              <p className="mt-2 text-ink-2">Go through the last steps to add it. The answers you gave are kept.</p>
              <Button className="mt-4" to={`/records/add?resume=${d.id}`}>Finish adding it</Button>
            </Card>
          ) : toCheck.length > 0 ? (
            <Button variant="quiet" className="-ml-1 self-start" to={`/records/${d.id}/verify`}>
              Check the values read automatically ({toCheck.length})
            </Button>
          ) : null}

          {pending && !resumable && !d.ownerPending && (
            <Card tone="action" id="filing" className="scroll-mt-24">
              <h2 className="font-sans text-card-sm font-semibold">Not added yet</h2>
              <p className="mt-2 text-ink-2">
                {d.source === 'email' ? 'It came from email. ' : ''}Check the details, then add it to the records.
              </p>
              <Button className="mt-4" icon={<CircleCheck aria-hidden className="size-5" />} onClick={() => void fileIt.run()} loading={fileIt.pending}>
                Add to the records
              </Button>
            </Card>
          )}

          <Card as="section" aria-labelledby="record-details-title">
            <h2 id="record-details-title" className="font-sans text-card-sm font-semibold">
              Details
            </h2>
            <dl className="mt-4 grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
              {rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-secondary font-semibold text-ink-3">{label}</dt>
                  <dd className="text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          {hasResults && <LabResultsSection doc={d} today={today} />}

          {(isPrescription || (isDischarge && (lines.data ?? []).length > 0)) && (
            <section aria-labelledby="rx-lines-title">
              <SectionHeader id="rx-lines-title" level={2} title={isDischarge ? 'Medicines on discharge' : 'Medicines on this prescription'} />
              {lines.loading ? (
                <SkeletonList count={2} lines={1} label="Loading the medicines" />
              ) : lines.error ? (
                <ErrorPanel title="The medicines could not be loaded" message={lines.error.message} onRetry={lines.reload} />
              ) : (lines.data ?? []).length === 0 ? (
                <p className="text-ink-3">No medicines have been saved from this prescription yet.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {lines.data!.map((l) => (
                    <li key={l.id} className="flex items-start justify-between gap-3 rounded-panel bg-surface-muted px-4 py-3">
                      <span className="min-w-0">
                        <span className="font-semibold text-ink">{l.productName}</span>
                        <span className="block text-secondary text-ink-2">{l.instruction || 'No instruction entered'}</span>
                      </span>
                      {l.verified ? <Pill tone="teal">Checked</Pill> : <UncheckedPill check={lineCheck((fields.data ?? []).filter((e) => e.lineIndex === l.lineIndex))} />}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {hasMedicines && !pending && !review.loading && !review.error && (lines.data ?? []).length > 0 && (
            <section aria-labelledby="rx-review-title" className="rounded-panel bg-surface px-4 py-4">
              <h2 id="rx-review-title" className="font-sans text-card-sm font-semibold">Changes to the current medicine list</h2>
              {review.data ? (
                <>
                  <p className="mt-2 text-ink-2">{reviewText(offeredRows(review.data.rows, true).length)}</p>
                  <Button className="mt-4" variant={offeredRows(review.data.rows, true).length ? 'primary' : 'secondary'} to={`/records/${d.id}/review`}>
                    Review changes to the current medicine list
                  </Button>
                </>
              ) : (
                <p className="mt-2 text-ink-2">No differences with the current medicine list.</p>
              )}
            </section>
          )}

          {isDischarge && (lines.data ?? []).length > 0 && (
            <Button variant="secondary" className="self-start" to={`/records/${d.id}/discharge`}>
              Compare before, in hospital and after
            </Button>
          )}

          {isPrescription && (allDocs.data ?? []).some((x) => x.kind === 'prescription' && x.id !== d.id) && (
            <Button variant="secondary" className="self-start" to={`/records/${d.id}/compare`}>
              {previousPrescription(d, allDocs.data ?? []) ? 'Compare with the previous prescription' : 'Compare with another prescription'}
            </Button>
          )}

          {(() => {
            const terms = termsIn([d.title, ...d.testNames, ...d.tags, ...(lines.data ?? []).flatMap((l) => [l.productName, l.instruction])]);
            return terms.length > 0 && (
              <details className="rounded-panel border border-line bg-surface px-4 py-3">
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">{`Terms on this record (${terms.length})`}</summary>
                <GlossaryList entries={terms} />
                <Link to="/records/glossary" className="mt-2 inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">The full glossary</Link>
              </details>
            );
          })()}

          <div className="border-t border-line pt-6">
            <Button
              variant="secondary"
              icon={<Trash2 aria-hidden className="size-5" />}
              onClick={() => setDeleting(true)}
              className="!border-red-line !text-red-ink hover:!bg-red-tint"
            >
              Delete this record
            </Button>
          </div>
        </div>
      </div>

      <EditDetailsDialog doc={d} open={editing !== false} atDate={editing === 'date'} onClose={() => setEditing(false)} />
      <DeleteRecordDialog doc={d} open={deleting} onClose={() => setDeleting(false)} onDeleted={() => navigate('/records')} />
    </div>
  );
}

/** A value kept as unknown has an answer but is not checked: it is named, never shown as checked. */
function UncheckedPill({ check }: { check: LineCheck }) {
  return check.state === 'unknown' ? <Pill tone="amber">{UNKNOWN_TEXT[check.what].pill}</Pill> : <Pill tone="check">Not checked yet</Pill>;
}
