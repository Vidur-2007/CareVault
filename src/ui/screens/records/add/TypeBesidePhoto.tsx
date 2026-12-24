// Typing the medicines beside the photo: when no reader could read the page (or the person chose to
// type), the original stays on screen and each medicine is entered with the same form as "Add a
// medicine". Typed lines are the person's own values, so nothing here is read or corrected.
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { DocumentRecord, ExtractedLine, RoutineMedicineInput } from '../../../../contract/types';
import { Button } from '../../../components/Button';
import { ErrorPanel } from '../../../components/ErrorPanel';
import { useServiceQuery } from '../../../hooks/useServiceQuery';
import { MedicineForm } from '../../passport/MedicineForm';
import { EMPTY_MEDICINE } from '../../passport/medicineValues';
import { DocumentPreview } from '../DocumentPreview';

const lineText = (l: ExtractedLine) =>
  [l.productName, l.ingredients.map((i) => `${i.strength} ${i.unit}`).join(' + '), l.instruction].filter(Boolean).join(' · ');

export interface TypeBesidePhotoProps {
  record: DocumentRecord;
  onDone: (lines: ExtractedLine[]) => void;
  onNone: () => void;
}

export function TypeBesidePhoto({ record, onDone, onNone }: TypeBesidePhotoProps) {
  const original = useServiceQuery((s) => s.documents.file(record.id), [record.id]);
  // Typed lines are numbered after any line a reader left on this record, so a value read earlier
  // can never be taken for one typed here.
  const fields = useServiceQuery((s) => s.documents.fields(record.id), [record.id]);
  const [lines, setLines] = useState<ExtractedLine[]>([]);
  const [adding, setAdding] = useState(true);
  const [formKey, setFormKey] = useState(0);

  if (fields.error) return <ErrorPanel title="Could not open this record" message={fields.error.message} onRetry={fields.reload} />;
  const first = Math.max(-1, ...(fields.data ?? []).map((e) => e.lineIndex ?? -1)) + 1;

  const add = (input: RoutineMedicineInput) => {
    setLines((all) => [...all, {
      lineIndex: first + all.length,
      productName: input.productName,
      ingredients: input.ingredients,
      form: input.form,
      dosesPerDay: input.dosesPerDay,
      instruction: input.instruction,
      schedule: input.schedule ?? null,
      warnings: [],
    }]);
    setAdding(false);
    setFormKey((k) => k + 1);
  };

  return (
    <div className="grid gap-6 wide:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] wide:gap-8">
      <div className="min-w-0 wide:sticky wide:top-28 wide:self-start">
        <DocumentPreview
          key={record.id}
          file={original.data?.blob ?? null}
          title={record.title}
          compact
          error={original.error ? `The file could not be opened. ${original.error.message}` : null}
        />
      </div>
      <section aria-labelledby="type-title" className="flex min-w-0 flex-col gap-4">
        <h2 id="type-title" className="font-sans text-card-sm font-semibold">Type each medicine as it is written</h2>
        <p className="text-ink-2">
          Copy what the paper says, one medicine at a time. If a word or number is hard to read, leave it out and ask the pharmacist or the prescriber.
        </p>
        {lines.length > 0 && (
          <ol aria-label="Medicines typed" className="flex flex-col gap-2">
            {lines.map((l, i) => (
              <li key={l.lineIndex} className="flex items-center justify-between gap-3 rounded-panel border border-line p-3">
                <span className="min-w-0 text-ink">{lineText(l)}</span>
                <Button size="sm" variant="quiet" icon={<Trash2 aria-hidden className="size-4" />} aria-label={`Remove ${l.productName}`}
                  onClick={() => setLines((all) => all.filter((_, j) => j !== i).map((x, j) => ({ ...x, lineIndex: first + j })))}>
                  Remove
                </Button>
              </li>
            ))}
          </ol>
        )}
        {adding ? (
          <MedicineForm
            key={formKey}
            initial={EMPTY_MEDICINE}
            submitLabel="Add this medicine"
            pending={false}
            withReason={false}
            onSubmit={add}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <Button variant="secondary" className="self-start" icon={<Plus aria-hidden className="size-4" />} onClick={() => setAdding(true)}>
            Add a medicine
          </Button>
        )}
        <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:flex-wrap">
          <Button disabled={lines.length === 0} onClick={() => onDone(lines)}>
            {lines.length === 1 ? 'Continue with 1 medicine' : `Continue with ${lines.length} medicines`}
          </Button>
          <Button variant="secondary" onClick={onNone}>Save it without medicines</Button>
        </div>
      </section>
    </div>
  );
}
