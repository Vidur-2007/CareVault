// The earlier turns of the conversation in Ask, above the question on screen, and a way to start
// over. Shown only while follow-ups are on and there is something earlier. Names are shown as the
// family wrote them: this is the screen, not what is sent (the preview shows that, masked).
import { MessagesSquare } from 'lucide-react';
import type { ConversationTurn } from '../../../contract/askHistory';
import { Button } from '../../components/Button';

export function ConversationSoFar({ turns, onClear }: { turns: readonly ConversationTurn[]; onClear: () => void }) {
  if (turns.length === 0) return null;
  return (
    <section aria-labelledby="conversation-so-far" className="rounded-card border border-line bg-surface-muted px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="conversation-so-far" className="flex items-center gap-2 text-secondary font-semibold text-ink-2">
          <MessagesSquare aria-hidden className="size-4" />
          Earlier in this conversation ({turns.length})
        </h2>
        <Button size="sm" variant="secondary" onClick={onClear}>Start a new conversation</Button>
      </div>
      <details className="mt-1">
        <summary className="min-h-11 cursor-pointer py-2 text-secondary text-teal-ink">Show the earlier questions</summary>
        <ol aria-label="Earlier questions and answers" className="flex flex-col gap-3 pb-2">
          {turns.map((t, i) => (
            <li key={i} className="text-secondary [overflow-wrap:anywhere]">
              <p className="font-semibold text-ink">{t.question}</p>
              <p className="mt-0.5 whitespace-pre-line text-ink-2">{t.answer}</p>
            </li>
          ))}
        </ol>
      </details>
      <p className="text-secondary text-ink-3">A follow-up goes with these, masked. Kept only in this tab, and gone on reload, after a minute away, or when you change person.</p>
    </section>
  );
}
