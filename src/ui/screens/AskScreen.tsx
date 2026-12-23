// Ask, UI spec 4.12: one question box with example chips. Two answers can come back:
//  - records.ask reads the question with fixed rules and searches the records on this device;
//  - records.askAssistant, once the family agrees, sends the matching records of this profile to the
//    server's AI model. It quotes the prescriptions and links them; it never advises.
// One question at a time, held only in this screen: never in the address, the browser's history or
// storage. It is gone when Ask is left, the profile changes, or the tab is away for over a minute.
// Before either answer, two checks run on the device (contract/askSafety.ts): a possible emergency
// interrupts everything, and a request for the doctor's judgement becomes a question for the visit.
// Neither is ever sent to the AI. The question asked just before, within a minute and in this tab
// only, is read together with the new one for the emergency check; it is never stored.
import { AlertTriangle, ArrowRight, ArrowUpRight, BookOpen, ChevronRight, FileText, FlaskConical, MessageCircleQuestion, Pill as PillIcon, Search, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode, RefObject } from 'react';
import { Link, useSearchParams } from 'react-router';
import { askSteps, assistantSteps, guardrailSteps } from '../../contract/agentTrace';
import { isRecordLookup } from '../../contract/assistant';
import { labResultText } from '../../contract/askLabs';
import { needsDoctor, urgentTopic } from '../../contract/askSafety';
import type { AskAnswer, AssistantAnswer, Prescriber, RoutineMedicine, ServiceError } from '../../contract/types';
import { Button } from '../components/Button';
import { ErrorPanel } from '../components/ErrorPanel';
import { Field } from '../components/Field';
import { Pill } from '../components/Pill';
import { SkeletonList } from '../components/Skeleton';
import { toServiceError } from '../hooks/toServiceError';
import { useCloudNotice, useProfile, useServices } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { formatDate } from '../lib/format';
import { howTaken, statusPill } from './passport/passportText';
import { DoctorHandoff, EmergencyPanel } from './ask/AskSafetyPanels';
import { HowFound } from './ask/HowFound';
import { ASK_FOOTER, ASSISTANT_SENDING, ASSISTANT_SLOW_MS, ASSISTANT_STARTING, examples, kindLabel, lookingFor, NOT_UNDERSTOOD, resultMeta } from './ask/askText';

/** How long the question asked before still counts for the emergency check. */
export const FOLLOW_UP_MS = 60_000;

/** The question on screen, and the one asked just before it when it was a follow-up. */
interface Asked {
  id: number;
  text: string;
  previous: string | null;
}

