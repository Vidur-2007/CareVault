// Ask, UI spec 4.12, laid out as a chat: the assistant's greeting with example chips, the questions
// on the right and the answers on the left, newest at the bottom, and the message box kept at the
// bottom of the screen. Earlier exchanges stay as plain text, never sent or searched again. Where a
// question is answered is decided on this device by the privacy router (contract/askRouter.ts), and said in plain words:
//  - about this person's records: the model on this device when it is on and ready (nothing is
//    sent); otherwise, once the family agrees, the matching records, masked, to the server's
//    private model (Modal); otherwise records.ask, the search on this device;
//  - a general health question: once the family agrees, only the masked question to Gemini;
//    otherwise the library bundled with the app, or a plain "not available here".
// Before anything leaves the device, the family sees exactly what goes and presses Send.
// The question and the chat are held only in this screen: never in the address, the browser's history or
// storage. It is gone when Ask is left, the profile changes, or the tab is away for over a minute,
// except that an answer still on its way keeps it: the minute starts when the answer arrives.
// Before any answer, two checks run on the device (contract/askSafety.ts): a possible emergency
// interrupts everything, and a request for the doctor's judgement becomes a question for the visit.
// Neither is ever sent to the AI. The question asked just before, within a minute and in this tab
// only, is read together with the new one for the emergency check; it is never stored.
import { ArrowUpRight, ChevronRight, FileText, MessageCircleQuestion, Pill as PillIcon, SendHorizontal, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, RefObject } from 'react';
import { Link, useSearchParams } from 'react-router';
import { askSteps, guardrailSteps, liveSteps } from '../../contract/agentTrace';
import { classifyQuestion, decideRoute, libraryAnswers, type QuestionKind } from '../../contract/askRouter';
import { isRecordLookup } from '../../contract/assistant';
import { needsDoctor, urgentTopic } from '../../contract/askSafety';
import type { AskAnswer, Prescriber } from '../../contract/types';
import { Button } from '../components/Button';
import { ErrorPanel } from '../components/ErrorPanel';
import { Field } from '../components/Field';
import { Pill } from '../components/Pill';
import { SkeletonList } from '../components/Skeleton';
import { useProfile, useServices } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { howTaken } from './passport/passportText';
import { LabValues, LibraryCards, resultLink } from './ask/AnswerParts';
import { DoctorHandoff, EmergencyPanel } from './ask/AskSafetyPanels';
import { HowFound } from './ask/HowFound';
import { GeneralAssistant, GeneralUnavailable, RecordsAssistant } from './ask/RoutedAnswer';
// ask-followups: the conversation, kept in this tab only (features/ask-followups/).
import { followUpNeedsDoctor, useConversation } from '../features/ask-followups';
import { AnswerTag, AssistantBubble, AssistantSays, Greeting, PastTurn, PrivacyLine, UserBubble, type PastExchange } from './ask/ChatParts';
import { examples, GENERAL_EXAMPLES, kindLabel, lookingFor, NOT_UNDERSTOOD, resultMeta } from './ask/askText';
import { useLocalModel } from './ask/useLocalModel';

/** How long the question asked before still counts for the emergency check. */
export const FOLLOW_UP_MS = 60_000;

/** How many earlier exchanges the chat shows. */
const MAX_PAST = 20;

/** The question on screen, and the one asked just before it when it was a follow-up. */
interface Asked {
  id: number;
  text: string;
  previous: string | null;
  /** How long the two safety checks took on this device, for the trace. */
  guardMs: number;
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
  // The chat: earlier questions and what was said, as plain text, in memory in this tab only. They
  // go with the conversation: a minute idle, the tab away, a new profile or leaving Ask.
  const [past, setPast] = useState<PastExchange[]>([]);
  // The model's words shown for the question on screen, for the chat once the next one is asked.
  const [shown, setShown] = useState<{ id: number; text: string } | null>(null);
  const question = asked?.text ?? '';
  // The search on this device, timed for the trace.
  const searched = useServiceQuery(async (s) => {
    const started = Date.now();
    const value = await s.records.ask(pid, question);
    return { value, ms: Date.now() - started };
  }, [pid, question], { enabled: question !== '' });
  const answer = { ...searched, data: searched.data?.value };
  const settings = useServiceQuery((s) => s.settings.get(), []);
  // The names on this person's medicine list: the doctor's-judgement check counts them as medicines.
  const routine = useServiceQuery((s) => s.routine.list(pid), [pid]);
  const medicines = useMemo(() => (routine.data ?? []).flatMap((m) => [m.productName, ...m.ingredients.map((i) => i.name)]), [routine.data]);
  // A person with no records yet gets examples the library can answer, until the first record.
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const noRecords = documents.data?.length === 0 && (routine.data?.length ?? 0) === 0;
  const chips = noRecords ? GENERAL_EXAMPLES : examples(profile!);
  // The full "what the cloud sees" is shown once in a visit to Ask, for each destination; after
  // that, one line with the same text a tap away. Kept in this screen only.
  const [previewSeen, setPreviewSeen] = useState({ records: false, general: false });
  const localModel = useLocalModel();
  // ask-followups: the last few questions and answers, in memory in this tab; off: one at a time.
  const conversation = useConversation();

