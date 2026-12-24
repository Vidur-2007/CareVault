// The fields of a routine entry typed by the user: "Add a medicine he takes" and Edit (UI spec 4.8, 4.9).
import { ChevronDown, Package, Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { DoseUnit, MedicineForm as Form, RoutineMedicineInput } from '../../../contract/types';
import { EMPTY_MEDICINE, FORMS, UNITS, validateMedicine } from './medicineValues';
import type { IngredientRow, MedicineErrors, MedicineValues } from './medicineValues';
import { MedicineNameField } from './MedicineNameField';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { ScheduleEditor } from '../../components/ScheduleEditor';

export interface MedicineFormProps {
  initial: MedicineValues;
  submitLabel: string;
  pending: boolean;
  onSubmit: (input: RoutineMedicineInput) => void;
  onCancel: () => void;
  /** Without "Why it was prescribed": typing a prescription's lines, which keep no reason. */
  withReason?: boolean;
}

export function MedicineForm({ initial, submitLabel, pending, onSubmit, onCancel, withReason = true }: MedicineFormProps) {
  const [v, setV] = useState<MedicineValues>(initial);
  const [errors, setErrors] = useState<MedicineErrors>({});
  const details = useRef<HTMLDetailsElement>(null);
  const [fromPack, setFromPack] = useState(false);
  const packText = v.ingredients.filter((i) => i.name.trim()).map((i) =>
    [i.name, i.strength && `${i.strength} ${i.unit}`].filter(Boolean).join(' ')).join(' + ');
  const formLabel = FORMS.find((f) => f.value === v.form)?.label;
  const setRow = (i: number, patch: Partial<IngredientRow>) =>
    setV((x) => ({ ...x, ingredients: x.ingredients.map((r, n) => (n === i ? { ...r, ...patch } : r)) }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const result = validateMedicine(v);
    setErrors(result.errors);
    if (!result.input) {
      if (result.errors.ingredients && details.current) details.current.open = true;
      const first = result.errors.productName ? 'med-name'
        : result.errors.ingredients ? `med-ingredient-${Object.keys(result.errors.ingredients)[0]}-${result.errors.ingredients[Number(Object.keys(result.errors.ingredients)[0])].name ? 'name' : 'strength'}`
          : result.errors.dosesPerDay ? 'med-doses' : result.errors.instruction ? 'med-instruction' : result.errors.reason ? 'med-reason' : 'med-schedule';
      document.getElementById(first)?.focus();
      return;
    }
    onSubmit(result.input);
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <MedicineNameField
        value={v.productName}
        error={errors.productName}
        canScan={!initial.productName && !v.instruction && !v.dosesPerDay && !v.reason && v.schedule.mode === 'unknown' && !packText}
        onChange={(productName) => {
          // Changing the name invalidates details copied from the previous pack.
          const reset = fromPack ? { form: EMPTY_MEDICINE.form, ingredients: EMPTY_MEDICINE.ingredients } : {};
          setV({ ...v, ...reset, productName });
          setFromPack(false);
          setErrors({ ...errors, productName: undefined });
        }}
        onPick={(pack) => {
          setV({
            ...v,
            productName: pack.productName,
            form: pack.form,
            ingredients: pack.ingredients.map((i) => ({ ...i, strength: String(i.strength) })),
          });
          setFromPack(true);
          setErrors({ ...errors, productName: undefined, ingredients: undefined });
          if (details.current) details.current.open = false;
        }}
      />
      <details ref={details} className="group rounded-panel border border-line bg-surface-muted">
        <summary className="flex min-h-14 list-none items-center gap-3 px-4 py-3 hover:text-teal [&::-webkit-details-marker]:hidden">
          <Package aria-hidden className="size-5 shrink-0 text-teal" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-semibold text-ink">Pack details <span className="text-secondary font-normal text-ink-3">(optional)</span></span>
            <span aria-live="polite" className="text-secondary text-ink-2 [overflow-wrap:anywhere]">
              {packText || v.form !== 'other' ? [formLabel, packText].filter(Boolean).join(' · ') : 'Form, ingredients and strength'}
            </span>
            {fromPack && <span className="text-min text-teal-ink">Check these details against the pack.</span>}
          </span>
          <ChevronDown aria-hidden className="size-5 shrink-0 text-ink-3 group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-4 rounded-b-panel border-t border-line bg-surface p-4">
          <Field as="select" label="Form" value={v.form} onChange={(e) => setV({ ...v, form: e.target.value as Form })} options={FORMS} />
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 font-semibold text-ink">Active ingredients</legend>
            <p className="text-secondary text-ink-3">Only enter what you can read on the pack. Without ingredients, duplicate checks are limited.</p>
            {v.ingredients.map((r, i) => (
              <div key={i} className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_6rem_auto] sm:items-start">
                <Field id={`med-ingredient-${i}-name`} className="col-span-2 sm:col-span-1" label={`Ingredient ${i + 1}`} value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} error={errors.ingredients?.[i]?.name} autoComplete="off" />
                <Field id={`med-ingredient-${i}-strength`} label="Strength" inputMode="decimal" value={r.strength} onChange={(e) => setRow(i, { strength: e.target.value })} error={errors.ingredients?.[i]?.strength} autoComplete="off" />
                <Field as="select" label="Unit" value={r.unit} onChange={(e) => setRow(i, { unit: e.target.value as DoseUnit })} options={UNITS.map((u) => ({ value: u, label: u }))} />
                {v.ingredients.length > 1 && (
                  <Button variant="quiet" size="sm" className="sm:mt-8" aria-label={`Remove ingredient ${i + 1}`} icon={<X aria-hidden className="size-4" />} onClick={() => setV({ ...v, ingredients: v.ingredients.filter((_, n) => n !== i) })}>
                    Remove
                  </Button>
                )}
              </div>
            ))}
            <Button variant="quiet" size="sm" className="-ml-1 self-start" icon={<Plus aria-hidden className="size-4" />} onClick={() => setV({ ...v, ingredients: [...v.ingredients, { name: '', strength: '', unit: 'mg' }] })}>
              Add another ingredient
            </Button>
          </fieldset>
        </div>
      </details>
      <div className="grid gap-4 sm:grid-cols-[2fr_3fr]">
        <Field id="med-doses" label="Doses a day (optional)" inputMode="decimal" value={v.dosesPerDay} onChange={(e) => setV({ ...v, dosesPerDay: e.target.value })} error={errors.dosesPerDay} autoComplete="off" />
        <Field id="med-instruction" label="How it is taken (optional)" placeholder="For example, 1 tablet daily" value={v.instruction} onChange={(e) => setV({ ...v, instruction: e.target.value })} error={errors.instruction} autoComplete="off" />
      </div>
      <div id="med-schedule" tabIndex={-1} className="outline-none">
        <ScheduleEditor value={v.schedule} onChange={(schedule) => setV({ ...v, schedule })} error={errors.schedule} />
      </div>
      {withReason && <Field id="med-reason" label="Why it was prescribed (optional)" placeholder="For example, blood pressure" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} error={errors.reason} autoComplete="off" />}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel} disabled={pending}>Cancel</Button>
        <Button type="submit" loading={pending}>{submitLabel}</Button>
      </div>
    </form>
  );
}
