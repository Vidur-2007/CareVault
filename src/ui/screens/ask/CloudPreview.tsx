// "What the cloud sees": exactly the masked text that goes to the server, before it goes. Shown
// open the first time in a visit to Ask; after that, one line with Send and Don't send, and the
// same text one tap away. "Don't show this again" sends straight away next time (previewPrefs.ts);
// what was sent stays one tap away in the answer's Details.
// Nothing is sent from here: the buttons only say what the family chose.
import { Eye, Send } from 'lucide-react';
import { useState } from 'react';
import type { CloudPreview as Preview } from '../../../contract/askCloud';
import { maskedText } from '../../../contract/askMask';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Payload({ preview }: { preview: Preview }) {
  const masked = maskedText(preview.masked);
  return (
    <div className="mt-2 flex flex-col gap-3">
      <p className="text-secondary text-ink-2">{masked ? `Masked on this device: ${masked}.` : 'Nothing in it needed masking.'}</p>
      {/* A follow-up (ask-followups): the earlier turns go too, masked, and are shown as they go. */}
      {preview.history && preview.history.length > 0 && (
        <div>
          <p className="text-secondary font-semibold text-ink-3">{plural(preview.history.length, 'earlier question')} and {preview.history.length === 1 ? 'its answer' : 'their answers'}</p>
          <ol aria-label="Earlier turns to send" className="mt-1 flex max-h-72 flex-col gap-2 overflow-y-auto rounded-panel bg-surface-muted px-3 py-2">
            {preview.history.map((t, i) => (
              <li key={i} className="font-mono text-secondary text-ink [overflow-wrap:anywhere]">
                <span className="block"><span className="text-ink-3">Q{i + 1}:</span> {t.question}</span>
                <span className="block"><span className="text-ink-3">A{i + 1}:</span> {t.answer}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div>
        <p className="text-secondary font-semibold text-ink-3">The question</p>
        <p className="mt-1 whitespace-pre-wrap rounded-panel bg-surface-muted px-3 py-2 font-mono text-secondary text-ink [overflow-wrap:anywhere]">{preview.question}</p>
      </div>
      {preview.to === 'records' ? (
        <div>
          <p className="text-secondary font-semibold text-ink-3">{plural(preview.records.length, 'record')}</p>
          <ol aria-label="Records to send" className="mt-1 flex max-h-72 flex-col gap-1 overflow-y-auto rounded-panel bg-surface-muted px-3 py-2">
            {preview.records.map((r) => (
              <li key={r.id} className="font-mono text-secondary text-ink [overflow-wrap:anywhere]">
                <span className="text-ink-3">[{r.id}]</span> {r.text}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="text-secondary text-ink-2">No records go with it.</p>
      )}
    </div>
  );
}

const summaryOf = (preview: Preview) => (preview.to === 'records' ? `The masked question and ${plural(preview.records.length, 'record')}` : 'The masked question')
  + (preview.history?.length ? `, with ${plural(preview.history.length, 'earlier turn')}` : '');

/** Before sending: the masked text, open (or one line, when it was seen in full already), with Send and Don't send. */
export function CloudPreview({ preview, destination, onSend, onCancel, compact = false }: {
  preview: Preview;
  /** "the private model on Modal", "Gemini". */
  destination: string;
  onSend: (dontShowAgain: boolean) => void;
  onCancel: () => void;
  /** Seen in full earlier in this visit: one line, with the same text one tap away. */
  compact?: boolean;
}) {
  const [dontShow, setDontShow] = useState(false);
  if (compact) {
    return (
      <section aria-labelledby="cloud-preview-title" className="mt-3 rounded-panel border border-teal/40 bg-teal-tint/40 px-4 py-3">
        <h3 id="cloud-preview-title" className="sr-only">What the cloud sees</h3>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-ink">
            <Eye aria-hidden className="size-5 shrink-0 text-teal-ink" />
            Send the masked question to {destination}?
          </p>
          <div className="flex gap-2">
            <Button size="sm" icon={<Send aria-hidden className="size-4" />} onClick={() => onSend(false)}>Send</Button>
            <Button size="sm" variant="secondary" onClick={onCancel}>Don’t send</Button>
          </div>
        </div>
        <details className="group mt-1">
          <summary className="min-h-11 cursor-pointer py-2 text-secondary font-semibold text-teal-ink">See exactly what is sent: {summaryOf(preview).toLowerCase()}</summary>
          <Payload preview={preview} />
        </details>
      </section>
    );
  }
  return (
    <section aria-labelledby="cloud-preview-title" className="mt-3 rounded-panel border border-teal/40 bg-teal-tint/40 p-4">
      <h3 id="cloud-preview-title" className="flex items-center gap-2 font-semibold text-teal-ink">
        <Eye aria-hidden className="size-5" />
        What the cloud sees
      </h3>
      <p className="mt-1 text-ink-2">Nothing has been sent yet. This is exactly what will go to {destination}, with names, places and numbers already masked.</p>
      <details open className="group mt-2">
        <summary className="min-h-11 cursor-pointer py-2 font-semibold text-teal-ink">{summaryOf(preview)}</summary>
        <Payload preview={preview} />
      </details>
      <Checkbox className="mt-2" label="Don’t show this again" description="Send straight away next time. What was sent stays one tap away under the answer." checked={dontShow} onChange={(e) => setDontShow(e.target.checked)} />
      <div className="mt-2 flex flex-col gap-3 sm:flex-row">
        <Button icon={<Send aria-hidden className="size-5" />} onClick={() => onSend(dontShow)}>Send</Button>
        <Button variant="secondary" onClick={onCancel}>Don’t send</Button>
      </div>
    </section>
  );
}

/** After sending: the same text, closed. */
export function CloudSent({ preview, destination }: { preview: Preview; destination: string }) {
  return (
    <details className="group mt-3 rounded-panel border border-line px-4 py-1">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-secondary font-semibold text-ink-2">
        <Eye aria-hidden className="size-4" />
        What the cloud saw ({destination})
      </summary>
      <div className="mb-3"><Payload preview={preview} /></div>
    </details>
  );
}