// A new profile starts a new conversation: the shell remounts the screen on a profile switch.
export function AskScreen() {
  useDocumentTitle('Ask');
  const { profile, prescribers } = useProfile();
  const pid = profile!.id;
  const [params, setParams] = useSearchParams();
  // An old link with the question in the address (?q=): the question is put in the box, never
  // sent by itself, and taken out of the address so it is not kept in the browser's history.
  const [legacy] = useState(() => (params.get('q') ?? '').trim().slice(0, 500));
  useEffect(() => {
    if (params.has('q')) setParams({}, { replace: true });
  }, [params, setParams]);
  const [draft, setDraft] = useState(legacy);
  const [asked, setAsked] = useState<Asked | null>(null);
  // Emergency help stays on screen when the conversation expires; the question itself does not.
  const [keptEmergency, setKeptEmergency] = useState<ReturnType<typeof urgentTopic>>(null);
  const question = asked?.text ?? '';
  const answer = useServiceQuery((s) => s.records.ask(pid, question), [pid, question], { enabled: question !== '' });
  const settings = useServiceQuery((s) => s.settings.get(), []);
  const chips = examples(profile!);

  // The conversation lasts a minute from the last edit or question. Reading, scrolling or a reply
  // arriving does not extend it. After that the next action starts afresh: only an unsent draft
  // stays. Nothing here is stored, put in the address or sent anywhere.
  const lastActive = useRef(0);
  const hiddenAt = useRef<number | null>(null);
  // The text last sent. While it is still in the box under the AI's reply, the box shows empty.
  const [sent, setSent] = useState<string | null>(null);
  const topic = question ? urgentTopic(question, asked?.previous ?? null) : null;
  const [notNow, setNotNow] = useState<number | null>(null);
  const emergencyTopic = asked ? (topic !== null && notNow !== asked.id ? topic : null) : keptEmergency;
  const emergency = emergencyTopic !== null;

  /** Ends the conversation when it has been idle too long. True when it did. */
  const expireIfIdle = (now: number) => {
    if (!asked || now - lastActive.current <= FOLLOW_UP_MS) return false;
    end(false);
    return true;
  };
  const end = (dropDraft: boolean) => {
    setKeptEmergency(emergencyTopic);
    setAsked(null);
    setNotNow(null);
    if (dropDraft || draft === sent) setDraft('');
    setSent(null);
  };
  const edit = (text: string) => {
    const now = Date.now();
    expireIfIdle(now);
    lastActive.current = now;
    setDraft(text);
  };
  const ask = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const now = Date.now();
    const expired = expireIfIdle(now);
    const previous = !expired && asked && asked.text !== text ? asked.text : null;
    lastActive.current = now;
    setKeptEmergency(null);
    setAsked({ id: (asked?.id ?? 0) + 1, text, previous });
    setSent(text);
    setDraft(text);
  };
  // A tab left in the background for over a minute comes back empty, draft included, and a reply
  // that arrives late is dropped with the conversation it belonged to. Emergency help stays.
  const emergencyNow = useRef(emergencyTopic);
  useEffect(() => {
    emergencyNow.current = emergencyTopic;
  });
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current;
      hiddenAt.current = null;
      if (away !== null && Date.now() - away > FOLLOW_UP_MS) {
        setKeptEmergency(emergencyNow.current);
        setAsked(null);
        setNotNow(null);
        setDraft('');
        setSent(null);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // The server says whether it has a model to answer with; a hosted demo without one offers no AI.
  const assistantAvailable = settings.data?.assistantAvailable ?? false;
  // A hosted demo may ask for its AI access code first; until then, the offer asks for it.
  const signInNeeded = settings.data?.aiSignInNeeded ?? false;
  const assistantOn = assistantAvailable && !signInNeeded && (settings.data?.assistantAllowed ?? false);
  // With AI on, wake a model that scaled to zero while the question is still being typed.
  const services = useServices();
  useEffect(() => {
    if (assistantOn) void services.settings.warmAssistant();
  }, [assistantOn, services]);
  const turn = asked?.id ?? 0;
  const forDoctor = !emergency && question !== '' && needsDoctor(question);
  // "Which one did you mean?" is answered on this device: a question asked back is never guessed
  // by the AI, so the AI waits for the search here to say whether it is one.
  const clarify = answer.data?.kind === 'clarify';
  // A general question is answered from the library on this device; the AI never sees it.
  const libraryOnly = answer.data?.kind === 'library';
  const showReply = assistantOn && !!question && !emergency && !forDoctor && !answer.loading && !clarify && !libraryOnly;
  const lookup = isRecordLookup(question) && answer.data?.kind === 'documents' ? answer.data : undefined;
  const [deviceOnly, setDeviceOnly] = useState(false);
  const resultStart = useRef<HTMLParagraphElement>(null);
  const offer = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // A question chosen near the bottom may leave the next action above the mobile viewport.
    const target = showReply ? resultStart.current : offer.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    if (target.getBoundingClientRect().top < 80 || target.getBoundingClientRect().bottom > window.innerHeight - 90) {
      target.scrollIntoView?.({ block: 'start' });
    }
  }, [turn, showReply, deviceOnly, settings.loading]);
  const disable = useServiceAction((s) => s.settings.setAssistantAllowed(false), { success: 'AI is off. Questions stay on this device.' });
  const localResults = (
    <section className="empty:hidden" aria-label={showReply ? 'Records found' : 'Answer'} aria-live="polite" aria-busy={answer.loading}>
      {!question ? null : answer.loading ? (
        <SkeletonList count={2} label="Looking through the records" />
      ) : answer.error ? (
        <ErrorPanel title="The question could not be answered" message={answer.error.message} onRetry={answer.reload} />
      ) : answer.data ? (
        <div className="flex flex-col gap-4">
          <Answer answer={answer.data} prescribers={prescribers} chips={chips} onAsk={ask} />
          {!showReply && <HowFound steps={[...guardrailSteps(forDoctor), ...askSteps(answer.data)]} />}
        </div>
      ) : null}
    </section>
  );
  const suggestions = (
    <section aria-labelledby="examples-title">
      <h2 id="examples-title" className="font-sans font-semibold text-ink-2">Examples</h2>
      <Chips chips={chips} onAsk={ask} className="mt-3" />
    </section>
  );

  return (
    <div className="page-gutter py-6 md:py-9">
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <header>
          <div className="flex items-center justify-between gap-3">
            <h1 className="section-title">Ask</h1>
            {assistantOn && (
              <Button variant="secondary" size="sm" loading={disable.pending} onClick={() => {
                setDeviceOnly(true);
                void disable.run();
              }}>Turn off AI</Button>
            )}
          </div>
          <p className="mt-2 text-ink-2">About {profile!.name.split(' ')[0]}&rsquo;s records, medicines, doctors and dates.</p>
        </header>

        <div className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 shadow-card md:p-6">
          <QuestionForm inputRef={input} text={showReply && draft === sent ? '' : draft} onEdit={edit} another={showReply} onAsk={ask} />
          {legacy && !asked && draft === legacy && <p className="text-secondary text-ink-3">Press Ask to search for this question. Nothing was searched yet.</p>}
          {!question && suggestions}
          {question && settings.data && assistantAvailable && !assistantOn && !emergency && !forDoctor && !clarify && !libraryOnly && !answer.loading && (
            deviceOnly ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <p className="text-ink-2">Searching this device only</p>
                <Button size="sm" variant="secondary" onClick={() => setDeviceOnly(false)}>Use AI</Button>
              </div>
            ) : <AssistantOffer offerRef={offer} model={settings.data.assistantModel} signIn={signInNeeded} onDecline={() => setDeviceOnly(true)} />
          )}
        </div>

        {emergency ? (
          <EmergencyPanel topic={emergencyTopic} profile={profile!} onNotNow={() => {
            if (asked) setNotNow(asked.id);
            setKeptEmergency(null);
          }} />
        ) : forDoctor ? (
          <>
            <DoctorHandoff key={turn} profileId={pid} question={question} prescribers={prescribers} />
            {answer.data?.understood && localResults}
          </>
        ) : showReply ? (
          <>
            <p ref={resultStart} tabIndex={-1} className="max-w-[92%] scroll-mt-24 self-end rounded-card rounded-br-sm bg-teal px-5 py-3 text-[length:calc(18px*var(--text-scale))] text-white outline-none [overflow-wrap:anywhere]">{question}</p>
            <AssistantPart key={turn} profileId={pid} question={question} lookup={lookup} hasResults={!!answer.data?.understood}>
              {localResults}
            </AssistantPart>
            <Button variant="secondary" onClick={() => {
              input.current?.focus();
              input.current?.scrollIntoView?.({ block: 'center' });
            }}>Ask another question</Button>
          </>
        ) : localResults}
        {question && suggestions}
        <footer className="text-center text-secondary text-ink-3">{ASK_FOOTER}</footer>
      </div>
    </div>
  );
}

