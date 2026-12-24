// The answer from a model, after the router chose it (contract/askRouter.ts):
//  - RecordsAssistant: a question about this person's records, answered by the model on this device
//    (nothing is sent) or by the server's private model with the records masked;
//  - GeneralAssistant: a general health question, with only the masked question sent to Gemini.
// Before anything is sent, the family sees exactly what goes ("what the cloud sees") and presses
// Send, until they tick "Don't show this again". The answer itself leads, with one label for what
// kind of answer it is, its sources and one line for where it was made; what was sent and each step
// ("How this answer was found", with its time) are in the answer's Details. One call per question:
// nothing is sent twice when other data changes.
// When the model's own safety check (triage) flags the question, its answer is not shown: the
// emergency panel or the question for the doctor is, as for the device's own checks.
import { AlertTriangle, ChevronRight, FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { liveSteps, type RunState } from '../../../contract/agentTrace';
import type { CheckReason } from '../../../contract/answerCheck';
import { triageFlag, triageTopic, type CloudPreview as Preview, type GeneralAnswer, type ModelTriage } from '../../../contract/askCloud';
import type { ConversationTurn } from '../../../contract/askHistory';
import { afterFailure, GENERAL_UNAVAILABLE, modelLabel, type RouteDecision } from '../../../contract/askRouter';
import { AI_LIMIT_TEXT, type AskAnswer, type AssistantAnswer, type RoutineMedicine, type ServiceError } from '../../../contract/types';
import { Button } from '../../components/Button';
import { Pill } from '../../components/Pill';
import { toServiceError } from '../../hooks/toServiceError';
import { useCloudNotice, useProfile, useServices } from '../../hooks/useContexts';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { formatDate } from '../../lib/format';
import { answerLocally } from '../../lib/localModel';
import { statusPill } from '../passport/passportText';
import { LabValues, LibraryCards, resultLink } from './AnswerParts';
import { DoctorHandoff, EmergencyPanel } from './AskSafetyPanels';
import { ASSISTANT_SENDING, ASSISTANT_SLOW_MS, ASSISTANT_STARTING, ASSISTANT_WAITING, elapsedText, GENERAL_SENDING, sourceLink } from './askText';
import { AnswerDetails, AnswerTag, PrivacyLine, Typing } from './ChatParts';
import { CloudPreview, CloudSent } from './CloudPreview';
import { HowFound } from './HowFound';
import { previewSkipped, skipPreview, type PreviewTo } from './previewPrefs';

// ---------- one routed run: preview, send, answer ----------

type Phase<R> =
  | { step: 'preparing' }
  | { step: 'preview'; preview: Preview }
  | { step: 'cancelled'; preview: Preview }
  | { step: 'sending'; preview: Preview | null; skipped: boolean; startedAt: number }
  | { step: 'done'; preview: Preview | null; skipped: boolean; result: R; ms: number }
  | { step: 'error'; preview: Preview | null; skipped: boolean; error: ServiceError; ms: number; stage: 'prepare' | 'send' };

const previewOf = <R,>(p: Phase<R>) => ('preview' in p ? p.preview : null);
const skippedOf = <R,>(p: Phase<R>) => ('skipped' in p ? p.skipped : false);

/**
 * Runs one question through its route. With a preview (anything that leaves the device), nothing
 * is sent until Send, unless "Don't show this again" was ticked before for this destination.
 */
function useRoutedRun<R>({ to, prepare, send, onBusy }: {
  /** null: answered on this device, nothing to preview. */
  to: PreviewTo | null;
  prepare: () => Promise<Preview>;
  /** approved: the preview shown, which is exactly what may go (null: nothing leaves the device). */
  send: (approved: Preview | null) => Promise<R>;
  onBusy: (busy: boolean) => void;
}) {
  const [phase, setPhase] = useState<Phase<R>>(() => (to ? { step: 'preparing' } : { step: 'sending', preview: null, skipped: false, startedAt: Date.now() }));
  const [sendToken, setSendToken] = useState(to ? 0 : 1);
  // Prepared again when what would go changed after the preview.
  const [prepareToken, setPrepareToken] = useState(0);
  const [maskMs, setMaskMs] = useState<number | null>(null);
  const calls = useRef({ prepare, send });
  const approved = useRef<Preview | null>(null);
  useEffect(() => {
    calls.current = { prepare, send };
  });

  // What would be sent, masked on this device. Strict Mode replays effects on mount: only the
  // still-mounted effect may go on.
  useEffect(() => {
    if (!to) return;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      const started = Date.now();
      calls.current.prepare().then(
        (preview) => {
          if (!live) return;
          setMaskMs(Date.now() - started);
          approved.current = preview;
          if (previewSkipped(to)) {
            setPhase({ step: 'sending', preview, skipped: true, startedAt: Date.now() });
            setSendToken((n) => n + 1);
          } else {
            setPhase({ step: 'preview', preview });
          }
        },
        (err: unknown) => live && setPhase({ step: 'error', preview: null, skipped: false, error: toServiceError(err), ms: 0, stage: 'prepare' }),
      );
    });
    return () => {
      live = false;
    };
  }, [to, prepareToken]);

  useEffect(() => {
    if (sendToken === 0) return;
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      const started = Date.now();
      calls.current.send(approved.current).then(
        (result) => live && setPhase((p) => ({ step: 'done', preview: previewOf(p), skipped: skippedOf(p), result, ms: Date.now() - started })),
        (err: unknown) => {
          if (!live) return;
          const error = toServiceError(err);
          // The records or names changed since the preview, and nothing was sent: show what would go now.
          if (error.code === 'stale' && to) {
            approved.current = null;
            setPhase({ step: 'preparing' });
            setPrepareToken((n) => n + 1);
            return;
          }
          setPhase((p) => ({ step: 'error', preview: previewOf(p), skipped: skippedOf(p), error, ms: Date.now() - started, stage: 'send' }));
        },
      );
    });
    return () => {
      live = false;
    };
  }, [sendToken, to]);

  // The screen keeps the question while an answer is on its way (AskScreen: the minute only starts
  // when the answer arrives).
  const busy = phase.step === 'sending' || phase.step === 'preparing';
  useEffect(() => {
    onBusy(busy);
  }, [busy, onBusy]);
  useEffect(() => () => onBusy(false), [onBusy]);

  // Ticks while waiting, for the elapsed time and the live trace.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (phase.step !== 'sending') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase.step]);
  const elapsed = phase.step === 'sending' ? Math.max(0, now - phase.startedAt) : 0;

  const go = (preview: Preview | null) => {
    approved.current = preview;
    setPhase({ step: 'sending', preview, skipped: false, startedAt: Date.now() });
    setNow(Date.now());
    setSendToken((n) => n + 1);
  };
  return {
    phase,
    maskMs,
    elapsed,
    sendNow: (dontShowAgain: boolean) => {
      if (phase.step !== 'preview') return;
      if (dontShowAgain && to) skipPreview(to, true);
      go(phase.preview);
    },
    cancel: () => phase.step === 'preview' && setPhase({ step: 'cancelled', preview: phase.preview }),
    review: () => phase.step === 'cancelled' && setPhase({ step: 'preview', preview: phase.preview }),
    retry: () => go(previewOf(phase)),
  };
}

