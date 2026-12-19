// A section collapsed under its heading: tap the heading to open it. A link to an id inside it
// (/passport#questions) opens it (see lib/fold.ts).
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '../lib/cx';

export interface FoldProps {
  id: string;
  title: string;
  icon?: ReactNode;
  /** Shown beside the title even when closed: '2', or a pill. */
  badge?: ReactNode;
  open?: boolean;
  children: ReactNode;
  className?: string;
}

export function Fold({ id, title, icon, badge, open, children, className }: FoldProps) {
  return (
    <details id={id} open={open} aria-labelledby={`${id}-title`} className={cx('group scroll-mt-24 border-b border-line last:border-b-0', className)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 py-4 hover:[&_h2]:text-teal [&::-webkit-details-marker]:hidden">
        {icon}
        <h2 id={`${id}-title`} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 font-sans text-card-sm font-semibold text-ink">
          {title}
          {badge}
        </h2>
        <ChevronDown aria-hidden className="size-5 shrink-0 text-ink-3 transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-6 pt-1">{children}</div>
    </details>
  );
}

/** "2" next to a fold's title. */
export const Count = ({ n, tone = 'plain' }: { n: number; tone?: 'plain' | 'alert' }) => (
  <span className={cx('rounded-full px-2.5 py-0.5 text-pill font-semibold', tone === 'alert' ? 'bg-red-tint text-red-ink' : 'bg-grey-tint text-grey-ink')}>{n}</span>
);