/** Where the question goes, in the words the offer uses. */
const MODEL_NAME = {
  qwen: 'CareVault’s own copy of the open model Qwen, run on Modal,',
  gemini: 'Google Gemini',
} as const;

function AssistantOffer({ offerRef, model, signIn, onDecline }: {
  offerRef: RefObject<HTMLElement | null>;
  model: 'gemini' | 'qwen' | null;
  /** The site asks for its AI access code before the first answer. */
  signIn: boolean;
  onDecline: () => void;
}) {
  const [code, setCode] = useState('');
  const [missing, setMissing] = useState(false);
  const allow = useServiceAction(async (s, typed: string | null) => {
    if (typed !== null) await s.settings.signInAi(typed);
    await s.settings.setAssistantAllowed(true);
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (signIn && !code.trim()) {
      setMissing(true);
      return;
    }
    void allow.run(signIn ? code : null);
  };
  return (
    <section ref={offerRef} tabIndex={-1} aria-labelledby="assistant-offer" className="scroll-mt-24 border-t border-line pt-5 outline-none">
      <h2 id="assistant-offer" className="flex items-center gap-2 text-[length:calc(19px*var(--text-scale))] font-semibold">
        <Sparkles aria-hidden className="size-5 text-teal" />
        Get an answer with AI?
      </h2>
      <p className="mt-2 leading-relaxed text-ink-2">{MODEL_NAME[model ?? 'gemini']} will receive your question, medicines, allergies and details from this profile’s records.</p>
      <p className="mt-2 text-ink-2">Your choice applies to all profiles on this device. Turn off AI here anytime.</p>
      <form noValidate onSubmit={submit} className="mt-4 flex flex-col gap-3">
        {signIn && (
          <Field
            id="ai-access-code"
            label="AI access code"
            type="password"
            autoComplete="off"
            hint="This demo keeps AI for people with the code. Ask whoever shared the site with you."
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setMissing(false);
            }}
            error={missing ? 'Enter the access code.' : allow.error?.code === 'bad_passphrase' ? allow.error.message : undefined}
          />
        )}
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button type="submit" loading={allow.pending}>{signIn ? 'Sign in and ask' : 'Allow and ask'}</Button>
          <Button type="button" variant="secondary" disabled={allow.pending} onClick={onDecline}>Search this device only</Button>
        </div>
      </form>
    </section>
  );
}

