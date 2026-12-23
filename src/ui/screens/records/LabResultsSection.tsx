// The results on one lab report (record detail). Values are read from the report's text layer as
// "Read automatically" and reach the trends only after the user checks each one against the
// original: confirm, correct or remove, or confirm the whole report at once. Values can also be
// typed in, for a photo or anything the reader missed.
import { Check, FileSearch, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { parseLabValue } from '../../../contract/labs';
import type { DocumentRecord, LabDecision, LabQualifier, LabResult } from '../../../contract/types';
import { Button } from '../../components/Button';
import { Pill } from '../../components/Pill';
import { SectionHeader } from '../../components/SectionHeader';
import { SkeletonList } from '../../components/Skeleton';
import { ErrorPanel } from '../../components/ErrorPanel';
import { useServiceAction } from '../../hooks/useServiceAction';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { AddResultDialog } from '../results/AddResultDialog';
import { formatResult, rangeLabel } from '../results/resultsText';

const STATUS = {
  read: { tone: 'check', label: 'Check this value' },
  checked: { tone: 'teal', label: 'Checked' },
  corrected: { tone: 'teal', label: 'Corrected' },
} as const;

export function LabResultsSection({ doc, today }: { doc: DocumentRecord; today: string }) {
  const results = useServiceQuery((s) => s.labs.forDocument(doc.id), [doc.id]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const read = useServiceAction((s) => s.labs.read(doc.id), {
    success: (rows) => (rows.some((r) => r.status === 'read') ? 'Values read. Check each one against the original.' : 'No new values were found on this report.'),
    errorPrefix: 'The values could not be read',
  });
  const review = useServiceAction((s, decisions: LabDecision[]) => s.labs.review(decisions), { errorPrefix: 'The answer could not be saved' });
  const rows = results.data ?? [];
  const toCheck = rows.filter((r) => r.status === 'read');
  const isPdf = doc.mimeType === 'application/pdf';

  return (
    <section id="results" aria-labelledby="lab-results-title" className="scroll-mt-24">
      <SectionHeader id="lab-results-title" level={2} title="Results on this report" />
      {results.loading ? (
        <SkeletonList count={2} lines={1} label="Loading the results" />
      ) : results.error ? (
        <ErrorPanel title="The results could not be loaded" message={results.error.message} onRetry={results.reload} />
      ) : (
        <>
          {rows.length === 0 ? (
            <p className="text-ink-2">
              {isPdf ? 'No results are recorded for this report yet.' : 'No results are recorded. Values are read from PDF reports; for a photo, type them in.'}
            </p>
          ) : (
            <ul aria-label="Results on this report" className="flex flex-col gap-2">
              {rows.map((r) => (
                <li key={r.id} className="rounded-panel bg-surface-muted px-4 py-3">
                  {editing === r.id ? (
                    <CorrectForm result={r} onCancel={() => setEditing(null)} onSave={async (value, qualifier, unit) => {
                      if (await review.run([{ id: r.id, action: 'correct', value, qualifier, unit }])) setEditing(null);
                    }} pending={review.pending} />
                  ) : (
                    <ResultRow result={r} pending={review.pending}
                      onConfirm={() => void review.run([{ id: r.id, action: 'confirm' }])}
                      onCorrect={() => setEditing(r.id)}
                      onRemove={() => void review.run([{ id: r.id, action: 'remove' }])} />
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {toCheck.length > 1 && (
              <Button size="sm" icon={<Check aria-hidden className="size-4" />} loading={review.pending}
                onClick={() => void review.run(toCheck.map((r) => ({ id: r.id, action: 'confirm' as const })))}>
                {`These ${toCheck.length} match the report`}
              </Button>
            )}
            {isPdf && (
              <Button size="sm" variant="secondary" icon={<FileSearch aria-hidden className="size-4" />} loading={read.pending} onClick={() => void read.run()}>
                {rows.length ? 'Read the values again' : 'Read the values from the report'}
              </Button>
            )}
            <Button size="sm" variant="secondary" icon={<Plus aria-hidden className="size-4" />} onClick={() => setAdding(true)}>Add a result</Button>
          </div>
          {toCheck.length > 0 && <p className="mt-2 text-secondary text-ink-3">Values read automatically are not used in Test results until you check them.</p>}
        </>
      )}
      <AddResultDialog open={adding} onClose={() => setAdding(false)} profileId={doc.profileId} documentId={doc.id} today={today} />
    </section>
  );
}

function ResultRow({ result: r, pending, onConfirm, onCorrect, onRemove }: { result: LabResult; pending: boolean; onConfirm: () => void; onCorrect: () => void; onRemove: () => void }) {
  const range = rangeLabel({ value: r.value, qualifier: r.qualifier, low: r.referenceLow, high: r.referenceHigh });
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">{r.analyte}</span>
          <span className="text-ink">{formatResult(r)} {r.unit}</span>
          <Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill>
        </p>
        {r.referenceText && <p className="text-secondary text-ink-2">Printed range: {r.referenceText}{range ? ` · ${range}` : ''}</p>}
        {r.status === 'read' && r.raw && <p className="text-secondary text-ink-3">Read as: <code className="font-mono">{r.raw}</code></p>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {r.status === 'read' && (
          <Button size="sm" variant="secondary" icon={<Check aria-hidden className="size-4" />} aria-label={`${r.analyte}: it is right`} onClick={onConfirm} disabled={pending}>It is right</Button>
        )}
        <Button size="sm" variant="quiet" icon={<Pencil aria-hidden className="size-4" />} aria-label={`Correct ${r.analyte}`} onClick={onCorrect} disabled={pending}>Correct</Button>
        <Button size="sm" variant="quiet" icon={<Trash2 aria-hidden className="size-4" />} aria-label={`Remove ${r.analyte}`} onClick={onRemove} disabled={pending}>Remove</Button>
      </div>
    </div>
  );
}

function CorrectForm({ result, onSave, onCancel, pending }: { result: LabResult; onSave: (value: number, qualifier: LabQualifier | null, unit: string) => void; onCancel: () => void; pending: boolean }) {
  const [value, setValue] = useState(formatResult(result));
  const [unit, setUnit] = useState(result.unit);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = parseLabValue(value);
    if (!typed) {
      setError('Please enter the result as a number, with > or < before it if the report prints one.');
      return;
    }
    onSave(typed.value, typed.qualifier, unit);
  };
  const id = `correct-${result.id}`;
  return (
    <form noValidate onSubmit={submit} aria-label={`Correct ${result.analyte}`} className="flex flex-col gap-3">
      <p className="font-semibold text-ink">{result.analyte}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-value`} className="flex flex-col gap-1 text-secondary font-semibold text-ink-2">
            Correct result
            <input id={`${id}-value`} value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!error} aria-describedby={[`${id}-hint`, error ? `${id}-error` : null].filter(Boolean).join(' ')}
              className="min-h-12 rounded-button border border-line-strong bg-surface px-4 text-[length:calc(17px*var(--text-scale))] font-normal text-ink" />
          </label>
          <span id={`${id}-hint`} className="text-secondary text-ink-3">As printed, for example 7.1 or &gt;8</span>
        </div>
        <label htmlFor={`${id}-unit`} className="flex flex-col gap-1 text-secondary font-semibold text-ink-2">
          Unit
          <input id={`${id}-unit`} value={unit} onChange={(e) => setUnit(e.target.value)} className="min-h-12 rounded-button border border-line-strong bg-surface px-4 text-[length:calc(17px*var(--text-scale))] font-normal text-ink" />
        </label>
      </div>
      {error && <p id={`${id}-error`} role="alert" className="text-secondary font-medium text-red-ink">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" type="submit" loading={pending}>Save the correction</Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
