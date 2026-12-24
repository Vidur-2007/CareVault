// Which reports go into a visit share: a checklist of this profile's reports, newest first, with
// the reports chosen for the planned visit ticked to start with (no visit, or none chosen for
// it: the last twelve months). Under it, how many are chosen and how large the encrypted link will be against the
// server's limit; over the limit, the link cannot be made.
import type { DocumentRecord, ID, ShareSize } from '../../../contract/types';
import { sizeText } from '../../../contract/visitShare';
import { Checkbox } from '../../components/Checkbox';
import { formatDate } from '../../lib/format';
import { KIND_LABEL } from '../../lib/labels';
import { cx } from '../../lib/cx';

export interface ReportPickerProps {
  reports: DocumentRecord[];
  chosen: ID[];
  onChange: (ids: ID[]) => void;
  /** The measured size of the link with these reports; null while it is measured. */
  size: ShareSize | null;
  /** The planned visit when its chosen reports are ticked to start with; null when the last 12 months are. */
  visitAt: string | null;
}

export function ReportPicker({ reports, chosen, onChange, size, visitAt }: ReportPickerProps) {
  const set = new Set(chosen);
  const toggle = (id: ID, on: boolean) => onChange(reports.map((r) => r.id).filter((x) => (x === id ? on : set.has(x))));
  const over = size !== null && size.chars > size.limit;
  return (
    <section aria-labelledby="share-reports-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="share-reports-title" className="text-[length:calc(17px*var(--text-scale))]">Reports to include</h3>
        {reports.length > 0 && (
          <span className="flex gap-3 text-secondary">
            <button type="button" className="min-h-11 font-semibold text-ink underline underline-offset-4" onClick={() => onChange(reports.map((r) => r.id))}>All</button>
            <button type="button" className="min-h-11 font-semibold text-ink underline underline-offset-4" onClick={() => onChange([])}>None</button>
          </span>
        )}
      </div>
      <p className="text-secondary text-ink-3">
        {visitAt ? `The reports chosen for the visit on ${formatDate(visitAt)} are ticked.` : 'The last 12 months are ticked.'} Only the values read from them go in, not the photos or PDFs.
      </p>
      {reports.length === 0 ? (
        <p className="mt-2 text-ink-3">No reports yet. The link shows the passport and the visit brief.</p>
      ) : (
        <div className="mt-2 max-h-[min(16rem,45dvh)] overflow-y-auto rounded-panel border border-line px-3" tabIndex={0} role="group" aria-labelledby="share-reports-title">
          {reports.map((r) => (
            <Checkbox
              key={r.id}
              checked={set.has(r.id)}
              onChange={(e) => toggle(r.id, e.target.checked)}
              label={r.title}
              description={`${KIND_LABEL[r.kind]} · ${r.clinicalDate ? formatDate(r.clinicalDate) : 'date not known'}${r.facility ? ` · ${r.facility}` : ''}`}
              className="border-b border-line last:border-0"
            />
          ))}
        </div>
      )}
      <p role="status" aria-live="polite" className={cx('mt-2 text-secondary', over ? 'font-semibold text-red-ink' : 'text-ink-2')}>
        {`${chosen.length === 1 ? '1 report' : `${chosen.length} reports`} chosen · `}
        {size === null ? 'measuring the size…' : `${sizeText(size.chars, size.limit)}`}
        {over && '. Too large for one link: remove some reports.'}
      </p>
    </section>
  );
}
