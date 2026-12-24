// The pieces of Ask's chat layout: the assistant's avatar and bubbles, the family's bubbles, the
// greeting, and the earlier exchanges of the conversation. The earlier exchanges are plain text,
// as they were shown: nothing in them is sent again or searched again. Like the question itself,
// they live only in the Ask screen's memory in this tab (AskScreen.tsx).
import { BookOpen, ChevronRight, FilePlus2, FolderOpen, Lock, MessageCircleQuestion, ShieldCheck, Sparkles } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { Link } from 'react-router';

/** One earlier question and what the assistant said, as shown. */
export interface PastExchange {
  id: number;
  question: string;
  reply: string;
}

export function AssistantAvatar() {
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-teal text-white shadow-card">
      <Sparkles className="size-5" />
    </span>
  );
}

/** The assistant's turn, on the left with its avatar. Its content may be a card of its own. */
export function AssistantSays({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 pr-2 md:pr-10">
      <AssistantAvatar />
      <div className="flex min-w-0 flex-1 flex-col gap-3">{children}</div>
    </div>
  );
}

/** A short text from the assistant, in a bubble. */
export function AssistantBubble({ children }: { children: ReactNode }) {
  return (
    <div className="self-start rounded-card rounded-tl-sm border border-line bg-surface px-4 py-3 text-ink shadow-card [overflow-wrap:anywhere]">
      {children}
    </div>
  );
}

/** The family's question, on the right. */
export function UserBubble({ children, bubbleRef }: { children: ReactNode; bubbleRef?: Ref<HTMLParagraphElement> }) {
  return (
    <div className="flex justify-end pl-10">
      <p ref={bubbleRef} tabIndex={-1} className="max-w-[92%] scroll-mt-24 rounded-card rounded-br-sm bg-teal px-5 py-3 text-[length:calc(18px*var(--text-scale))] text-white outline-none [overflow-wrap:anywhere]">
        {children}
      </p>
    </div>
  );
}

/** The opening message, with the examples to tap. Gone once the conversation starts. */
export function Greeting({ firstName, examples, empty = false }: {
  firstName: string;
  examples: ReactNode;
  /** No records yet for this person: general examples, and the way to add the first record. */
  empty?: boolean;
}) {
  return (
    <AssistantSays>
      <div className="pt-1">
        <p className="font-sans text-[length:calc(19px*var(--text-scale))] font-semibold text-ink">How can I help?</p>
        <p className="mt-1 leading-relaxed text-ink-2">
          {empty
            ? 'You can ask what a test means, even before adding the first record.'
            : `Find something in ${firstName}’s records, ask what a health term means, or just tell me your question and I’ll help you approach it.`}
        </p>
      </div>
      {examples}
      {empty && (
        <Link to="/records/add" className="flex min-h-14 items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-card hover:border-teal">
          <span className="flex items-start gap-3">
            <FilePlus2 aria-hidden className="mt-0.5 size-5 shrink-0 text-teal" />
            <span>
              <span className="block font-semibold text-ink">Add the first record</span>
              <span className="block text-secondary text-ink-2">Reports and prescriptions can then be found here.</span>
            </span>
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
        </Link>
      )}
    </AssistantSays>
  );
}

/** What kind of answer this is, in one small label at the top of the answer. */
export type AnswerKind = 'records' | 'general' | 'doctor';

export function AnswerTag({ kind, firstName }: { kind: AnswerKind; firstName: string }) {
  const tag = {
    records: { icon: FolderOpen, text: `From ${firstName}’s records`, tone: 'bg-teal-tint text-teal-ink' },
    general: { icon: BookOpen, text: 'General information', tone: 'bg-blue-tint text-blue-ink' },
    doctor: { icon: MessageCircleQuestion, text: 'For the doctor', tone: 'bg-grey-tint text-ink-2' },
  }[kind];
  const Icon = tag.icon;
  return (
    <p className={`inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-secondary font-semibold ${tag.tone}`}>
      <Icon aria-hidden className="size-4" />
      {tag.text}
    </p>
  );
}

/** Where the answer was made, in a few words: on this device, or what went where, masked. */
export function PrivacyLine({ children, sent = false }: { children: ReactNode; sent?: boolean }) {
  const Icon = sent ? ShieldCheck : Lock;
  return (
    <p className="mt-4 flex items-center gap-1.5 border-t border-line pt-3 text-secondary font-semibold text-teal-ink">
      <Icon aria-hidden className="size-4 shrink-0" />
      {children}
    </p>
  );
}

/** The assistant is writing: three dots, and the words for a screen reader. */
export function Typing({ label }: { label: string }) {
  return (
    <p className="mt-2 flex items-center gap-2 text-ink-2">
      <span aria-hidden className="flex gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-2 rounded-full bg-teal/60 motion-safe:animate-bounce" style={{ animationDelay: `${i * 150}ms` }} />
        ))}
      </span>
      <span className="text-secondary">{label}</span>
    </p>
  );
}

/**
 * Everything behind the answer (what was sent, the steps that ran, what the search on this device
 * found, the prescription quotes), closed until asked for. Nothing in it is stored.
 */
export function AnswerDetails({ children }: { children: ReactNode }) {
  return (
    <details className="group mt-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-secondary font-semibold text-teal-ink">
        <ChevronRight aria-hidden className="size-4 group-open:rotate-90" />
        Details
      </summary>
      <div className="mt-2 flex flex-col gap-3">{children}</div>
    </details>
  );
}

/** An earlier exchange: the question and the assistant's words as they were shown. */
export function PastTurn({ turn }: { turn: PastExchange }) {
  return (
    <li className="flex flex-col gap-3">
      <UserBubble>{turn.question}</UserBubble>
      <AssistantSays>
        <AssistantBubble>
          <p className="whitespace-pre-line leading-relaxed">{turn.reply}</p>
        </AssistantBubble>
      </AssistantSays>
    </li>
  );
}