/** The trace's view of a run. */
function runState<R>(phase: Phase<R>, base: Pick<RunState, 'decision' | 'guardMs'>, label: string, sends: boolean, maskMs: number | null, elapsed: number): RunState {
  const preview = previewOf(phase);
  const status: RunState['preview'] = !sends ? undefined
    : phase.step === 'preparing' ? 'loading'
    : phase.step === 'preview' ? 'waiting'
    : phase.step === 'cancelled' ? 'cancelled'
    : skippedOf(phase) ? 'skipped' : 'sent';
  const model: RunState['model'] = phase.step === 'sending' ? { label, status: 'pending', ms: elapsed }
    : phase.step === 'done' ? { label, status: 'done', ms: phase.ms }
    : phase.step === 'error' && phase.stage === 'send' ? { label, status: 'failed', ms: phase.ms, error: phase.error.message, ...(phase.error.route ? { route: phase.error.route } : {}) }
    : undefined;
  return {
    ...base,
    masked: sends ? (preview?.masked ?? null) : undefined,
    maskMs,
    preview: status,
    model,
    ...(sends && preview?.to === 'records' ? { sentRecords: preview.records.length } : {}),
  };
}

/** The calm notice while a slow answer is awaited: the question is kept, with the time so far. */
function Waiting({ elapsed, model }: { elapsed: number; model: 'qwen' | 'gemini' | null }) {
  if (elapsed < ASSISTANT_SLOW_MS) return null;
  return (
    <div role="status" className="mt-3 rounded-panel border border-teal/30 bg-teal-tint px-4 py-3 text-teal-ink">
      <p>{model === 'gemini' ? ASSISTANT_WAITING : ASSISTANT_STARTING}</p>
      <p className="mt-1 text-secondary">Waiting for <span className="tabular-nums">{elapsedText(elapsed)}</span></p>
    </div>
  );
}