  // The conversation lasts a minute from the last edit or question, or from the answer arriving
  // when one was on its way. Reading or scrolling does not extend it. While an answer is still on
  // its way (a model starting up can take minutes) it never ends: the question and the answer stay.
  // After that the next action starts afresh: only an unsent draft stays. Nothing here is stored,
  // put in the address or sent anywhere.
  const lastActive = useRef(0);
  const hiddenAt = useRef<number | null>(null);
  const waiting = useRef(false);
  const onBusy = useCallback((busy: boolean) => {
    if (waiting.current === busy) return;
    waiting.current = busy;
    lastActive.current = Date.now();
  }, []);
  // The text last sent. While it is still in the box under the AI's reply, the box shows empty.
  const [sent, setSent] = useState<string | null>(null);
  // The two checks (timed when the question was asked, for the trace).
  const checks = useMemo(() => ({
    topic: question ? urgentTopic(question, asked?.previous ?? null) : null,
    // ask-followups: a follow-up is also read with the question before it ("Can he double it?").
    doctor: question !== '' && (conversation.on ? followUpNeedsDoctor(question, asked?.previous ?? null, { medicines }) : needsDoctor(question, { medicines })),
    ms: asked?.guardMs ?? null,
  }), [question, asked?.previous, asked?.guardMs, medicines, conversation.on]);
  const topic = checks.topic;
  const [notNow, setNotNow] = useState<number | null>(null);
  const emergencyTopic = asked ? (topic !== null && notNow !== asked.id ? topic : null) : keptEmergency;
  const emergency = emergencyTopic !== null;

  /** Ends the conversation when it has been idle too long. True when it did. */
  const expireIfIdle = (now: number) => {
    if (!asked || waiting.current || now - lastActive.current <= FOLLOW_UP_MS) return false;
    end(false);
    return true;
  };
  const end = (dropDraft: boolean) => {
    setKeptEmergency(emergencyTopic);
    conversation.clear(); // ask-followups
    setPast([]);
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
  // What the chat keeps of the question on screen once the next one is asked: what was said.
  const saidNow = useRef('');
  const ask = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const now = Date.now();
    const expired = expireIfIdle(now);
    const previous = !expired && asked && asked.text !== text ? asked.text : null;
    lastActive.current = now;
    setKeptEmergency(null);
    // The question on screen joins the chat above, as it was answered.
    if (!expired && asked) {
      const said = { id: asked.id, question: asked.text, reply: saidNow.current };
      setPast((all) => [...all, said].slice(-MAX_PAST));
    }
    const started = performance.now();
    urgentTopic(text, previous);
    if (conversation.on) followUpNeedsDoctor(text, previous, { medicines });
    else needsDoctor(text, { medicines });
    setAsked({ id: (asked?.id ?? 0) + 1, text, previous, guardMs: performance.now() - started });
    setSent(text);
    setDraft(text);
  };
  // A tab left in the background for over a minute comes back empty, draft included, and a reply
  // that arrives late is dropped with the conversation it belonged to. Emergency help stays. An
  // answer still on its way keeps the conversation: the minute counts from when it arrived.
  const emergencyNow = useRef(emergencyTopic);
  const clearConversation = conversation.clear;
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
      if (away !== null && !waiting.current && Date.now() - Math.max(away, lastActive.current) > FOLLOW_UP_MS) {
        setKeptEmergency(emergencyNow.current);
        clearConversation(); // ask-followups
        setPast([]);
        setAsked(null);
        setNotNow(null);
        setDraft('');
        setSent(null);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [clearConversation]);

