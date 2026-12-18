// Ask, UI spec 4.12: one question box with example chips. Two answers can come back:
//  - records.ask reads the question with fixed rules and searches the records on this device;
//  - records.askAssistant, once the family agrees, sends the matching records of this profile to the
//    server's AI model. It quotes the prescriptions and links them; it never advises.
// One question at a time, kept in the address (?q=) so Back returns to it; there is no chat history.
import { AlertTriangle, ArrowRight, ArrowUpRight, ChevronRight, FileText, MessageCircleQuestion, Pill as PillIcon, Search, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { AskAnswer, AssistantAnswer, Prescriber, ServiceError } from '../../contract/types';
import { Button } from '../components/Button';
import { ErrorPanel } from '../components/ErrorPanel';
import { Pill } from '../components/Pill';
import { SkeletonList } from '../components/Skeleton';
import { toServiceError } from '../hooks/toServiceError';
import { useCloudNotice, useProfile, useServices } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { formatDate } from '../lib/format';
import { howTaken } from './passport/passportText';
import { ASK_FOOTER, ASSISTANT_SENDING, examples, kindLabel, lookingFor, NOT_UNDERSTOOD, resultMeta } from './ask/askText';

export function AskScreen() {
  useDocumentTitle('Ask');
  const { profile, prescribers } = useProfile();
  const pid = profile!.id;
  const [params, setParams] = useSearchParams();
  const question = (params.get('q') ?? '').trim();
  const answer = useServiceQuery((s) => s.records.ask(pid, question), [pid, question], { enabled: question !== '' });
  const settings = useServiceQuery((s) => s.settings.get(), []);
  const chips = examples(profile!);
  const ask = (text: string) => setParams(text.trim() ? { q: text.trim() } : {}, { replace: true });
  const assistantOn = settings.data?.assistantAllowed ?? false;

  return (
    <div className="page-gutter py-6 md:py-9">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <header>
          <h1 className="section-title">Ask</h1>
          <p className="mt-2 text-ink-2">About {profile!.name.split(' ')[0]}&rsquo;s records, medicines, doctors and dates.</p>
        </header>

        <div className="rounded-card border border-line bg-surface p-5 shadow-card md:p-7">
          <QuestionForm key={question} initial={question} onAsk={ask} />
          <section aria-labelledby="examples-title" className="mt-6">
            <h2 id="examples-title" className="font-sans text-secondary font-semibold text-ink-3">Examples</h2>
            <Chips chips={chips} onAsk={ask} className="mt-3" />
          </section>
        </div>

        {question !== '' && settings.data && (
          <AssistantPart key={`${pid}:${question}:${assistantOn}`} profileId={pid} question={question} allowed={assistantOn} />
        )}

        <section className="empty:hidden" aria-label={assistantOn ? 'Records found' : 'Answer'} aria-live="polite" aria-busy={answer.loading}>
          {question === '' ? null : answer.loading ? (
            <SkeletonList count={2} label="Looking through the records" />
          ) : answer.error ? (
            <ErrorPanel title="The question could not be answered" message={answer.error.message} onRetry={answer.reload} />
          ) : answer.data ? (
            <Answer answer={answer.data} prescribers={prescribers} chips={chips} onAsk={ask} />
          ) : null}
        </section>

        <footer className="text-center text-secondary text-ink-3">{ASK_FOOTER}</footer>
      </div>
    </div>
  );
}

// ---------- the assistant ----------

type AssistantState = { status: 'loading' } | { status: 'done'; answer: AssistantAnswer } | { status: 'error'; error: ServiceError };

/** One call per question: the answer is not refreshed when other data changes, so nothing is sent twice. */
function AssistantPart({ profileId, question, allowed }: { profileId: string; question: string; allowed: boolean }) {
  const services = useServices();
  // The records leave the device while the assistant answers: the banner says so (stable callback).
  const { run: whileSending } = useCloudNotice();
  const [state, setState] = useState<AssistantState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const allow = useServiceAction((s) => s.settings.setAssistantAllowed(true));

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    whileSending(ASSISTANT_SENDING, () => services.records.askAssistant(profileId, question)).then(
      (answer) => live && setState({ status: 'done', answer }),
      (err: unknown) => live && setState({ status: 'error', error: toServiceError(err) }),
    );
    return () => {
      live = false;
    };
  }, [services, whileSending, profileId, question, allowed, attempt]);

  if (!allowed) {
    return (
      <section aria-labelledby="assistant-offer" className="border-y border-line py-5">
        <h2 id="assistant-offer" className="flex items-center gap-2 font-sans text-[18px] font-semibold">
          <Sparkles aria-hidden className="size-5 text-ink-3" />
          Ask the AI assistant too?
        </h2>
        <p className="mt-1 text-ink-2">Sends the records that match to an AI model. It quotes them and never advises. Change this in Settings.</p>
        <Button className="mt-4" variant="secondary" loading={allow.pending} onClick={() => void allow.run()}>Allow and ask</Button>
      </section>
    );
  }

  return (
    <section aria-labelledby="assistant-title" aria-live="polite" aria-busy={state.status === 'loading'}>
      <h2 id="assistant-title" className="flex items-center gap-2 text-secondary font-semibold text-ink-3">
        <Sparkles aria-hidden className="size-4" />
        Assistant
      </h2>
      {state.status === 'loading' ? (
        <SkeletonList count={1} label="Asking the assistant" />
      ) : state.status === 'error' ? (
        state.error.code === 'not_configured' ? (
          <p className="mt-2 text-ink-2">The assistant is not available on this copy of CareVault. The records found are below.</p>
        ) : (
          <ErrorPanel className="mt-2" title="The assistant could not answer" message={state.error.message} onRetry={() => { setState({ status: 'loading' }); setAttempt((n) => n + 1); }} />
        )
      ) : (
        <AssistantReply answer={state.answer} />
      )}
    </section>
  );
}

