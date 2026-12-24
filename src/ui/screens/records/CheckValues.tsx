// Check the values, UI spec 4.6: the original beside one card per medicine. A card shows what was
// read as a person would say it (name, what it contains, how it is taken) and is settled by one
// comparison, "This line matches the paper", which confirms exactly the values shown on it. A value
// that could not be read clearly asks for its own answer. All answers are sent at once with
// documents.reviewFields; leaving keeps the ones already given.
import { ArrowDown, Camera, Check, CircleCheck, CircleDashed, CircleQuestionMark, Eye } from 'lucide-react';
import { Fragment, useEffect, useId, useState } from 'react';
import type { FieldDecision, FieldEvidence } from '../../../contract/types';
import { HANDWRITING_REASONS, isOwnerQuestion, needsOwnAnswer } from '../../../contract/review';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ErrorPanel } from '../../components/ErrorPanel';
import { Field } from '../../components/Field';
import { Pill } from '../../components/Pill';
import { SkeletonList } from '../../components/Skeleton';
import { useProfile } from '../../hooks/useContexts';
import { useOriginal } from '../../hooks/useOriginal';
import { useServiceAction } from '../../hooks/useServiceAction';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { DocumentPreview } from './DocumentPreview';
import { RegionCrop } from './RegionCrop';
import {
  checkCounts, checkRows, DOSE_UNITS, editRow, FIELD_LABEL, groupFields, isWaiting, lineCheck, lineTitle, rowPrinted, rowText, UNKNOWN_TEXT,
  type CheckCount, type CheckRow, type Decision, type Decisions,
} from './checkText';

export interface CheckValuesProps {
  documentId: string;
  /** Called after the answers are saved, with the record's values as they are now. */
  onSaved: (fields: FieldEvidence[]) => void;
  /** Offered on photos. Answers already given are saved first, so the retake keeps them. */
  onRetake?: () => void;
  /** A way past this step, e.g. "Check later". Answers already given are saved first. */
  onSkip?: { label: string; run: () => void };
  saveLabel?: string;
}

const cardId = (lineIndex: number | null) => `check-line-${lineIndex ?? 'document'}`;