  // The server says whether it has a model to answer with; a hosted demo without one offers no AI.
  const assistantAvailable = settings.data?.assistantAvailable ?? false;
  const generalAvailable = settings.data?.generalAvailable ?? false;
  // A hosted demo may ask for its AI access code first; until then, the offer asks for it.
  const signInNeeded = settings.data?.aiSignInNeeded ?? false;
  const allowed = settings.data?.assistantAllowed ?? false;
  const assistantOn = (assistantAvailable || generalAvailable) && !signInNeeded && allowed;
  // With AI on, wake a model that scaled to zero while the question is still being typed.
  const services = useServices();
  useEffect(() => {
    if (assistantOn && assistantAvailable) void services.settings.warmAssistant();
  }, [assistantOn, assistantAvailable, services]);
  const turn = asked?.id ?? 0;
  const forDoctor = !emergency && checks.doctor;
  const said = emergency ? 'I showed the emergency numbers and what to do now.'
    : forDoctor ? 'This is one for the doctor, so I suggested asking it at the visit.'
      : shown?.id === turn ? shown.text
        : answer.data && (answer.data.understood || answer.data.kind === 'clarify') && answer.data.text ? answer.data.text
          : 'No answer was shown for this question.';
  useEffect(() => {
    saidNow.current = said;
  });
  // "Which one did you mean?" is answered on this device: a question asked back is never guessed
  // by the AI, so the AI waits for the search here to say whether it is one.
  const clarify = answer.data?.kind === 'clarify';
  const [deviceOnly, setDeviceOnly] = useState(false);

