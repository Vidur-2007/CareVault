// The serious interactions a medicine would make with the list, shown before it is saved. From the
// fixed pairs in contract/medicineSafety.ts, each with its published source; never from a model.
import type { AttentionItem } from '../../contract/types';
import { INTERACTIONS_NOT_CHECKED } from '../../contract/medicineSafety';

export function InteractionWarnings({ items, className }: { items: readonly AttentionItem[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <div className={className}>
      <ul aria-label="Serious interactions" className="flex flex-col gap-3">
        {items.map((i) => (
          <li key={i.id}>
            <p className="font-semibold text-ink">{i.title}</p>
            <p className="mt-0.5 text-ink-2">{i.body}</p>
            {i.source && (
              <p className="mt-0.5 text-secondary text-ink-3">
                Source:{' '}
                <a href={i.source.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-teal underline-offset-2 hover:underline">{i.source.name}</a>
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-secondary text-ink-3">{INTERACTIONS_NOT_CHECKED}</p>
    </div>
  );
}