export function CheckValues({ documentId, onSaved, onRetake, onSkip, saveLabel = 'Save the checks' }: CheckValuesProps) {
  const doc = useServiceQuery((s) => s.documents.get(documentId), [documentId]);
  const fields = useServiceQuery((s) => s.documents.fields(documentId), [documentId]);
  const original = useOriginal(documentId, true);
  const [decisions, setDecisions] = useState<Decisions>({});
  const [jump, setJump] = useState<{ page: number } | null>(null);
  const save = useServiceAction((s, list: FieldDecision[]) => s.documents.reviewFields(documentId, list), {
    errorPrefix: 'The checks could not be saved',
  });

  if (doc.loading || fields.loading) return <SkeletonList count={2} label="Loading the values to check" />;
  if (doc.error || fields.error || !doc.data) {
    return <ErrorPanel title="The values could not be loaded" message={(doc.error ?? fields.error)?.message} onRetry={() => { doc.reload(); fields.reload(); }} />;
  }

  const record = doc.data;
  // Whose record it is, is its own question: "the name was read correctly" never answers it.
  const all = (fields.data ?? []).filter((e) => !(e.field === 'patient_name' && isOwnerQuestion(record.patientMatch)));
  const groups = groupFields(all);
  const medicines = groups.filter((g) => g.lineIndex !== null);
  const waitsFor = (list: FieldEvidence[]) => list.filter((e) => isWaiting(e) && !decisions[e.id]);
  const openGroups = groups.filter((g) => g.fields.some(isWaiting));
  const settled = groups.filter((g) => !g.fields.some(isWaiting));
  const waiting = openGroups.filter((g) => waitsFor(g.fields).length > 0);
  const given = Object.keys(decisions).length;
  const isPhoto = record.mimeType.startsWith('image/');

  const decide = (patch: Record<string, Decision | null>) =>
    setDecisions((old) => {
      const next = { ...old };
      for (const [id, d] of Object.entries(patch)) {
        if (d) next[id] = d;
        else delete next[id];
      }
      return next;
    });

  /** Saves the answers given so far. */
  const send = async (): Promise<FieldEvidence[] | undefined> => {
    const list = Object.entries(decisions).map(([evidenceId, d]): FieldDecision => ({ evidenceId, action: d.action, ...(d.value !== undefined ? { value: d.value } : {}) }));
    if (list.length === 0) return fields.data ?? [];
    const result = await save.run(list);
    if (result) setDecisions({});
    return result;
  };

  const showNext = () => {
    const el = document.getElementById(cardId(waiting[0]?.lineIndex ?? null));
    el?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  };

  const total = medicines.length;
  // Checked and kept as unknown are counted apart: an answered value that is not known is not checked.
  const states = medicines.map((g) => lineCheck(g.fields, decisions));
  const counts = checkCounts(states);
  const unknownLeft = states.some((c) => c.state === 'unknown');
  const left = waiting.length;

  const renderGroup = (group: (typeof groups)[number]) => (
    <LineCard
      key={String(group.lineIndex)}
      lineIndex={group.lineIndex}
      position={group.lineIndex === null || total < 2 ? null : `${medicines.indexOf(group) + 1} of ${total}`}
      fields={group.fields}
      decisions={decisions}
      onDecide={decide}
      onShow={(page) => setJump({ page })}
      photo={isPhoto ? original.blob : null}
    />
  );

  return (
    <div className="grid gap-6 wide:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] wide:gap-8">
      <div className="min-w-0 wide:sticky wide:top-28 wide:self-start">
        <DocumentPreview
          key={documentId}
          file={original.blob}
          title={record.title}
          jumpTo={jump}
          compact
          error={original.error ? `The file could not be opened. ${original.error.message}` : null}
        />
        {isPhoto && onRetake && (
          <Button
            size="sm"
            variant="quiet"
            className="mt-2"
            icon={<Camera aria-hidden className="size-4" />}
            onClick={async () => {
              if (await send()) onRetake();
            }}
          >
            Retake the photo
          </Button>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        {openGroups.length === 0 ? (
          <Card>
            <h2 className="font-sans text-card-sm font-semibold">Every value has an answer</h2>
            <p className="mt-2 text-ink-2">Nothing on this record waits for a check. You can still change an answer below.</p>
          </Card>
        ) : openGroups.map(renderGroup)}

        {settled.length > 0 && (
          <details className="rounded-panel border border-line bg-surface px-4 py-3" open={openGroups.length === 0}>
            <summary className="min-h-11 cursor-pointer py-2 font-semibold text-ink">Already answered ({settled.length})</summary>
            <div className="mt-3 flex flex-col gap-4">{settled.map(renderGroup)}</div>
          </details>
        )}

        {/* Sticky only where there is room: at high zoom it would cover the next medicine. */}
        <div className="z-10 flex flex-col gap-3 rounded-panel border border-line bg-surface p-4 shadow-card [@media(min-height:700px)]:md:sticky [@media(min-height:700px)]:md:bottom-4">
          <p aria-live="polite" className="text-secondary text-ink-2">
            {total > 1 && <CheckCounts counts={counts} className="mb-2" />}
            {left === 0 ? (given ? 'Every value has an answer. Save them to go on.' : 'Nothing waits for a check.')
              : 'You can save now and check the rest later: a medicine that is not checked is kept, but cannot be added to the list of medicines.'}
            {unknownLeft && ' A medicine with a value kept as unknown is not checked: it is kept, but stays off the medicine list and the calendar until someone reads it.'}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {left > 0 && given > 0 && (
              <Button variant="secondary" icon={<ArrowDown aria-hidden className="size-4" />} onClick={showNext}>Go to the next one to check</Button>
            )}
            <Button
              loading={save.pending}
              disabled={given === 0 && left > 0}
              onClick={async () => {
                const result = await send();
                if (result) onSaved(result);
              }}
            >
              {saveLabel}
            </Button>
            {onSkip && (
              <Button
                variant="secondary"
                disabled={save.pending}
                onClick={async () => {
                  if (await send()) onSkip.run();
                }}
              >
                {onSkip.label}
              </Button>
            )}
          </div>
          {onSkip && left > 0 && <p className="text-secondary text-ink-3">{onSkip.label} keeps the answers you have given{given > 0 ? ` (${given === 1 ? '1 value' : `${given} values`} so far)` : ''}.</p>}
        </div>
      </div>
    </div>
  );
}

interface LineCardProps {
  lineIndex: number | null;
  position: string | null;
  fields: FieldEvidence[];
  decisions: Decisions;
  onDecide: (patch: Record<string, Decision | null>) => void;
  onShow: (page: number) => void;
  photo: Blob | null;
}

function LineCard({ lineIndex, position, fields, decisions, onDecide, onShow, photo }: LineCardProps) {
  const id = cardId(lineIndex);
  const rows = checkRows(fields);
  const waiting = fields.filter((e) => isWaiting(e) && !decisions[e.id]);
  const together = waiting.filter((e) => !needsOwnAnswer(e));
  const own = waiting.length - together.length;
  const answered = fields.filter((e) => decisions[e.id]);
  const title = lineTitle(lineIndex, fields, decisions);
  const check = lineCheck(fields, decisions);
  const unknown = check.state === 'unknown';

  return (
    <article id={id} tabIndex={-1} aria-label={title} className={`scroll-mt-28 rounded-card-sm border bg-surface p-[18px] outline-none focus-visible:ring-[3px] focus-visible:ring-teal/40 md:p-6 ${own > 0 ? 'border-red-line' : 'border-line'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {position && <p className="text-secondary text-ink-3">Medicine {position}</p>}
          <h2 className="font-sans text-card-sm font-semibold [overflow-wrap:anywhere]">{title}</h2>
        </div>
        {own > 0 ? <Pill tone="check">{own === 1 ? '1 value not clear' : `${own} values not clear`}</Pill>
          : waiting.length > 0 ? <Pill tone="amber">Not checked yet</Pill>
            : unknown ? <Pill tone="grey">Kept as unknown</Pill>
              : <Pill tone="teal">Checked</Pill>}
      </div>

      {check.state === 'unknown' && lineIndex !== null && (
        <p className="mt-2 text-secondary text-amber-ink">
          {UNKNOWN_TEXT[check.what].pill}: this medicine is not checked. It stays on the passport as unclear, and off the medicine list and the calendar until someone reads it.
        </p>
      )}

      <dl className="mt-3 flex flex-col divide-y divide-line">
        {rows.map((row) => (
          <RowCheck key={row.key} row={row} decisions={decisions} onDecide={onDecide} photo={photo} />
        ))}
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {together.length > 0 && (
          <Button icon={<Check aria-hidden className="size-5" />} onClick={() => onDecide(Object.fromEntries(together.map((e) => [e.id, { action: 'confirm' as const }])))}>
            {own > 0 ? 'The rest matches the paper' : lineIndex === null ? 'These match the paper' : 'This line matches the paper'}
          </Button>
        )}
        {answered.length > 0 && (
          <Button size="sm" variant="secondary" onClick={() => onDecide(Object.fromEntries(answered.map((e) => [e.id, null])))}>Start this one again</Button>
        )}
        <Button size="sm" variant="quiet" icon={<Eye aria-hidden className="size-4" />} onClick={() => onShow(fields.find((e) => e.page)?.page ?? 1)}>
          Show the original (page {fields.find((e) => e.page)?.page ?? 1})
        </Button>
      </div>
    </article>
  );
}

function RowCheck({ row, decisions, onDecide, photo }: { row: CheckRow; decisions: Decisions; onDecide: LineCardProps['onDecide']; photo: Blob | null }) {
  const { today } = useProfile();
  const hintId = useId();
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const open = row.fields.filter((e) => isWaiting(e) && !decisions[e.id]);
  const own = open.filter(needsOwnAnswer);
  const unreadable = own.some((e) => e.value === null && !(e.field === 'frequency' && e.raw));
  const region = row.fields.find((e) => own.includes(e) && e.region)?.region ?? null;
  const printed = rowPrinted(row);
  // A handwritten value the reader could not read is shown as a blank, never guessed.
  const blank = (e: FieldEvidence) => e.value === null && e.reasons.includes(HANDWRITING_REASONS.couldNotRead);
  const blanks = own.filter(blank);
  const allBlank = blanks.length > 0 && row.fields.every((e) => blanks.includes(e) || e.value === null);
  const reasons = [...new Set(own.flatMap((e) => e.reasons))].filter((r) => r !== HANDWRITING_REASONS.couldNotRead);
  // Close matches from this device's medicine list: offered, never applied. Choosing one only
  // fills the box; the person still presses "Use this".
  const suggested = own.filter((e) => e.suggestions?.length);
  const name = row.label.toLowerCase();

  // The first box of the form takes the focus, so typing can start at once.
  const formId = `${hintId}-form`;
  const editing = draft !== null;
  useEffect(() => {
    if (editing) document.getElementById(formId)?.querySelector<HTMLElement>('input, select')?.focus();
  }, [editing, formId]);

  const base = () => Object.fromEntries(row.fields.map((e) => [e.id, (decisions[e.id]?.value ?? e.value) ?? (e.field === 'unit' ? 'mg' : '')]));
  const start = () => {
    setError(null);
    setDraft(base());
  };
  const fill = (id: string, value: string) => {
    setError(null);
    setDraft({ ...(draft ?? base()), [id]: value });
  };
  const matches = suggested.length > 0 && (
    <div className="mt-2">
      <p className="text-secondary font-semibold text-ink-2">Close matches in this device’s medicine list (not checked against the paper):</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {suggested.flatMap((e) => e.suggestions!.map((m) => (
          <Button key={`${e.id}-${m}`} size="sm" variant="secondary" aria-label={`Put ${m} in the box to check`} onClick={() => fill(e.id, m)}>{m}</Button>
        )))}
      </div>
    </div>
  );
  const use = () => {
    const result = editRow(row, draft!, today);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    onDecide(result.decisions);
    setDraft(null);
  };

  return (
    <div role="group" aria-label={row.label} className="py-3 first:pt-0">
      <dt className="text-secondary font-semibold text-ink-3">{row.label}</dt>
      <dd className="mt-0.5">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {allBlank ? <BlankValue /> : <span className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">{rowText(row, decisions)}</span>}
          {own.length === 0 && draft === null && (
            <button type="button" onClick={start} aria-label={`Edit: ${name}`} className="min-h-11 px-1 font-semibold text-teal underline underline-offset-4 hover:text-teal-ink">Edit</button>
          )}
        </span>
        {printed && (
          <span className="block text-secondary text-ink-2">
            Printed: <code className="font-mono text-[length:calc(15px*var(--text-scale))] text-ink [overflow-wrap:anywhere]">{printed}</code>
          </span>
        )}
        {own.length > 0 && (
          <>
            {!allBlank && blanks.map((e) => (
              <span key={e.id} className="mt-1 flex items-center gap-2 text-secondary text-ink-2">{FIELD_LABEL[e.field]}: <BlankValue /></span>
            ))}
            {photo && region && <RegionCrop file={photo} region={region} label={`The photo where the ${name} was read`} />}
            {reasons.length > 0 && <ul className="mt-1 text-secondary text-amber-ink">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
          </>
        )}
        {draft !== null ? (
          <div id={formId} className="mt-3 flex flex-col gap-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
              {row.fields.map((e) => (e.field === 'unit' ? (
                <Field key={e.id} as="select" label="Unit" value={draft[e.id]} onChange={(ev) => setDraft({ ...draft, [e.id]: ev.target.value })} options={DOSE_UNITS.map((u) => ({ value: u, label: u }))} className="sm:w-28" />
              ) : (
                <Field
                  key={e.id}
                  label={FIELD_LABEL[e.field]}
                  type={e.field === 'document_date' ? 'date' : 'text'}
                  inputMode={e.field === 'strength' || e.field === 'frequency' ? 'decimal' : undefined}
                  value={draft[e.id]}
                  onChange={(ev) => setDraft({ ...draft, [e.id]: ev.target.value })}
                  error={error?.id === e.id ? error.message : null}
                  autoComplete="off"
                  className="min-w-0 flex-1"
                />
              )))}
            </div>
            {matches}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={use}>Use this</Button>
              <Button size="sm" variant="secondary" onClick={() => { setDraft(null); setError(null); }}>Cancel</Button>
            </div>
          </div>
        ) : own.length > 0 && (
          <>
          {matches}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant={unreadable ? 'primary' : 'secondary'} onClick={start}>Edit the value</Button>
            {!unreadable && (
              <Button size="sm" variant="secondary" onClick={() => onDecide(Object.fromEntries(open.map((e) => [e.id, { action: 'confirm' as const }])))}>It is right</Button>
            )}
            <Button size="sm" variant="secondary" aria-describedby={hintId} onClick={() => onDecide(Object.fromEntries(own.map((e) => [e.id, { action: 'leave_unknown' as const }])))}>Keep as unknown</Button>
            <p id={hintId} className="w-full text-secondary text-ink-3">
              {row.kind === 'ingredient' ? 'Kept as unknown, the medicine keeps its printed name and overlap cannot be checked.' : 'Kept as unknown, this medicine stays on the passport as unclear and cannot be added to the list until someone reads it.'}
            </p>
          </div>
          </>
        )}
      </dd>
    </div>
  );
}

/** An empty box: the reader could not read this, so there is nothing to compare yet. */
function BlankValue() {
  return (
    <span className="inline-flex min-h-9 min-w-36 items-center rounded-button border-[1.5px] border-dashed border-line-strong px-3 font-semibold text-ink-3">
      Could not read
    </span>
  );
}

const COUNT_ICON: Record<CheckCount['kind'], typeof CircleCheck> = { checked: CircleCheck, unknown: CircleQuestionMark, waiting: CircleDashed };
const COUNT_TONE = { checked: 'teal', unknown: 'amber', waiting: 'check' } as const;

/** "3 checked", "1 strength unknown": shown on Check the values and again when the prescription is saved. */
export function CheckCounts({ counts, className = '' }: { counts: CheckCount[]; className?: string }) {
  if (counts.length === 0) return null;
  return (
    <span className={`flex flex-wrap gap-2 ${className}`}>
      {counts.map((c, i) => {
        const Icon = COUNT_ICON[c.kind];
        // The pills sit apart on screen; a screen reader hears them as one sentence.
        return (
          <Fragment key={c.kind + c.label}>
            <Pill tone={COUNT_TONE[c.kind]} icon={<Icon aria-hidden className="size-4 shrink-0" />}>{c.label}</Pill>
            <span className="sr-only">{i < counts.length - 1 ? ', ' : '. '}</span>
          </Fragment>
        );
      })}
    </span>
  );
}