/**
 * What is shown instead of a model's answer its own safety check flagged: the emergency panel, or
 * the question for the doctor. After "It is not happening now", the question for the doctor when
 * that was flagged too; otherwise nothing here (null), and the caller shows what is left without
 * the model's words. The device's checks ran first and let the question through, so this only adds.
 */
function useTriagePanel(triage: ModelTriage | undefined, profileId: string, question: string): ReactNode {
  const { profile, prescribers } = useProfile();
  const [notNow, setNotNow] = useState(false);
  const flag = triageFlag(triage);
  if (flag === 'urgent' && !notNow && profile) {
    return <div className="mt-3"><EmergencyPanel byModel topic={triageTopic(triage)} profile={profile} onNotNow={() => setNotNow(true)} /></div>;
  }
  if (triage?.forDoctor) return <div className="mt-3"><DoctorHandoff byModel profileId={profileId} question={question} prescribers={prescribers} /></div>;
  return null;
}

/**
 * Follow-ups (ask-followups): the earlier turns that go with this question, masked by the services,
 * and where to report the answer shown, once, so it can join the conversation. Both absent: one
 * question at a time, as before.
 */
interface FollowUps {
  history?: readonly ConversationTurn[];
  onAnswered?: (answer: string) => void;
  /** The full preview was seen earlier in this visit: it is shown as one line. */
  previewSeen?: boolean;
  /** Told when the family sends from a preview, so the next one can be one line. */
  onPreviewSent?: () => void;
}

/** Reports the words shown for this question once, when there are any (not when withheld or flagged). */
function useReportAnswer(text: string | undefined, onAnswered: FollowUps['onAnswered']) {
  const reported = useRef(false);
  useEffect(() => {
    if (reported.current || !onAnswered || !text || !text.trim()) return;
    reported.current = true;
    onAnswered(text);
  }, [text, onAnswered]);
}

// ---------- a question about this person's records ----------

type AssistantState = { status: 'loading' } | { status: 'done'; answer: AssistantAnswer } | { status: 'error'; error: ServiceError };