export function AssistantReply({ answer: a }: { answer: AssistantAnswer }) {
  return (
    <div className="mt-2 flex flex-col gap-4">
      {a.withheld ? (
        <p className="text-ink-2">The model&rsquo;s words read like advice, so they are not shown. Here is what the records say.</p>
      ) : a.text ? (
        <p className="text-[18px] text-ink">{a.text}</p>
      ) : null}

      {a.quotes.length > 0 && (
        <ul aria-label="What the prescriptions say" className="flex flex-col divide-y divide-line border-y border-line">
          {a.quotes.map((q) => (
            <li key={`${q.medicineId ?? q.productName}:${q.documentId ?? ''}`} className="py-3">
              <p className="font-semibold text-ink">
                {q.medicineId ? <Link to={`/passport/medicines/${q.medicineId}`} className="underline-offset-4 hover:underline">{q.productName}</Link> : q.productName}
              </p>
              <p className="text-ink">&ldquo;{q.instruction}&rdquo;</p>
              <p className="text-secondary text-ink-3">
                {q.documentId ? (
                  <Link to={`/records/${q.documentId}`} className="font-semibold text-teal underline underline-offset-4 hover:text-teal-ink">
                    {[q.prescriberName, q.documentDate ? formatDate(q.documentDate) : null].filter(Boolean).join(' · ') || q.documentTitle || 'The prescription'}
                  </Link>
                ) : 'As reported, no prescription added'}
              </p>
            </li>
          ))}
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

function QuestionForm({ initial, onAsk }: { initial: string; onAsk: (text: string) => void }) {
  const [text, setText] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onAsk(text);
  };
  return (
    <form role="search" aria-label="Ask a question" onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <label className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="font-semibold text-ink">Your question</span>
        <span className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Latest lipid profile"
            autoComplete="off"
            className="min-h-12 w-full rounded-button border border-line-strong bg-surface pl-11 pr-2 text-body-sm sm:pr-4 text-ink placeholder:text-ink-3 focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30"
          />
        </span>
      </label>
      <Button type="submit" icon={<ArrowRight aria-hidden className="size-5" />}>Ask</Button>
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
            className="flex min-h-11 w-full items-center justify-between gap-3 rounded-button border border-line bg-surface-muted px-3 py-2 text-left text-secondary font-medium text-teal-ink transition-colors hover:border-teal hover:bg-teal-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
          >
            {c}
            <ArrowUpRight aria-hidden className="size-4 shrink-0" />
          </button>
        </li>
      ))}
    </ul>
  );
}

const resultLink = 'flex min-h-11 items-center justify-between gap-3 rounded-panel border border-line bg-surface px-4 py-3 transition-colors hover:border-teal hover:bg-teal-tint/40';

function Answer({ answer: a, prescribers, chips, onAsk }: { answer: AskAnswer; prescribers: Prescriber[]; chips: string[]; onAsk: (text: string) => void }) {
  if (!a.understood) {
    return (
      <div className="rounded-panel bg-grey-tint p-4">
        <p className="flex items-start gap-2 text-ink">
          <MessageCircleQuestion aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
          <span>
            {NOT_UNDERSTOOD}{' '}
            {/* Two of the examples, inline: the full set is just above. */}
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
        <p className="mt-1 text-[18px] text-ink">{a.text}</p>
      </div>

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