  // Where the question is answered, and why: only once the checks passed and the search here ran.
  const kind: QuestionKind = classifyQuestion(question, answer.data, { firstName: profile!.name.split(' ')[0] });
  const decision = decideRoute({
    kind,
    onDevice: { enabled: localModel.enabled, state: localModel.state, downloaded: localModel.downloaded },
    server: { records: assistantAvailable, general: generalAvailable, model: settings.data?.assistantModel ?? null, signInNeeded },
    allowed,
    deviceOnly,
    library: libraryAnswers(answer.data),
    savedQuestions: answer.data?.kind === 'questions' && answer.data.questions.length > 0,
  });
  const routable = !!question && !emergency && !forDoctor && !answer.loading && !answer.error && !clarify && !!settings.data;
  const viaModel = routable && (decision.route === 'device-model' || decision.route === 'server-records');
  const viaGemini = routable && decision.route === 'gemini';
  const showReply = viaModel || viaGemini;
  const offer = routable && !showReply ? decision.offer : null;
  const lookup = isRecordLookup(question) && answer.data?.kind === 'documents' ? answer.data : undefined;
  const resultStart = useRef<HTMLParagraphElement>(null);
  const offerRef = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // The newest exchange is at the bottom of the chat: bring the offer, or else the question just
    // asked, into view above the message box.
    const target = (showReply ? null : offerRef.current) ?? resultStart.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    if (target.getBoundingClientRect().top < 80 || target.getBoundingClientRect().bottom > window.innerHeight - 220) {
      target.scrollIntoView?.({ block: 'start' });
    }
  }, [turn, showReply, deviceOnly, settings.loading]);
  const disable = useServiceAction((s) => s.settings.setAssistantAllowed(false), { success: 'AI is off. Questions stay on this device.' });
  const unavailable = routable && decision.route === 'general-unavailable';
  // The trace for an answer from this device: the checks, where it was answered and why, the search.
  const deviceSteps = answer.data
    ? (forDoctor
      ? [...guardrailSteps(true), ...askSteps(answer.data)]
      : liveSteps({ decision, guardMs: checks.ms, search: { answer: answer.data, ms: searched.data?.ms ?? null } }))
    : [];
  const localResults = (
    <section className="empty:hidden" aria-label={showReply ? 'Records found' : 'Answer'} aria-live="polite" aria-busy={answer.loading}>
      {!question ? null : answer.loading ? (
        <SkeletonList count={2} label="Looking through the records" />
      ) : answer.error ? (
        <ErrorPanel title="The question could not be answered" message={answer.error.message} onRetry={answer.reload} />
      ) : answer.data ? (
        <div className="flex flex-col gap-4">
          {unavailable ? <GeneralUnavailable /> : <Answer answer={answer.data} prescribers={prescribers} chips={chips} onAsk={ask} />}
          {!showReply && <HowFound key={turn} steps={deviceSteps} />}
        </div>
      ) : null}
    </section>
  );
  const firstName = profile!.name.split(' ')[0];
  const suggestions = (
    <section aria-labelledby="examples-title">
      <h2 id="examples-title" className="text-secondary font-semibold text-ink-3">Examples</h2>
      <Chips chips={chips} onAsk={ask} className="mt-2" />
    </section>
  );
  // What the assistant is told for this question: the follow-ups' history, and where the answer
  // shown is reported (for the chat, and for the follow-ups when they are on).
  const forTurn = (kind: 'record' | 'general') => {
    const followUps = conversation.forQuestion(turn, kind, question); // ask-followups
    return {
      ...(followUps.history ? { history: followUps.history } : {}),
      onAnswered: (text: string) => {
        setShown({ id: turn, text });
        followUps.onAnswered?.(text);
      },
      previewSeen: kind === 'record' ? previewSeen.records : previewSeen.general,
      onPreviewSent: () => setPreviewSeen((seen) => ({ ...seen, [kind === 'record' ? 'records' : 'general']: true })),
    };
  };

  // A possible emergency takes the screen: the numbers to call first. The chat comes back when the
  // family says it is not happening now; the message box stays, below the help and not over it.
  if (emergency) {
    return (
      <div className="page-gutter pt-3 md:pt-9">
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          <h1 className="sr-only">Ask</h1>
          <EmergencyPanel topic={emergencyTopic} profile={profile!} onNotNow={() => {
            if (asked) setNotNow(asked.id);
            setKeptEmergency(null);
          }} />
          <div className="rounded-card border border-line bg-surface p-3 md:p-4">
            <QuestionForm inputRef={input} text={draft === sent ? '' : draft} onEdit={edit} another={false} onAsk={ask} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-gutter pt-6 md:pt-9">
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="section-title">Ask</h1>
            <p className="mt-1 text-secondary text-ink-2">About {firstName}&rsquo;s records, medicines, doctors and dates.</p>
          </div>
          {assistantOn && (
            <Button variant="secondary" size="sm" loading={disable.pending} onClick={() => {
              setDeviceOnly(true);
              void disable.run();
            }}>Turn off AI</Button>
          )}
        </header>

        <section aria-label="Conversation" className="flex flex-col gap-4">
          {/* The greeting steps aside once the conversation starts (it comes back with a new one). */}
          {!question && past.length === 0 && <Greeting firstName={firstName} examples={suggestions} empty={noRecords} />}
          {past.length > 0 && (
            <ol aria-label="Earlier in this chat" className="flex flex-col gap-4">
              {past.map((p) => <PastTurn key={p.id} turn={p} />)}
            </ol>
          )}
          {question && <UserBubble bubbleRef={resultStart}>{question}</UserBubble>}
          {(question || offer) && (
            <AssistantSays>
              {offer && settings.data && (
                deviceOnly ? (
                  <AssistantBubble>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-ink-2">Searching this device only</p>
                      <Button size="sm" variant="secondary" onClick={() => setDeviceOnly(false)}>Use AI</Button>
                    </div>
                  </AssistantBubble>
                ) : <AssistantOffer offerRef={offerRef} kind={offer} model={settings.data.assistantModel} signIn={signInNeeded} onDecline={() => setDeviceOnly(true)} />
              )}
              {forDoctor ? (
                <>
                  <DoctorHandoff key={turn} profileId={pid} question={question} prescribers={prescribers} />
                  {answer.data?.understood && localResults}
                </>
              ) : viaModel ? (
                <RecordsAssistant
                  key={turn}
                  profileId={pid}
                  question={question}
                  decision={decision}
                  serverModel={settings.data?.assistantModel ?? null}
                  localModel={localModel.model}
                  localProgress={localModel.progress}
                  guardMs={checks.ms}
                  lookup={lookup}
                  hasResults={!!answer.data?.understood}
                  onBusy={onBusy}
                  {...forTurn('record')}
                >
                  {localResults}
                </RecordsAssistant>
              ) : viaGemini ? (
                <GeneralAssistant
                  key={turn}
                  profileId={pid}
                  question={question}
                  decision={decision}
                  guardMs={checks.ms}
                  library={libraryAnswers(answer.data) ? answer.data! : null}
                  onBusy={onBusy}
                  {...forTurn('general')}
                  fallback={libraryAnswers(answer.data) ? <LibraryCards cards={answer.data!.library!.cards} separate={false} /> : <GeneralUnavailable />}
                />
              ) : question ? (
                <div className="rounded-card rounded-tl-sm border border-line bg-surface p-5 shadow-card md:p-6">
                  {answer.data && answer.data.kind !== 'clarify' && answer.data.understood && !unavailable && (
                    <div className="mb-3"><AnswerTag kind={answer.data.kind === 'library' ? 'general' : 'records'} firstName={firstName} /></div>
                  )}
                  {localResults}
                  {answer.data && !answer.loading && (
                    <PrivacyLine>{answer.data.kind === 'library' ? 'Answered on this device. No records used, nothing sent.' : 'Answered on this device. Nothing was sent.'}</PrivacyLine>
                  )}
                </div>
              ) : localResults}
            </AssistantSays>
          )}
          {!question && !offer && localResults}
        </section>

        {/* The message box stays at the bottom of the screen, above the menu on a phone. */}
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-1 mt-auto flex flex-col gap-2 rounded-card border border-line bg-surface p-2.5 shadow-card md:bottom-4 md:p-3">
          {legacy && !asked && draft === legacy && <p className="text-secondary text-ink-3">Press Ask to search for this question. Nothing was searched yet.</p>}
          {/* What was sent stays in the chat above; the box is ready for the next question. */}
          <QuestionForm inputRef={input} text={draft === sent ? '' : draft} onEdit={edit} another={showReply} onAsk={ask} />
        </div>
        <div aria-hidden className="h-4" />
      </div>
    </div>
  );
}