export function RecordsAssistant({ profileId, question, decision, serverModel, localModel, localProgress, guardMs, lookup, hasResults, onBusy, children, history, onAnswered, previewSeen = false, onPreviewSent }: FollowUps & {
  profileId: string;
  question: string;
  decision: RouteDecision;
  serverModel: 'qwen' | 'gemini' | null;
  /** The on-device model's name, when it is ready. */
  localModel: string | null;
  /** While the on-device model loads: its progress, in words. */
  localProgress?: string | null;
  guardMs: number | null;
  lookup?: AskAnswer;
  hasResults: boolean;
  onBusy: (busy: boolean) => void;
  /** The search on this device, shown behind a toggle, or instead when the model cannot answer. */
  children: ReactNode;
}) {
  const services = useServices();
  const { run: whileSending } = useCloudNotice();
  const { profile } = useProfile();
  const firstName = profile?.name.split(' ')[0] ?? '';
  const routine = useServiceQuery((s) => s.routine.list(profileId), [profileId]);
  const onDevice = decision.route === 'device-model';
  const run = useRoutedRun<AssistantAnswer>({
    to: onDevice ? null : 'records',
    prepare: () => services.records.previewAssistant(profileId, question, history ? { history } : undefined),
    send: (approved) => (onDevice
      // The model in this browser reads the records unmasked: nothing leaves the device. With
      // follow-ups on (history given), the services mask everything for it too.
      ? services.records.askAssistant(profileId, question, { onDevice: (q, records, turns) => answerLocally(q, records, undefined, turns), ...(history ? { history } : {}) })
      : whileSending(ASSISTANT_SENDING, () => services.records.askAssistant(profileId, question, approved || history ? { ...(approved ? { approved } : {}), ...(history ? { history } : {}) } : undefined))),
    onBusy,
  });
  const { phase } = run;
  const answer = phase.step === 'done' ? phase.result : undefined;
  const label = onDevice
    ? modelLabel({ where: 'device', model: answer?.answeredBy?.model ?? localModel ?? '' })
    : modelLabel({ where: 'server', route: answer?.route, model: serverModel });
  const destination = serverModel === 'gemini' ? 'Google Gemini' : 'the private model on Modal';

  const failed = phase.step === 'error';
  const empty = failed && phase.error.code === 'not_found';
  // A limit on the server: the search on this device is the answer, and the app says why.
  const limit = failed ? phase.error.aiLimit ?? null : null;
  const cancelled = phase.step === 'cancelled';
  const useDevice = (failed && (hasResults || !!limit) && !empty) || cancelled;
  const state: AssistantState = phase.step === 'done' ? { status: 'done', answer: phase.result } : failed ? { status: 'error', error: phase.error } : { status: 'loading' };
  const trace = runState(phase, { decision, guardMs }, label, !onDevice, run.maskMs, run.elapsed);
  if (answer) trace.answer = answer;
  if (cancelled) trace.fallback = afterFailure(decision, 'cancelled', false);
  else if (empty) trace.fallback = afterFailure(decision, 'empty', false);
  else if (failed) trace.fallback = afterFailure(decision, 'error', false);
  const preview = previewOf(phase);

  const retry = <Button size="sm" variant="secondary" onClick={run.retry}>Try again</Button>;
  const sending = phase.step === 'sending';
  const shown = sending || phase.step === 'done' || failed;
  const flagged = useTriagePanel(answer?.triage, profileId, question);
  useReportAnswer(answer && !flagged ? answer.text : undefined, onAnswered);

  const send = (dontShowAgain: boolean) => {
    run.sendNow(dontShowAgain);
    onPreviewSent?.();
  };
  // The search on this device, behind Details unless it is the answer: the AI failed, was not
  // asked, or its words were held back (the answer check: contract/answerCheck.ts).
  const heldBack = !!answer && !flagged && (answer.withheld || (!!answer.checked && !answer.checked.ok) || !!answer.triage?.urgent);
  const deviceResults = !lookup && !useDevice && !cancelled && !failed;
  const deviceOpen = deviceResults && heldBack;
  const privacy = onDevice ? 'Answered on this device. Nothing was sent.'
    : cancelled ? 'Not sent. Searched on this device.'
    : preview && (phase.step === 'done' || sending) ? `Sent masked to ${destination}.`
    : null;

  return (
    <section aria-labelledby="assistant-title" aria-live="polite" aria-busy={sending && !lookup} className="rounded-card rounded-tl-sm border border-line bg-surface p-5 shadow-card md:p-6">
      <h2 id="assistant-title" className="sr-only">Assistant</h2>
      <AnswerTag kind="records" firstName={firstName} />
      {phase.step === 'preparing' && <p className="mt-2 text-ink-2">Preparing what would be sent…</p>}
      {phase.step === 'preview' && <CloudPreview compact={previewSeen} preview={phase.preview} destination={destination} onSend={send} onCancel={run.cancel} />}
      {cancelled && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-ink-2">Not sent. Here is what the search on this device found.</p>
          <Button size="sm" variant="secondary" onClick={run.review}>Review and send</Button>
        </div>
      )}
      {shown && (flagged ? flagged : lookup && !empty ? (
        <RecordReply lookup={lookup} state={state} />
      ) : useDevice ? (
        <div className="mt-3">{children}</div>
      ) : sending ? (
        <Typing label={onDevice ? (localProgress ? `${localProgress}. Your question is kept.` : 'Answering on this device…') : 'Looking through the records…'} />
      ) : failed ? (
        empty ? (
          <p className="mt-2">There are no records to answer from yet. <Link className="font-semibold text-teal underline" to="/records/add">Add a record</Link></p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-ink-2">{onDevice ? 'The model on this device couldn’t answer. You can try again or search this device.' : 'I couldn’t reach the AI service. You can try again or search this device.'}</p>
            {retry}
          </div>
        )
      ) : answer ? (
        <AssistantReply answer={answer} />
      ) : null)}
      {shown && deviceOpen && (
        <div className="mt-4">
          <p className="text-secondary font-semibold text-ink-3">What the search on this device found</p>
          {children}
        </div>
      )}
      {cancelled && <div className="mt-3">{children}</div>}
      {sending && !onDevice && <Waiting elapsed={run.elapsed} model={serverModel} />}
      {useDevice && failed && limit && (
        <p role="note" className="mt-4 rounded-panel bg-amber-tint px-3 py-2 text-secondary text-amber-ink">{AI_LIMIT_TEXT[limit]}</p>
      )}
      {useDevice && failed && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-secondary text-ink-3">
          <span>{limit ? 'From this device · AI limit reached' : 'From this device · AI couldn’t reply'}</span>
          {limit !== 'ai_day' && retry}
        </div>
      )}
      {privacy && <PrivacyLine sent={!onDevice && !cancelled}>{privacy}</PrivacyLine>}
      <AnswerDetails>
        {answer && !flagged && answer.quotes.length > 0 && <Quotes answer={answer} medicines={routine.data ?? []} />}
        {preview && (phase.step === 'done' || phase.step === 'sending' || failed) && <CloudSent preview={preview} destination={destination} />}
        <HowFound defaultOpen steps={liveSteps(trace)} />
        {deviceResults && !deviceOpen && (
          <div>
            <p className="text-secondary font-semibold text-ink-3">What the search on this device found</p>
            {children}
          </div>
        )}
      </AnswerDetails>
      {!lookup && failed && !useDevice && children}
    </section>
  );
}

