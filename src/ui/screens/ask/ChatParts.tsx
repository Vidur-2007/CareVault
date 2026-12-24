// The pieces of Ask's chat layout: the assistant's avatar and bubbles, the family's bubbles, the
// greeting, and the earlier exchanges of the conversation. The earlier exchanges are plain text,
// as they were shown: nothing in them is sent again or searched again. Like the question itself,
// they live only in the Ask screen's memory in this tab (AskScreen.tsx).
import { Sparkles } from 'lucide-react';
import type { ReactNode, Ref } from 'react';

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

/** The opening message, with the examples to tap. */
export function Greeting({ firstName, examples }: { firstName: string; examples: ReactNode }) {
  return (
    <AssistantSays>
      <AssistantBubble>
        <p className="font-semibold">Hi, I’m CareVault’s assistant.</p>
        <p className="mt-1 leading-relaxed text-ink-2">
          Ask me anything about {firstName}’s records, medicines, doctors and dates, or a general health question.
          Just tell me what’s on your mind, for example: “This is my question. How do I approach this?”
        </p>
      </AssistantBubble>
      {examples}
    </AssistantSays>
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