/** Where the question goes, in the words the offer uses. */
const MODEL_NAME = {
  qwen: 'CareVault’s own copy of the open model Qwen, run on Modal,',
  gemini: 'Google Gemini',
} as const;

function AssistantOffer({ offerRef, kind, model, signIn, onDecline }: {
  offerRef: RefObject<HTMLElement | null>;
  /** A record question (records go, masked) or a general one (only the masked question goes). */
  kind: QuestionKind;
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
    <section ref={offerRef} tabIndex={-1} aria-labelledby="assistant-offer" className="scroll-mt-24 rounded-card rounded-tl-sm border border-line bg-surface p-5 shadow-card outline-none md:p-6">
      <h2 id="assistant-offer" className="flex items-center gap-2 text-[length:calc(19px*var(--text-scale))] font-semibold">
        <Sparkles aria-hidden className="size-5 text-teal" />
        Get an answer with AI?
      </h2>
      <p className="mt-2 leading-relaxed text-ink-2">
        {kind === 'general'
          ? 'This is a general health question. Google Gemini will receive only the question, with names and numbers masked, and no records.'
          : `${MODEL_NAME[model ?? 'gemini']} will receive your question and only the records it needs from this profile (the medicines and allergies when it is about medicines), with names, doctors and numbers masked.`}
      </p>
      <p className="mt-2 text-ink-2">You will see exactly what is sent before it goes. Your choice applies to all profiles on this device. Turn off AI here anytime.</p>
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
    <form role="search" aria-label="Ask a question" onSubmit={submit} className="flex items-center gap-2">
      <label className="min-w-0 flex-1">
        <span className="sr-only">{another ? 'Ask another question' : 'Your question'}</span>
        <input
          ref={inputRef}
          type="search"
          value={text}
          onChange={(e) => onEdit(e.target.value)}
          placeholder={another ? 'Ask another question…' : 'Type your question…'}
          maxLength={500}
          autoComplete="off"
          className="min-h-12 w-full rounded-full border border-line-strong bg-surface-muted px-5 text-body-sm text-ink placeholder:text-ink-3 focus:border-teal focus:bg-surface focus:outline-none focus:ring-2 focus:ring-teal/30"
        />
      </label>
      <Button type="submit" aria-label="Ask" disabled={!text.trim()} className="shrink-0 px-4" icon={<SendHorizontal aria-hidden className="size-5" />}>
        <span className="sr-only sm:not-sr-only">Ask</span>
      </Button>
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
            className="flex min-h-11 w-full scroll-mb-48 items-center justify-between gap-3 rounded-button border border-line bg-surface px-3 py-2 text-left font-medium text-teal-ink transition-colors hover:border-teal hover:bg-teal-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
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
      <p className="text-secondary text-ink-2">{choices.length > 0 ? 'None of these? Type a different question below.' : 'You can type a different question below.'}</p>
    </div>
  );
}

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

      {a.kind === 'facts' && (
        <>
          {a.medicines.length > 0 && (
            <ul aria-label="Medicines stopped" className="flex flex-col gap-2">
              {a.medicines.map((m) => (
                <li key={m.id}>
                  <Link to={`/passport/medicines/${m.id}`} className={resultLink}>
                    <span className="flex min-w-0 items-start gap-3">
                      <PillIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
                      <span className="block min-w-0 font-semibold text-ink">{m.productName}</span>
                    </span>
                    <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link to="/passport" className={resultLink}>
            <span className="font-semibold text-teal-ink">Open the passport</span>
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