// ---------- the assistant ----------

type AssistantState = { status: 'loading' } | { status: 'done'; answer: AssistantAnswer; ms: number } | { status: 'error'; error: ServiceError };

/** One call per question: the answer is not refreshed when other data changes, so nothing is sent twice. */
function AssistantPart({ profileId, question, lookup, hasResults, children }: {
  profileId: string;
  question: string;
  lookup?: AskAnswer;
  hasResults: boolean;
  children: ReactNode;
}) {
  const services = useServices();
  const { run: whileSending } = useCloudNotice();
  const routine = useServiceQuery((s) => s.routine.list(profileId), [profileId]);
  const [state, setState] = useState<AssistantState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // An open model that scaled to zero takes a minute or two to start: say so instead of looking stuck.
  const [slowAttempt, setSlowAttempt] = useState<number | null>(null);
  const loading = state.status === 'loading';
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlowAttempt(attempt), ASSISTANT_SLOW_MS);
    return () => clearTimeout(timer);
  }, [loading, attempt]);
  const slow = loading && slowAttempt === attempt;

  useEffect(() => {
    let live = true;
    // Strict Mode replays effects on mount. Only the still-mounted effect may send records.
    queueMicrotask(() => {
      if (!live) return;
      const started = performance.now();
      void whileSending(ASSISTANT_SENDING, () => services.records.askAssistant(profileId, question)).then(
        (answer) => live && setState({ status: 'done', answer, ms: performance.now() - started }),
        (err: unknown) => live && setState({ status: 'error', error: toServiceError(err) }),
      );
    });
    return () => {
      live = false;
    };
  }, [services, whileSending, profileId, question, attempt]);

  const failed = state.status === 'error';
  const useDevice = failed && hasResults;
  const retry = (
    <Button size="sm" variant="secondary" onClick={() => {
      setState({ status: 'loading' });
      setAttempt((n) => n + 1);
    }}>Try again</Button>
  );

  return (
    <>
      <section aria-labelledby="assistant-title" aria-live="polite" aria-busy={state.status === 'loading' && !lookup} className="rounded-card rounded-tl-sm border border-line bg-surface p-5 shadow-card md:p-6">
        <h2 id="assistant-title" className="flex items-center gap-2 font-semibold text-teal-ink">
          <Sparkles aria-hidden className="size-5" />
          Assistant
        </h2>
        {lookup ? (
          <RecordReply lookup={lookup} state={state} />
        ) : useDevice ? (
          <div className="mt-3">{children}</div>
        ) : state.status === 'loading' ? (
          <p className="mt-2 text-ink-2">Looking through the records…</p>
        ) : failed ? (
          state.error.code === 'not_found' ? (
            <p className="mt-2">There are no records to answer from yet. <Link className="font-semibold text-teal underline" to="/records/add">Add a record</Link></p>
          ) : (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <p className="text-ink-2">I couldn’t reach the AI service. You can try again or search this device.</p>
              {retry}
            </div>
          )
        ) : (
          <AssistantReply answer={state.answer} medicines={routine.data ?? []} />
        )}
        {state.status === 'loading' && slow && <p role="status" className="mt-3 rounded-panel border border-teal/30 bg-teal-tint px-4 py-3 text-teal-ink">{ASSISTANT_STARTING}</p>}
        {state.status === 'done' && <div className="mt-4"><HowFound steps={[...guardrailSteps(false), ...assistantSteps(state.answer, state.ms)]} /></div>}
        {useDevice && state.error.code !== 'not_found' && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-secondary text-ink-3">
            <span>From this device · AI couldn’t reply</span>
            {retry}
          </div>
        )}
      </section>
      {!lookup && !useDevice && (failed ? children : (
        <details className="group">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 font-semibold text-teal-ink">
            <ChevronRight aria-hidden className="size-5 group-open:rotate-90" />
            View search results from this device
          </summary>
          {children}
        </details>
      ))}
    </>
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

