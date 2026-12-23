// The form for one home reading: blood pressure, sugar, weight and temperature, any of them, dated
// now unless changed. The numbers are checked against what a home machine can show, with a plain
// message; they are never called high or low.
import { Save } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { SegmentedControl } from '../../components/SegmentedControl';
import type { DraftErrors, DraftField, Reading, ReadingDraft, SugarContext, TempUnit } from './readings';
import { checkDraft, newId, NOTE_MAX, SUGAR_CONTEXTS } from './readings';

const ORDER: DraftField[] = ['when', 'systolic', 'diastolic', 'pulse', 'sugar', 'sugarContext', 'weight', 'temperature', 'note'];

export function ReadingForm({ initial, editingId, onSave, onCancel }: {
  initial: ReadingDraft;
  /** The reading being changed, or null for a new one. */
  editingId: string | null;
  onSave: (reading: Reading) => void;
  onCancel?: () => void;
}) {
  const [d, setD] = useState<ReadingDraft>(initial);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [more, setMore] = useState(() => !!(initial.weight || initial.temperature));
  const set = <K extends keyof ReadingDraft>(key: K) => (value: ReadingDraft[K]) => setD((x) => ({ ...x, [key]: value }));
  const text = (key: keyof ReadingDraft) => (e: { currentTarget: { value: string } }) => set(key)(e.currentTarget.value as never);
  const fid = (f: DraftField) => `reading-${f}`;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const result = checkDraft(d, editingId ?? newId());
    if (result.errors) {
      setErrors(result.errors);
      if (result.errors.weight || result.errors.temperature) setMore(true);
      const first = ORDER.find((f) => result.errors[f]);
      // After the render that shows the messages, the first field to fix takes the focus.
      setTimeout(() => (first === 'sugarContext' ? document.querySelector<HTMLElement>(`#${fid(first)} [tabindex="0"]`) : document.getElementById(first ? fid(first) : 'reading-save'))?.focus(), 0);
      return;
    }
    setErrors({});
    onSave(result.reading);
  };

  const numeric = { type: 'text', autoComplete: 'off', inputMode: 'numeric' as const };
  const decimal = { ...numeric, inputMode: 'decimal' as const };
  const legend = 'font-sans text-[length:calc(17px*var(--text-scale))] font-semibold text-ink';

  return (
    <form noValidate onSubmit={submit} aria-label={editingId ? 'Change the reading' : 'Add a reading'} className="flex flex-col gap-6">
      <fieldset>
        <legend className={legend}>When it was taken</legend>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Field id={fid('when')} label="Date" type="date" value={d.date} onChange={text('date')} error={errors.when} />
          <Field label="Time" type="time" value={d.time} onChange={text('time')} />
        </div>
      </fieldset>

      <fieldset>
        <legend className={legend}>Blood pressure</legend>
        <p className="mt-1 text-secondary text-ink-3">The two numbers the machine shows, and the pulse if it shows one.</p>
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field id={fid('systolic')} label="Upper number" hint="Systolic, mmHg" {...numeric} value={d.systolic} onChange={text('systolic')} error={errors.systolic} />
          <Field id={fid('diastolic')} label="Lower number" hint="Diastolic, mmHg" {...numeric} value={d.diastolic} onChange={text('diastolic')} error={errors.diastolic} />
          <Field id={fid('pulse')} label="Pulse (optional)" hint="Beats a minute" {...numeric} value={d.pulse} onChange={text('pulse')} error={errors.pulse} />
        </div>
      </fieldset>

      <fieldset>
        <legend className={legend}>Blood sugar</legend>
        <div className="mt-2 grid gap-3">
          <Field id={fid('sugar')} label="Sugar" hint="mg/dL, as the meter shows it" {...numeric} value={d.sugar} onChange={text('sugar')} error={errors.sugar} className="max-w-xs" />
          <div className="flex flex-col gap-2">
            <span aria-hidden className="text-[length:calc(15px*var(--text-scale))] font-semibold text-ink">When the sugar was taken</span>
            <div id={fid('sugarContext')}>
              <SegmentedControl<SugarContext> label="When the sugar was taken" options={SUGAR_CONTEXTS.map((c) => ({ value: c.value, label: c.label }))} value={d.sugarContext} onChange={set('sugarContext')} />
            </div>
            {errors.sugarContext && <p className="text-secondary font-medium text-red-ink">{errors.sugarContext}</p>}
          </div>
        </div>
      </fieldset>

      <details open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-teal underline underline-offset-4">Weight and temperature (optional)</summary>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Field id={fid('weight')} label="Weight" hint="kg" {...decimal} value={d.weight} onChange={text('weight')} error={errors.weight} />
          <div className="flex flex-col gap-2">
            <Field id={fid('temperature')} label="Temperature" hint={`°${d.tempUnit}`} {...decimal} value={d.temperature} onChange={text('temperature')} error={errors.temperature} />
            <SegmentedControl<TempUnit> label="Temperature unit" options={[{ value: 'F', label: '°F' }, { value: 'C', label: '°C' }]} value={d.tempUnit} onChange={set('tempUnit')} />
          </div>
        </div>
      </details>

      <Field id={fid('note')} label="Note (optional)" value={d.note} onChange={text('note')} maxLength={NOTE_MAX} hint="A few words, for example: after a walk, felt dizzy, new machine." error={errors.note} autoComplete="off" />

      {errors.form && <p role="alert" className="rounded-panel bg-amber-tint px-4 py-3 font-medium text-ink">{errors.form}</p>}
      {Object.keys(errors).some((k) => k !== 'form') && <p role="alert" className="font-medium text-red-ink">Some numbers need a look. The messages are under them.</p>}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button id="reading-save" type="submit" icon={<Save aria-hidden className="size-5" />}>{editingId ? 'Save the change' : 'Save the reading'}</Button>
        {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