// The links are available as soon as the device finds them. A slow or failed AI
// summary can never hide a matching document or change which links are shown.
function RecordReply({ lookup, state }: { lookup: AskAnswer; state: AssistantState }) {
  const { prescribers } = useProfile();
  const hits = lookup.documents;
  const doctor = prescribers.find((p) => p.id === lookup.query?.prescriberId);
  const prescriptions = lookup.query?.kinds?.[0] === 'prescription';
  const noun = prescriptions ? 'prescription' : 'record';
  const localText = hits.length
    ? `I found ${hits.length} ${noun}${hits.length === 1 ? '' : 's'}${doctor ? ` from ${doctor.name}` : ''}.`
    : 'I couldn’t find any matching records on this device.';
  const summary = state.status === 'done' && !state.answer.withheld && state.answer.documents.length
    ? state.answer.text : '';
  return (
    <div className="mt-2">
      <p className="text-[length:calc(18px*var(--text-scale))] leading-relaxed text-ink">{summary || localText}</p>
      {lookup.labs && (
        <div className="mt-4">
          <p className="whitespace-pre-line text-ink">{lookup.text.split('\n')[0]}</p>
          <LabValues values={lookup.labs} />
        </div>
      )}
      {hits.length > 0 && (
        <ul aria-label="Records found" className="mt-4 flex flex-col gap-2">
          {hits.map(({ document: d }) => (
            <li key={d.id}>
              <Link to={`/records/${d.id}`} className={resultLink}>
                <span className="flex min-w-0 items-start gap-3">
                  <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-teal" />
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">{d.title}</span>
                    <span className="block text-ink-2">{d.clinicalDate ? formatDate(d.clinicalDate) : 'Date not known'}</span>
                    {d.facility && <span className="block text-secondary text-ink-3">{d.facility}</span>}
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {state.status === 'loading' && hits.length > 0 && <p role="status" className="mt-3 text-secondary text-ink-3">Preparing a summary…</p>}
    </div>
  );
}

/** What is said instead of words the answer check held back (contract/answerCheck.ts). */
const HELD_BACK: Partial<Record<CheckReason, string>> = {
  advice: 'The model’s words read like advice, so they are not shown. Here is what the records say.',
  dose: 'The model’s words gave a dose the records don’t give, so they are not shown. Here is what the records say.',
  judgement: 'The model’s words read like a diagnosis or a judgement, so they are not shown. Here is what the records say.',
};

function AssistantReply({ answer: a }: { answer: AssistantAnswer }) {
  const device = a.answeredBy?.where === 'device' ? a.answeredBy : null;
  return (
    <div className="mt-3 flex flex-col gap-3">
      {a.triage?.urgent ? (
        <p className="text-ink-2">The assistant flagged this as a possible emergency, so its words are not shown. Here is what the records say.</p>
      ) : device?.check === 'not_found' ? (
        <p className="text-ink-2">The on-device model could not find this in the records. The records don&rsquo;t say this clearly: check the records it used, or ask the doctor.</p>
      ) : a.withheld ? (
        <p className="text-ink-2">{HELD_BACK[a.checked?.reason ?? 'advice'] ?? HELD_BACK.advice}</p>
      ) : a.checked && !a.checked.ok ? (
        <p className="text-ink-2">The records don&rsquo;t say this clearly, so the model&rsquo;s words are not shown. Here is what the search on this device found; check the records, or ask the doctor.</p>
      ) : a.text ? (
        <p className="whitespace-pre-line text-[length:calc(18px*var(--text-scale))] leading-relaxed text-ink">{a.text}</p>
      ) : null}
      {device && (
        <p className="rounded-panel bg-amber-tint px-3 py-2 text-secondary text-amber-ink">
          {device.check === 'records_do_not_say'
            ? 'Checked by the search on this device: no record mentions it. The model was not asked.'
            : 'Answered by the small model on this device: check the records it used.'}
        </p>
      )}

      {a.duplicates.length > 0 && (
        <ul aria-label="Same ingredient" className="flex flex-col gap-1">
          {a.duplicates.map((d) => (
            <li key={d.ingredient} className="flex items-start gap-2 text-amber-ink">
              <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
              <span>{d.products.join(' and ')} both contain {d.ingredient}.</span>
            </li>
          ))}
        </ul>
      )}

      {/* The sources: each record the answer used, one line each. */}
      {a.documents.length > 0 && (
        <ul aria-label="Records used" className="flex flex-col gap-1">
          {a.documents.map((d) => (
            <li key={d.documentId}>
              <Link to={`/records/${d.documentId}`} className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal-ink underline-offset-4 hover:underline">
                <FileText aria-hidden className="size-4 shrink-0" />
                <span>{d.title} · {d.clinicalDate ? formatDate(d.clinicalDate) : 'Date not known'}</span>
                <ChevronRight aria-hidden className="size-4 shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {a.closing && <p className="text-secondary text-ink-2">{a.closing}</p>}
    </div>
  );
}

/** What each prescription says, word for word, with the prescription it is from. */
function Quotes({ answer: a, medicines }: { answer: AssistantAnswer; medicines: RoutineMedicine[] }) {
  return (
    <ul aria-label="What the prescriptions say" className="flex flex-col divide-y divide-line border-y border-line">
      {a.quotes.map((q) => {
        const medicine = medicines.find((m) => m.id === q.medicineId);
        return (
          <li key={`${q.medicineId ?? q.productName}:${q.documentId ?? ''}`} className="py-3">
            <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
              {q.medicineId ? <Link to={`/passport/medicines/${q.medicineId}`} className="underline-offset-4 hover:underline">{q.productName}</Link> : q.productName}
              {medicine && (medicine.status !== 'taking' || medicine.legacyReviewPending) && <Pill spec={statusPill(medicine)} />}
            </p>
            {q.instruction && <p className="text-ink">&ldquo;{q.instruction}&rdquo;</p>}
            <p className="text-secondary text-ink-3">
              {q.documentId ? (
                <Link to={`/records/${q.documentId}`} className="font-semibold text-teal underline underline-offset-4 hover:text-teal-ink">
                  {[q.prescriberName, q.documentDate ? formatDate(q.documentDate) : null].filter(Boolean).join(' · ') || q.documentTitle || 'The prescription'}
                </Link>
              ) : 'As reported, no prescription added'}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- a general health question ----------

export function GeneralAssistant({ profileId, question, decision, guardMs, library, onBusy, fallback, history, onAnswered, previewSeen = false, onPreviewSent }: FollowUps & {
  profileId: string;
  question: string;
  decision: RouteDecision;
  guardMs: number | null;
  /** The bundled library's answer on this device, when it has cards for the question. */
  library: AskAnswer | null;
  onBusy: (busy: boolean) => void;
  /** What is shown when Gemini cannot answer or the family chose not to send: the library, or why not. */
  fallback: ReactNode;
}) {
  const services = useServices();
  const { run: whileSending } = useCloudNotice();
  const run = useRoutedRun<GeneralAnswer>({
    to: 'general',
    prepare: () => services.records.previewGeneral(profileId, question, history ? { history } : undefined),
    send: (approved) => whileSending(GENERAL_SENDING, () => services.records.askGeneral(profileId, question, approved || history ? { ...(approved ? { approved } : {}), ...(history ? { history } : {}) } : undefined)),
    onBusy,
  });
  const { phase } = run;
  const answer = phase.step === 'done' ? phase.result : undefined;
  const label = modelLabel({ where: 'server', route: answer?.route, model: 'gemini' });
  const failed = phase.step === 'error';
  const off = failed && phase.error.code === 'not_configured';
  const generalLimit = failed ? phase.error.aiLimit ?? null : null;
  const cancelled = phase.step === 'cancelled';
  const cards = library?.library?.cards ?? [];
  const trace = runState(phase, { decision, guardMs }, label, true, run.maskMs, run.elapsed);
  if (answer) trace.general = answer;
  if (cancelled || failed) trace.fallback = afterFailure(decision, cancelled ? 'cancelled' : off ? 'off' : 'error', cards.length > 0);
  const preview = previewOf(phase);
  const sending = phase.step === 'sending';
  const flagged = useTriagePanel(answer?.triage, profileId, question);
  useReportAnswer(answer && !flagged ? answer.text : undefined, onAnswered);

  const send = (dontShowAgain: boolean) => {
    run.sendNow(dontShowAgain);
    onPreviewSent?.();
  };
  const privacy = cancelled ? 'Not sent. No records used.'
    : preview && (phase.step === 'done' || sending) ? 'No records used. Only the masked question went to Gemini.'
    : null;

  return (
    <section aria-labelledby="general-title" aria-live="polite" aria-busy={sending} className="rounded-card rounded-tl-sm border border-line bg-surface p-5 shadow-card md:p-6">
      <h2 id="general-title" className="sr-only">General answer</h2>
      <AnswerTag kind="general" firstName="" />
      {phase.step === 'preparing' && <p className="mt-2 text-ink-2">Preparing what would be sent…</p>}
      {phase.step === 'preview' && <CloudPreview compact={previewSeen} preview={phase.preview} destination="Gemini" onSend={send} onCancel={run.cancel} />}
      {sending && <Typing label="Asking Gemini…" />}
      {sending && <Waiting elapsed={run.elapsed} model="gemini" />}
      {answer && (flagged ?? <GeneralReply answer={answer} library={cards.length > 0} />)}
      {answer && !flagged && cards.length > 0 && <div className="mt-4"><LibraryCards cards={cards} separate /></div>}
      {(cancelled || failed) && (
        <div className="mt-2 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-ink-2">{cancelled ? 'Not sent.' : off ? 'Gemini isn’t set up on this server.' : generalLimit ? 'AI has been used as much as this server allows for now, so Gemini was not asked.' : 'Gemini couldn’t be reached.'} {cards.length > 0 ? 'Here is what CareVault’s library says.' : ''}</p>
            {cancelled ? <Button size="sm" variant="secondary" onClick={run.review}>Review and send</Button> : !off && generalLimit !== 'ai_day' && <Button size="sm" variant="secondary" onClick={run.retry}>Try again</Button>}
          </div>
          {fallback}
        </div>
      )}
      {privacy && <PrivacyLine sent={!cancelled}>{privacy}</PrivacyLine>}
      <AnswerDetails>
        {preview && (phase.step === 'done' || sending || failed) && <CloudSent preview={preview} destination="Gemini" />}
        <HowFound defaultOpen steps={liveSteps(trace)} />
      </AnswerDetails>
    </section>
  );
}

/**
 * A web address on a public health site (askText.ts sourceLink) as a link that sends nothing with
 * it; anything else, the source as written, as plain text.
 */
function Source({ text }: { text: string }) {
  const url = sourceLink(text);
  return url
    ? <a href={url.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="font-semibold text-teal-ink underline underline-offset-2">{url.hostname.replace(/^www\./, '')}</a>
    : <span>{text}</span>;
}

// Why a general answer is not shown, in fixed words; never the words held back.
const GENERAL_HELD: Partial<Record<CheckReason, string>> = {
  advice: 'The answer read like advice to start, stop or change a medicine, so it is not shown.',
  dose: 'The answer gave a dose or how often to take a medicine, so it is not shown.',
  judgement: 'The answer read like a diagnosis or a judgement, so it is not shown.',
  no_source: 'The answer came without a source, so it is not shown.',
};

function GeneralReply({ answer: a, library }: { answer: GeneralAnswer; library: boolean }) {
  // After "It is not happening now" on the model's urgent flag: its words stay hidden.
  const urgent = !!a.triage?.urgent;
  const reason = urgent ? null : a.checked?.reason ?? (a.withheld ? 'advice' : null);
  return (
    <div className="mt-2 flex flex-col gap-3">
      {urgent
        ? <p className="text-ink-2">The assistant flagged this as a possible emergency, so its answer is not shown. {library ? 'Here is what CareVault’s library says.' : 'A doctor or pharmacist can answer this.'}</p>
        : reason
        ? <p className="text-ink-2">{GENERAL_HELD[reason] ?? GENERAL_HELD.advice} {library ? 'Here is what CareVault’s library says.' : 'A doctor or pharmacist can answer this.'}</p>
        : <p className="whitespace-pre-line text-[length:calc(18px*var(--text-scale))] leading-relaxed text-ink">{a.text}</p>}
      {!reason && !urgent && a.sources.length > 0 && (
        <p className="text-secondary text-ink-3">
          Sources:{' '}
          {a.sources.map((s, i) => <span key={s}>{i > 0 && ', '}<Source text={s} /></span>)}
        </p>
      )}
      <p className="text-secondary text-ink-3">General information, not about this person’s own results, and not medical advice. For them, ask their doctor or pharmacist.</p>
    </div>
  );
}

/** A general question nothing here can answer. */
export function GeneralUnavailable() {
  return (
    <div className="rounded-panel bg-grey-tint p-4">
      <p className="text-ink">{GENERAL_UNAVAILABLE}</p>
    </div>
  );
}