// What a test is, from the bundled library, each card with its source. A link opens the exact
// page in a new tab with no referrer, so nothing about the question or the person goes with it.
function LibraryCards({ cards, separate }: { cards: NonNullable<AskAnswer['library']>['cards']; separate: boolean }) {
  return (
    <section aria-label="General information" className={separate ? 'border-t border-line pt-4' : undefined}>
      {separate && <h2 className="font-sans font-semibold text-ink-2">About the test, in general</h2>}
      <div className="mt-2 flex flex-col gap-3">
        {cards.map((c) => (
          <article key={c.id} aria-labelledby={`card-${c.id}`} className="rounded-panel border border-line bg-surface px-4 py-3">
            <h3 id={`card-${c.id}`} className="flex items-center gap-2 font-semibold text-ink">
              <BookOpen aria-hidden className="size-5 shrink-0 text-ink-3" />
              {c.title}
            </h3>
            {c.summary.map((p) => <p key={p} className="mt-2 text-ink">{p}</p>)}
            <p className="mt-3 text-secondary text-ink-3">
              Source:{' '}
              {c.sources.map((src, i) => (
                <span key={src.url}>
                  {i > 0 && ', '}
                  <a href={src.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="font-semibold text-teal-ink underline underline-offset-2">
                    {src.name}{c.sources.length > 1 ? ` (${i + 1})` : ''}
                  </a>
                </span>
              ))}
              . {c.reviewed ? 'Checked by a clinician.' : 'Written for CareVault from this source, not yet checked by a clinician.'} General information, not medical advice.
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

// Each checked value with its date and where it came from. A value with no report says so; values
// not checked yet are only counted in the text above, never listed.
function LabValues({ values }: { values: NonNullable<AskAnswer['labs']> }) {
  if (values.results.length === 0) return null;
  return (
    <ul aria-label={`${values.analyte} results`} className="mt-2 flex flex-col gap-2">
      {values.results.map((r) => {
        const body = (
          <span className="flex min-w-0 items-start gap-3">
            <FlaskConical aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
            <span className="min-w-0">
              <span className="block font-semibold text-ink">{values.analyte} {labResultText(r)}</span>
              <span className="block text-secondary text-ink-2">{r.takenOn ? formatDate(r.takenOn) : 'Date not known'}</span>
              <span className="block text-secondary text-ink-3">{r.documentId ? `From ${r.documentTitle ?? 'the report'}` : 'Typed in, no report attached'}</span>
            </span>
          </span>
        );
        return (
          <li key={r.id}>
            {r.documentId ? (
              <Link to={`/records/${r.documentId}`} className={resultLink}>
                {body}
                <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
              </Link>
            ) : (
              <div className="rounded-panel border border-line bg-surface px-4 py-3">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function AssistantReply({ answer: a, medicines }: { answer: AssistantAnswer; medicines: RoutineMedicine[] }) {
  return (
    <div className="mt-2 flex flex-col gap-4">
      {a.withheld ? (
        <p className="text-ink-2">The model&rsquo;s words read like advice, so they are not shown. Here is what the records say.</p>
      ) : a.text ? (
        <p className="whitespace-pre-line text-[length:calc(18px*var(--text-scale))] leading-relaxed text-ink">{a.text}</p>
      ) : null}

      {a.quotes.length > 0 && (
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

      {a.documents.length > 0 && (
        <ul aria-label="Records used" className="flex flex-col gap-2">
          {a.documents.map((d) => (
            <li key={d.documentId}>
              <Link to={`/records/${d.documentId}`} className={resultLink}>
                <span className="flex min-w-0 items-start gap-3">
                  <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">{d.title}</span>
                    <span className="block text-secondary text-ink-2">{d.clinicalDate ? formatDate(d.clinicalDate) : 'Date not known'}</span>
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="font-semibold text-ink">{a.closing}</p>
    </div>
  );
}

function QuestionForm({ inputRef, text, onEdit, another, onAsk }: {
  inputRef: RefObject<HTMLInputElement | null>;
  text: string;
  onEdit: (text: string) => void;
  another: boolean;
  onAsk: (text: string) => void;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onAsk(text);
  };
  return (
    <form role="search" aria-label="Ask a question" onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <label className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="font-semibold text-ink">{another ? 'Ask another question' : 'Your question'}</span>
        <span className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
          <input
            ref={inputRef}
            type="search"
            value={text}
            onChange={(e) => onEdit(e.target.value)}
            placeholder="Type your question here"
            maxLength={500}
            autoComplete="off"
            className="min-h-12 w-full rounded-button border border-line-strong bg-surface pl-11 pr-2 text-body-sm sm:pr-4 text-ink placeholder:text-ink-3 focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30"
          />
        </span>
      </label>
      <Button type="submit" disabled={!text.trim()} icon={<ArrowRight aria-hidden className="size-5" />}>Ask</Button>
    </form>
  );
}

function Chips({ chips, onAsk, className }: { chips: string[]; onAsk: (text: string) => void; className?: string }) {
  return (
    <ul className={`flex flex-col gap-2 sm:flex-row sm:flex-wrap ${className ?? ''}`}>
      {chips.map((c) => (
        <li key={c}>
          <button
            type="button"
            onClick={() => onAsk(c)}
            className="flex min-h-11 w-full items-center justify-between gap-3 rounded-button border border-line bg-surface-muted px-3 py-2 text-left font-medium text-teal-ink transition-colors hover:border-teal hover:bg-teal-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
          >
            {c}
            <ArrowUpRight aria-hidden className="size-4 shrink-0" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The question asked back, with each choice as the whole question again. */
function Clarify({ answer: a, onAsk }: { answer: AskAnswer; onAsk: (text: string) => void }) {
  const choices = a.choices ?? [];
  return (
    <div className="flex flex-col gap-3 rounded-panel bg-blue-tint p-4">
      <p className="flex items-start gap-2 text-[length:calc(18px*var(--text-scale))] text-ink">
        <MessageCircleQuestion aria-hidden className="mt-1 size-5 shrink-0 text-blue-ink" />
        <span>{a.text}</span>
      </p>
      {choices.length > 0 && (
        <ul aria-label="Choices" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {choices.map((c) => (
            <li key={c.question}>
              <Button variant="secondary" onClick={() => onAsk(c.question)}>{c.label}</Button>
            </li>
          ))}
        </ul>
      )}
      {a.otherProfile && (
        <Link to="/profiles" className="self-start font-semibold text-teal-ink underline underline-offset-4">Choose a profile</Link>
      )}
      <p className="text-secondary text-ink-2">{choices.length > 0 ? 'None of these? Change the question above.' : 'You can change the question above.'}</p>
    </div>
  );
}

const resultLink = 'flex min-h-11 items-center justify-between gap-3 rounded-panel border border-line bg-surface px-4 py-3 transition-colors hover:border-teal hover:bg-teal-tint/40';

function Answer({ answer: a, prescribers, chips, onAsk }: { answer: AskAnswer; prescribers: Prescriber[]; chips: string[]; onAsk: (text: string) => void }) {
  if (a.kind === 'clarify') return <Clarify answer={a} onAsk={onAsk} />;
  if (!a.understood) {
    return (
      <div className="rounded-panel bg-grey-tint p-4">
        <p className="flex items-start gap-2 text-ink">
          <MessageCircleQuestion aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
          <span>
            {NOT_UNDERSTOOD}{' '}
            {/* Two of the examples, inline: the full set is below. */}
            {chips.slice(0, 2).map((c, i) => (
              <span key={c}>
                {i > 0 && ' or '}
                <button type="button" onClick={() => onAsk(c)} className="font-semibold text-teal-ink underline underline-offset-2 hover:text-teal">
                  {c.toLowerCase()}
                </button>
              </span>
            ))}
            .
          </span>
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-secondary font-semibold text-ink-3">{lookingFor(a.interpretedAs)}</p>
        <p className="mt-1 whitespace-pre-line text-[length:calc(18px*var(--text-scale))] leading-relaxed text-ink">{a.text}</p>
      </div>

      {a.labs && <LabValues values={a.labs} />}
      {a.library && a.library.cards.length > 0 && <LibraryCards cards={a.library.cards} separate={a.kind !== 'library'} />}

      {a.kind === 'documents' && a.documents.length > 0 && (
        <ul aria-label="Records found" className="flex flex-col gap-2">
          {a.documents.map(({ document: d, matchedOn }) => (
            <li key={d.id}>
              <Link to={`/records/${d.id}`} className={resultLink}>
                <span className="flex min-w-0 items-start gap-3">
                  <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{d.title}</span>
                      <Pill tone="grey">{kindLabel(d)}</Pill>
                    </span>
                    <span className="block text-secondary text-ink-2">{resultMeta(d, prescribers)}</span>
                    {matchedOn.length > 0 && <span className="block text-secondary text-ink-3">Matched: {matchedOn.join(', ')}</span>}
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {a.kind === 'questions' && (
        <>
          {a.questions.length > 0 && (
            <ol className="list-decimal rounded-panel bg-surface px-4 py-3 pl-9 text-ink">
              {a.questions.map((q) => <li key={q.id} className="py-0.5">{q.text}</li>)}
            </ol>
          )}
          <Link to="/passport#questions" className={resultLink}>
            <span className="font-semibold text-teal-ink">Open the questions in the passport</span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
          </Link>
        </>
      )}

      {a.kind === 'routine' && (
        <>
          {a.medicines.length > 0 && (
            <ul aria-label="Medicines taken" className="flex flex-col gap-2">
              {a.medicines.map((m) => (
                <li key={m.id}>
                  <Link to={`/passport/medicines/${m.id}`} className={resultLink}>
                    <span className="flex min-w-0 items-start gap-3">
                      <PillIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink">{m.productName}</span>
                        <span className="block text-secondary text-ink-2">{howTaken(m)}</span>
                      </span>
                    </span>
                    <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link to="/passport#medicines" className={resultLink}>
            <span className="font-semibold text-teal-ink">Open the current medicines in the passport</span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
          </Link>
        </>
      )}
    </div>
  );
}
