// Add a record, UI spec 4.4: one flow for the camera and a chosen file. The original is saved first
// (documents.add), so leaving at any later step keeps it as "Not added yet".
//   capture → saved (duplicate?) → reading (consent: prepare the photo? locked? reader down?) →
//   details → check the values (or type them beside the photo) → prescription: safety check, save
//   prescription | pack photo: add to the routine? | other: file it → done
import { ArrowLeft, CircleCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type {
  AttentionItem, DocumentRecord, DuplicateInfo, ExtractedLine, ExtractionCandidate, FieldEvidence, MedicineSchedule, ProposalRow, RoutineProposal,
} from '../../contract/types';
import { ALLERGY_ADVICE, allergyMatches, allergyWarning, recordedAllergies } from '../../contract/allergy';
import { holdsMedicines } from '../../contract/documentKinds';
import { ageOn, interactionsOnAdding } from '../../contract/medicineSafety';
import { toPassportFindings } from '../../contract/safetyFindings';
import { describeSchedule, proposeSchedule } from '../../contract/schedule';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { CloudConsentPanel } from '../components/CloudConsentPanel';
import { ErrorPanel } from '../components/ErrorPanel';
import { Field } from '../components/Field';
import { InteractionWarnings } from '../components/InteractionWarnings';
import { FindingsList } from '../components/FindingsList';
import { Pill } from '../components/Pill';
import { ScheduleEditor } from '../components/ScheduleEditor';
import { draftError, draftFrom, EMPTY_DRAFT, scheduleFrom, type ScheduleDraft } from '../components/scheduleDraft';
import { ReadingProgress } from '../components/ReadingProgress';
import { toServiceError } from '../hooks/toServiceError';
import { useCloudNotice, useProfile, useServices, useToast } from '../hooks/useContexts';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { keepRecords } from '../lib/device';
import { formatDate } from '../lib/format';
import { pronounsFor, verb } from '../lib/pronouns';
import { ENGLISH_READER } from '../lib/readerText';
import { deviceToday, isSampleProfile } from '../lib/today';
import {
  carryDecisions, checkCounts, isPack, lineChecks, linesWithChecks, needsCheck, UNKNOWN_TEXT, type LineCheck,
} from './records/checkText';
import { pendingText, prescriptionVisit, savePrescription } from './records/prescriptionCalendar';
import { CheckCounts, CheckValues } from './records/CheckValues';
import { CaptureStep } from './records/add/CaptureStep';
import { DetailsStep } from './records/add/DetailsStep';
import type { DetailsNotice } from './records/add/DetailsStep';
import { TypeBesidePhoto } from './records/add/TypeBesidePhoto';

type Added = { record: DocumentRecord; duplicate: DuplicateInfo | null };
type After = 'prescription' | 'pack' | 'file';

type Step =
  | { name: 'capture' }
  | { name: 'saving' }
  | { name: 'duplicate'; added: Added }
  | { name: 'reading'; record: DocumentRecord; cloud: boolean }
  | { name: 'consent'; record: DocumentRecord }
  | { name: 'readError'; record: DocumentRecord; message: string }
  /** The cloud reader is asleep, out of its allowance, offline or answered wrongly. */
  | { name: 'readerDown'; record: DocumentRecord; message: string; image?: Blob }
  /** Typing the medicines beside the photo, after the details. */
  | { name: 'type'; record: DocumentRecord }
  | { name: 'details'; record: DocumentRecord; notice: DetailsNotice }
  | { name: 'check'; record: DocumentRecord; after: After }
  | { name: 'prescription'; record: DocumentRecord; lines: ExtractedLine[]; checks: ReadonlyMap<number, LineCheck> }
  | { name: 'pack'; record: DocumentRecord; line: ExtractedLine }
  | { name: 'file'; record: DocumentRecord }
  | {
    name: 'done'; record: DocumentRecord; message: string; proposal?: RoutineProposal | null;
    /** A prescription: the document saved, apart from what still waits to change on the list. */
    saved?: string; pending?: ProposalRow[]; checks?: ReadonlyMap<number, LineCheck>;
  };

const CLOUD_MESSAGE = 'Sending this one page to the cloud reader';

export function AddRecordScreen() {
  useDocumentTitle('Add a record');
  const services = useServices();
  const cloud = useCloudNotice();
  const settings = useServiceQuery((s) => s.settings.get(), []);
  const toast = useToast();
  const navigate = useNavigate();
  const { profile } = useProfile();
  const pid = profile!.id;
  const self = profile!.relation === 'Myself';
  const they = pronounsFor(profile!.relation);
  const [params] = useSearchParams();

  const [step, setStep] = useState<Step>({ name: 'capture' });
  const prescriptionId = step.name === 'prescription' ? step.record.id : null;
  const history = useServiceQuery((s) => s.documents.list(pid), [pid, prescriptionId], { enabled: !!prescriptionId });
  const health = useServiceQuery((s) => s.health.list(pid), [pid]);
  const [candidate, setCandidate] = useState<ExtractionCandidate | null>(null);
  const [retake, setRetake] = useState<DocumentRecord | null>(null);
  const [queue, setQueue] = useState<Added[]>([]);
  const [busy, setBusy] = useState(false);
  /** Entered by hand: a prescription's medicines are then typed beside the photo. */
  const [typing, setTyping] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // A photo to prepare before the cloud reader sees it (the consent step), and the safety check on
  // a prescription's lines before they are saved (the shared rules, nothing stored).
  const consentPhotoId = step.name === 'consent' && step.record.mimeType.startsWith('image/') ? step.record.id : null;
  const consentPhoto = useServiceQuery((s) => s.documents.file(consentPhotoId!), [consentPhotoId], { enabled: !!consentPhotoId });
  const checkLines = step.name === 'prescription' ? step.lines : null;
  const safety = useServiceQuery((s) => s.attention.check(pid, checkLines ?? []), [pid, checkLines], { enabled: !!checkLines });
  const cloudOn = settings.data?.cloudReadingAvailable !== false;
  // A pack's serious interactions with the list (the same fixed pairs as the passport's), said
  // before it can be added.
  const atPack = step.name === 'pack';
  const routine = useServiceQuery((s) => s.routine.list(pid), [pid, atPack], { enabled: atPack });
  const labs = useServiceQuery((s) => s.labs.list(pid), [pid, atPack], { enabled: atPack });

  // Opening the consent step wakes a reader that sleeps when unused, so it is ready by the time the
  // photo is prepared. Nothing is sent with it.
  useEffect(() => {
    if (step.name === 'consent' && cloudOn) void services.reading.warm().catch(() => {});
  }, [step.name, cloudOn, services]);

  // "Retake the photo" from Check the values arrives with ?retake=<earlier record id>.
  const retakeId = params.get('retake');
  useEffect(() => {
    if (!retakeId) return;
    let cancelled = false;
    services.documents.get(retakeId).then((d) => !cancelled && d.profileId === pid && setRetake(d), () => {});
    return () => {
      cancelled = true;
    };
  }, [services, retakeId, pid]);

  // "Finish adding it" on a record's page arrives with ?resume=<id>: the file is read again, and
  // every answer already given is kept.
  const resumeId = params.get('resume');
  useEffect(() => {
    if (!resumeId) return;
    let cancelled = false;
    services.documents.get(resumeId).then((d) => !cancelled && d.profileId === pid && void read(d), () => {});
    return () => {
      cancelled = true;
    };
    // Once per link: reading again after each render would start the flow over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, resumeId, pid]);

  // Each step change moves focus to the step's heading, for screen readers and keyboards.
  useEffect(() => {
    heading.current?.focus();
  }, [step.name]);

  const fail = (err: unknown) => toast.show({ message: toServiceError(err).message, tone: 'error' });

  /** "Not now" on the review offer (4.4): the review is put off and stays reopenable from the record (4.7). */
  async function putOff(recordId: string, proposalId: string) {
    try {
      await services.routine.dismiss(proposalId);
    } catch (err) {
      fail(err);
      return;
    }
    navigate(`/records/${recordId}`);
  }

  // ---------- steps 2 and 3: saved, then read ----------

  async function read(record: DocumentRecord, allowCloud = false, extra: { cloudImage?: Blob; deviceOnly?: boolean } = {}) {
    setStep({ name: 'reading', record, cloud: allowCloud });
    setTyping(false);
    try {
      const run = () => services.reading.read(record.id, { allowCloud, ...extra });
      let found = allowCloud ? await cloud.run(CLOUD_MESSAGE, run) : await run();
      if (found.needsCloud && !allowCloud && !extra.deviceOnly) {
        setStep({ name: 'consent', record });
        return;
      }
      if (retake) {
        // Keep every decision made on the earlier photo (UI spec 4.6).
        const decisions = carryDecisions(await services.documents.fields(retake.id), found.fields);
        if (decisions.length) found = { ...found, fields: await services.documents.reviewFields(record.id, decisions) };
      }
      setCandidate(found);
      setStep({ name: 'details', record: await services.documents.get(record.id), notice: null });
    } catch (err) {
      const e = toServiceError(err);
      if (e.code === 'cloud_consent_required') setStep({ name: 'consent', record });
      else if (e.code === 'locked_pdf') {
        setCandidate(null);
        setStep({ name: 'details', record, notice: 'locked' });
      } else if (allowCloud || e.readerProblem) setStep({ name: 'readerDown', record, message: e.message, image: extra.cloudImage });
      else setStep({ name: 'readError', record, message: e.message });
    }
  }

  function afterSaved(added: Added) {
    if (added.duplicate) setStep({ name: 'duplicate', added });
    else void read(added.record);
  }

  async function addFile(file: File, source: DocumentRecord['source']) {
    setStep({ name: 'saving' });
    try {
      afterSaved(await services.documents.add(pid, file, { source }));
      if (!isSampleProfile(pid)) void keepRecords(services);
    } catch (err) {
      fail(err);
      setStep({ name: 'capture' });
    }
  }

  function startNext(rest: Added[]) {
    setCandidate(null);
    setTyping(false);
    setQueue(rest.slice(1));
    if (rest.length) afterSaved(rest[0]);
    else setStep({ name: 'capture' });
  }

  async function removeAnd(record: DocumentRecord, then: () => void) {
    setBusy(true);
    try {
      await services.documents.remove(record.id);
      then();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  // ---------- after the details: check, then the ending for the kind ----------

  function afterFor(record: DocumentRecord): After {
    const lines = candidate?.lines ?? [];
    if (holdsMedicines(record.kind) && lines.length > 0) return 'prescription';
    if (isPack(record.kind, lines)) return 'pack';
    return 'file';
  }

  function goAfter(record: DocumentRecord, after: After, fields: FieldEvidence[]) {
    const lines = linesWithChecks(candidate?.lines ?? [], fields);
    if (after === 'prescription') setStep({ name: 'prescription', record, lines, checks: lineChecks(lines, fields) });
    else if (after === 'pack') setStep({ name: 'pack', record, line: lines[0] });
    else setStep({ name: 'file', record });
  }

  async function detailsSaved(record: DocumentRecord) {
    try {
      const fields = await services.documents.fields(record.id);
      const after = afterFor(record);
      if (typing && holdsMedicines(record.kind) && !(candidate?.lines.length)) setStep({ name: 'type', record });
      else if (needsCheck(fields)) setStep({ name: 'check', record, after });
      else goAfter(record, after, fields);
    } catch (err) {
      fail(err);
    }
  }

  async function fileAndFinish(record: DocumentRecord, message: string) {
    const filed = await services.documents.fileRecord(record.id);
    setStep({ name: 'done', record: filed, message });
  }

  const back = (
    <Link to="/records" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
      <ArrowLeft aria-hidden className="size-5" />
      Records
    </Link>
  );

  let title = 'Add a record';
  let body: ReactNode = null;

  switch (step.name) {
    case 'capture':
      body = <CaptureStep retakeTitle={retake?.title ?? null} onFile={(f, s) => void addFile(f, s)} />;
      break;
    case 'saving':
      body = <p role="status" className="text-ink-2">Saving the original on this device…</p>;
      break;
    case 'duplicate': {
      const { record, duplicate } = step.added;
      title = 'Already in the records';
      body = (
        <Card as="section" aria-labelledby="duplicate-title">
          <h2 id="duplicate-title" className="font-sans text-card-sm font-semibold">
            This file is already in the records (added {formatDate(duplicate!.existingAddedAt)})
          </h2>
          <p className="mt-2 text-ink-2">It is the same file as &ldquo;{duplicate!.existingTitle}&rdquo;.</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => void removeAnd(record, () => navigate(`/records/${duplicate!.existingId}`))} loading={busy}>
              Use the existing record
            </Button>
            <Button variant="secondary" onClick={() => void read(record)} disabled={busy}>
              Keep both
            </Button>
            <Button variant="secondary" onClick={() => void removeAnd(record, () => startNext(queue))} disabled={busy}>
              Cancel
            </Button>
          </div>
        </Card>
      );
      break;
    }
    case 'reading':
      body = (
        <div className="flex flex-col gap-4">
          <p className="font-semibold text-teal-ink">
            <CircleCheck aria-hidden className="mr-2 inline size-5" />
            Saved. {step.cloud ? 'Reading it with the cloud reader…' : 'Reading it on this device…'}
          </p>
          {!step.cloud && step.record.mimeType.startsWith('image/') && <p className="mt-1 text-secondary text-ink-3">{ENGLISH_READER.reading}</p>}
          <ReadingProgress
            what={step.record.mimeType.startsWith('image/') ? 'photo' : 'document'}
            fileName={step.record.title}
            onManual={() => {
              setTyping(true);
              setStep({ name: 'details', record: step.record, notice: 'manual' });
            }}
          />
        </div>
      );
      break;
    case 'consent': {
      const isPhoto = step.record.mimeType.startsWith('image/');
      const manual = () => {
        setCandidate(null);
        setTyping(true);
        setStep({ name: 'details', record: step.record, notice: 'manual' });
      };
      // A photo is never sent as it is: until it is open on this device to be prepared, there is
      // nothing to send.
      if (isPhoto && cloudOn && !consentPhoto.data) {
        body = consentPhoto.error ? (
          <div className="flex flex-col gap-4">
            <ErrorPanel title="Could not open the photo" message={consentPhoto.error.message} onRetry={consentPhoto.reload} />
            <Button variant="secondary" className="self-start" onClick={manual}>Type the values beside the photo</Button>
          </div>
        ) : <p role="status" className="text-ink-2">Opening the photo…</p>;
        break;
      }
      body = (
        <CloudConsentPanel
          sending={false}
          sendingMessage={CLOUD_MESSAGE}
          photo={isPhoto ? consentPhoto.data?.blob : null}
          onSend={cloudOn ? (image) => void read(step.record, true, { cloudImage: image }) : undefined}
          onRetake={isPhoto ? () => {
            setRetake(step.record);
            setStep({ name: 'capture' });
          } : undefined}
          manualLabel={isPhoto ? 'Type the values beside the photo' : undefined}
          onManual={manual}
        />
      );
      break;
    }
    case 'readerDown': {
      const manual = () => {
        setCandidate(null);
        setTyping(true);
        setStep({ name: 'details', record: step.record, notice: 'manual' });
      };
      title = 'The cloud reader could not read it';
      body = (
        <section aria-labelledby="reader-down-title" className="flex max-w-2xl flex-col gap-4">
          <h2 id="reader-down-title" className="font-sans text-card-sm font-semibold">Nothing was read by the cloud reader</h2>
          <p role="alert" className="text-ink">{step.message}</p>
          <p className="text-ink-2">The photo is saved on this device. {ENGLISH_READER.reading}</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {step.image && <Button onClick={() => void read(step.record, true, { cloudImage: step.image })}>Send the same image again</Button>}
            <Button variant="secondary" onClick={() => void read(step.record, false, { deviceOnly: true })}>Use what this device read</Button>
            <Button variant="secondary" onClick={manual}>Type the values beside the photo</Button>
          </div>
        </section>
      );
      break;
    }
    case 'type':
      title = 'Type the medicines';
      body = (
        <TypeBesidePhoto
          record={step.record}
          onDone={(lines) => setStep({ name: 'prescription', record: step.record, lines, checks: new Map() })}
          onNone={() => setStep({ name: 'file', record: step.record })}
        />
      );
      break;
    case 'readError':
      body = (
        <div className="flex flex-col gap-4">
          <ErrorPanel title="It is saved, but it could not be read" message={step.message} onRetry={() => void read(step.record)} />
          <Button variant="secondary" className="self-start" onClick={() => {
            setTyping(true);
            setStep({ name: 'details', record: step.record, notice: 'manual' });
          }}>
            Enter by hand
          </Button>
        </div>
      );
      break;
    case 'details':
      title = 'The details';
      body = (
        <div className="flex flex-col gap-6">
          {retake && (
            <Card tone="muted">
              <p className="text-ink-2">
                The new photo is saved as its own record, with your earlier checks applied. The earlier photo is still in Records.
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => void removeAnd(retake, () => {
                  toast.show({ message: 'The earlier photo was removed', tone: 'success' });
                  setRetake(null);
                })}
                loading={busy}
              >
                Remove the earlier photo
              </Button>
            </Card>
          )}
          <DetailsStep
            key={step.record.id}
            record={step.record}
            candidate={candidate}
            notice={step.notice}
            resumed={step.record.id === resumeId}
            onSaved={(r) => void detailsSaved(r)}
            onGone={(message) => {
              toast.show({ message, tone: 'success' });
              navigate('/records');
            }}
          />
        </div>
      );
      break;
    case 'check':
      title = 'Check the values';
      body = (
        <div className="flex flex-col gap-4">
          <p className="max-w-2xl text-ink-2">
            {step.after === 'file'
              ? 'One thing could not be read clearly. Compare it with the original.'
              : 'Compare each medicine with the original. One tap is enough when a line is right. A value that is not clear asks for its own answer.'}
          </p>
          <CheckValues
            documentId={step.record.id}
            saveLabel="Save the checks and continue"
            onSaved={(fields) => goAfter(step.record, step.after, fields)}
            onSkip={{ label: 'Check later', run: () => navigate(`/records/${step.record.id}`) }}
            onRetake={() => {
              setRetake(step.record);
              setCandidate(null);
              setStep({ name: 'capture' });
            }}
          />
        </div>
      );
      break;
    case 'prescription': {
      title = step.record.kind === 'discharge_summary' ? 'Save the medicines on discharge' : 'Save the prescription';
      const visit = prescriptionVisit(step.record, history.data ?? []);
      body = history.error ? (
        <ErrorPanel title="Could not check previous prescriptions" message={history.error.message} onRetry={history.reload} />
      ) : (
        <div className="flex flex-col gap-6">
          <section aria-labelledby="safety-title" className="max-w-2xl">
            <h2 id="safety-title" className="font-sans text-card-sm font-semibold">Safety check on these medicines</h2>
            <p className="mt-1 text-secondary text-ink-2">
              Fixed rules, with their source, checked against {self ? 'your' : `${they.possessive}`} recorded allergies and the medicine list. Nothing is saved yet.
            </p>
            {safety.error ? (
              <ErrorPanel className="mt-3" title="Could not run the safety check" message={safety.error.message} onRetry={safety.reload} />
            ) : safety.data ? (
              <FindingsList className="mt-3" findings={toPassportFindings(safety.data)} label="Safety check on these medicines" />
            ) : <p role="status" className="mt-3 text-ink-2">Checking…</p>}
          </section>
          <PrescriptionEnding
            discharge={step.record.kind === 'discharge_summary'}
            lines={step.lines}
            checks={step.checks}
            visit={visit}
            busy={busy || history.loading}
            onSave={async (lines, current) => {
              setBusy(true);
              try {
                const result = await savePrescription(services, step.record, lines, current, visit);
                setStep({ name: 'done', ...result, checks: step.checks });
              } catch (err) {
                fail(err);
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>
      );
      break;
    }
    case 'pack':
      title = 'Add it to the medicine list?';
      body = (
        <PackEnding
          line={step.line}
          allergyWarnings={allergyMatches(step.line, recordedAllergies(health.data ?? [])).map((m) => allergyWarning(step.line.productName, m))}
          interactions={interactionsOnAdding(step.line, {
            routine: (routine.data ?? []).filter((m) => m.status === 'taking'),
            age: ageOn(profile!.birthYear, deviceToday()),
            labs: labs.data ?? [],
          })}
          busy={busy}
          takesLabel={self ? 'I take it' : `${they.subject[0].toUpperCase()}${they.subject.slice(1)} ${verb(they, 'take')} it`}
          onChoose={async (choice, input) => {
            setBusy(true);
            try {
              if (choice !== 'keep') {
                await services.routine.add(pid, input, { status: choice, source: 'from_pack', documentId: step.record.id });
              }
              await fileAndFinish(
                step.record,
                choice === 'taking' ? `${input.productName} is now in the medicine list.`
                  : choice === 'uncertain' ? `${input.productName} is in the medicine list as not confirmed.`
                    : 'The photo is kept in the records.',
              );
            } catch (err) {
              const e = toServiceError(err);
              // The gate: values from a photo must be checked before they reach the routine.
              if (e.code === 'verification_required') {
                toast.show({ message: e.message, tone: 'error' });
                setStep({ name: 'check', record: step.record, after: 'pack' });
              } else fail(err);
            } finally {
              setBusy(false);
            }
          }}
        />
      );
      break;
    case 'file':
      title = 'Add it to the records?';
      body = (
        <Card>
          <h2 className="font-sans text-card-sm font-semibold">Everything is checked</h2>
          <p className="mt-2 text-ink-2">You can still edit the details later.</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await fileAndFinish(step.record, `${step.record.title} is in the records.`);
                } catch (err) {
                  fail(err);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Add it
            </Button>
            <Button variant="secondary" to={`/records/${step.record.id}`}>Not now</Button>
          </div>
        </Card>
      );
      break;
    case 'done': {
      title = 'Done';
      const pending = step.pending ?? [];
      const counts = step.checks ? checkCounts([...step.checks.values()]) : [];
      body = (
        <Card as="section" aria-labelledby="done-title">
          {step.saved && (
            <p className="mb-3 flex items-center gap-2 font-semibold text-teal-ink">
              <CircleCheck aria-hidden className="size-5 shrink-0" />
              {step.saved}
            </p>
          )}
          {(step.checks?.size ?? 0) > 1 && <p className="mb-3"><CheckCounts counts={counts} /></p>}
          <h2 id="done-title" className="font-sans text-card-sm font-semibold">{step.message}</h2>
          {pending.length > 0 && (
            <div className="mt-4">
              <h3 className="font-semibold text-ink">Waiting for your review</h3>
              <p className="text-secondary text-ink-2">Nothing on the list changes until you choose.</p>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-ink">
                {pending.map((r) => <li key={r.id}>{pendingText(r, r.line ? step.checks?.get(r.line.lineIndex) : undefined)}</li>)}
              </ul>
            </div>
          )}
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {pending.length > 0 && <Button to={`/records/${step.record.id}/review`}>Review changes</Button>}
            {step.proposal ? (
              <Button variant="secondary" onClick={() => void putOff(step.record.id, step.proposal!.id)}>Not now</Button>
            ) : (
              <Button variant={pending.length > 0 ? 'secondary' : 'primary'} to={`/records/${step.record.id}`}>Open the record</Button>
            )}
            {step.record.kind === 'prescription' && <Button variant="secondary" to="/passport#medicines">View calendar</Button>}
            {queue.length > 0 ? (
              <Button variant="secondary" onClick={() => startNext(queue)}>
                Continue with the next report ({queue.length} left)
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => { setRetake(null); startNext([]); }}>Add another record</Button>
            )}
          </div>
        </Card>
      );
      break;
    }
  }

  return (
    <div className="page-gutter py-6 md:py-12">
      {back}
      <h1 ref={heading} tabIndex={-1} className="mt-2 text-page-sm outline-none md:text-page">{title}</h1>
      <div className="mt-8">{body}</div>
    </div>
  );
}

function PrescriptionEnding({ discharge = false, lines, checks, visit, busy, onSave }: {
  /** The medicines on discharge of a discharge summary, saved like a prescription's. */
  discharge?: boolean;
  lines: ExtractedLine[];
  /** Each line as Check the values left it. A line with nothing to check is not in it. */
  checks: ReadonlyMap<number, LineCheck>;
  visit: ReturnType<typeof prescriptionVisit>;
  busy: boolean;
  onSave: (lines: ExtractedLine[], current: boolean) => void;
}) {
  const historical = visit === 'historical';
  const doc = discharge ? 'discharge summary' : 'prescription';
  const states = [...checks.values()];
  const waiting = states.filter((c) => c.state === 'waiting').length;
  const unknown = states.filter((c) => c.state === 'unknown').length;
  const counts = checkCounts(states);
  const [times, setTimes] = useState<Record<number, MedicineSchedule | null>>(() =>
    Object.fromEntries(lines.map((l) => [l.lineIndex, l.schedule ?? proposeSchedule(l.instruction, l.dosesPerDay)])));
  const save = (current: boolean) => onSave(lines.map((l) => ({ ...l, schedule: times[l.lineIndex] ?? null })), current);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<ScheduleDraft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const open = (l: ExtractedLine) => {
    setDraft(draftFrom(times[l.lineIndex]));
    setError(null);
    setEditing(l.lineIndex);
  };
  const use = () => {
    const problem = draftError(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setTimes({ ...times, [editing!]: scheduleFrom(draft) });
    setEditing(null);
  };
  return (
    <section aria-labelledby="rx-title" className="max-w-3xl">
      <h2 id="rx-title" className="font-sans text-card-sm font-semibold">{discharge ? 'Medicines on discharge' : 'Medicines on this prescription'}</h2>
      {states.length > 1 && <p className="mt-2"><CheckCounts counts={counts} /></p>}
      <p className="mt-1 text-ink-2">
        {historical
          ? `This ${doc} is older or already filed. Saving it leaves the current routine unchanged.`
          : 'Saving as current adds checked new medicines as taken. A change to a medicine already on the list waits for your review. You can edit the suggested times here or in the calendar.'}
      </p>
      <ul className="mt-4 flex flex-col divide-y divide-line border-y border-line">
        {lines.map((l) => {
          const s = times[l.lineIndex];
          const check = checks.get(l.lineIndex);
          return (
            <li key={l.lineIndex} className="py-4">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink [overflow-wrap:anywhere]">{l.productName}</span>
                {check?.state === 'waiting' ? <Pill tone="check">Not checked yet</Pill>
                  : check?.state === 'unknown' ? <Pill tone="amber">{UNKNOWN_TEXT[check.what].pill}</Pill>
                    : <Pill tone="grey">Checked</Pill>}
              </span>
              <span className="block text-secondary text-ink-2">{l.instruction || 'No instruction read'}</span>
              {l.warnings.map((w) => <span key={w} className="mt-1 block text-secondary text-amber-ink">{w}</span>)}
              {check?.state === 'unknown' && <span className="mt-1 block text-secondary text-amber-ink">Kept as unknown: not added to the medicine list or the calendar until someone reads it.</span>}
              {editing === l.lineIndex ? (
                <div className="mt-3 flex flex-col gap-3">
                  <ScheduleEditor value={draft} onChange={setDraft} error={error} legend={`When is ${l.productName} taken?`} />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={use}>Use these times</Button>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-secondary text-ink">
                    <span className="text-ink-3">When taken: </span>
                    {s ? `${describeSchedule(s)}${s.confirmed ? '' : ' (suggested)'}` : 'Not known'}
                  </span>
                  <button type="button" onClick={() => open(l)} aria-label={`Set the times for ${l.productName}`} className="min-h-11 px-1 font-semibold text-teal underline underline-offset-4 hover:text-teal-ink">
                    {s?.confirmed ? 'Change' : 'Set the times'}
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {waiting > 0 && (
        <p className="mt-4 text-ink-2">
          {waiting === 1 ? 'One medicine is' : `${waiting} medicines are`} not checked yet. Kept, but not added to any list until checked.
        </p>
      )}
      {unknown > 0 && (
        <p className="mt-4 text-ink-2">
          {unknown === 1 ? 'One medicine has a value' : `${unknown} medicines have values`} kept as unknown. Kept, but not added to any list until someone reads {unknown === 1 ? 'it' : 'them'}.
        </p>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button
          loading={busy}
          disabled={editing !== null}
          onClick={() => save(!historical)}
        >
          {discharge
            ? historical ? 'Save the medicines' : 'Save as current medicines'
            : historical ? 'Save prescription' : 'Save as current prescription'}
        </Button>
        {!historical && (
          <Button
            variant="secondary"
            disabled={busy || editing !== null}
            onClick={() => save(false)}
          >
            Save as record only
          </Button>
        )}
      </div>
    </section>
  );
}

function PackEnding({ line, allergyWarnings = [], interactions = [], busy, takesLabel, onChoose }: {
  line: ExtractedLine;
  /** The pack falls under a recorded allergy: said before it can be added. */
  allergyWarnings?: string[];
  /** Serious interactions it would make with the list: said before it can be added. */
  interactions?: AttentionItem[];
  busy: boolean;
  takesLabel: string;
  onChoose: (choice: 'taking' | 'uncertain' | 'keep', input: Omit<ExtractedLine, 'lineIndex' | 'warnings'>) => void;
}) {
  const [doses, setDoses] = useState(line.dosesPerDay === null ? '' : String(line.dosesPerDay));
  const [instruction, setInstruction] = useState(line.instruction);
  const [error, setError] = useState<string | null>(null);
  const [times, setTimes] = useState<ScheduleDraft>(() => draftFrom(line.schedule ?? proposeSchedule(line.instruction, line.dosesPerDay)));
  const [timesError, setTimesError] = useState<string | null>(null);
  const unclear = line.ingredients.some((i) => !(i.strength > 0));
  const input = () => {
    const n = doses.trim() ? Number(doses.replace(',', '.')) : null;
    if (n !== null && (!Number.isFinite(n) || n <= 0)) {
      setError('Please enter how many doses a day, like 1 or 3, or leave it empty.');
      return null;
    }
    setError(null);
    const problem = draftError(times);
    setTimesError(problem);
    if (problem) return null;
    // Left as "Not sure yet", the words typed above still give a suggestion to confirm later.
    const schedule = times.mode === 'unknown' ? proposeSchedule(instruction, n) : scheduleFrom(times);
    return { productName: line.productName, ingredients: line.ingredients, form: line.form, dosesPerDay: n, instruction: instruction.trim(), schedule };
  };
  const choose = (choice: 'taking' | 'uncertain' | 'keep') => {
    const value = input();
    if (value) onChoose(choice, value);
  };
  return (
    <Card as="section" aria-labelledby="pack-title">
      <h2 id="pack-title" className="font-sans text-card-sm font-semibold">{line.productName}</h2>
      <p className="mt-1 text-ink-2">
        {line.ingredients.length === 0 ? 'What it contains is not known, so CareVault cannot check it against the other medicines.'
          : line.ingredients.map((i) => (i.strength > 0 ? `${i.name} ${i.strength} ${i.unit}` : `${i.name}, strength not known`)).join(' + ')}
      </p>
      <div className="mt-2 flex flex-wrap gap-2"><Pill tone="grey">From a photo of the pack</Pill></div>
      {unclear && <p className="mt-4 text-ink-2">It can be added to the list once its strength is known. The photo is kept until then.</p>}
      <div className={unclear ? 'hidden' : 'mt-5 grid gap-4 sm:grid-cols-2'}>
        <Field label="Doses a day (optional)" hint="How often it is taken is rarely printed on a pack." inputMode="decimal" value={doses} onChange={(e) => setDoses(e.target.value)} error={error} />
        <Field label="How it is taken (optional)" hint="For example: 1 tablet, after dinner" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
        <div className="sm:col-span-2">
          <ScheduleEditor value={times} onChange={setTimes} error={timesError} legend="When is it taken? (optional)" />
        </div>
      </div>
      {(allergyWarnings.length > 0 || interactions.length > 0) && (
        <div role="alert" className="mt-5 rounded-panel border border-red-ink/40 bg-surface-muted p-4">
          {allergyWarnings.length > 0 && (
            <>
              <p className="font-semibold text-red-ink">This medicine matches a recorded allergy</p>
              <ul className="mt-1 flex flex-col gap-1">{allergyWarnings.map((w) => <li key={w}>{w}</li>)}</ul>
              <p className="mt-1 text-ink-2">{ALLERGY_ADVICE}</p>
            </>
          )}
          {interactions.length > 0 && (
            <>
              <p className={`font-semibold text-red-ink${allergyWarnings.length > 0 ? ' mt-4' : ''}`}>A serious interaction with a medicine on the list</p>
              <InteractionWarnings className="mt-2" items={interactions} />
            </>
          )}
        </div>
      )}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {!unclear && <Button onClick={() => choose('taking')} loading={busy}>{takesLabel}</Button>}
        {!unclear && <Button variant="secondary" onClick={() => choose('uncertain')} disabled={busy}>Not sure</Button>}
        <Button variant="secondary" onClick={() => choose('keep')} disabled={busy}>Just keep the photo</Button>
      </div>
    </Card>
  );
}
