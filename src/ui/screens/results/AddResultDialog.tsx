// "Add a result": a value typed in by the user, on a stored report (documentId) or from a paper
// report that is not stored (then its date is asked). Typed results count as checked.
import { useState } from 'react';
import type { FormEvent } from 'react';
import { parseLabValue } from '../../../contract/labs';
import type { ID, LabQualifier, LabResult } from '../../../contract/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Field } from '../../components/Field';
import { useServiceAction } from '../../hooks/useServiceAction';

const KNOWN = ['HbA1c', 'Total cholesterol', 'LDL cholesterol', 'HDL cholesterol', 'Triglycerides', 'Fasting glucose', 'Creatinine', 'Urea', 'eGFR', 'Haemoglobin', 'TSH', 'Free T4'];

interface Values { analyte: string; value: string; unit: string; referenceText: string; takenOn: string }
type Errors = Partial<Record<keyof Values, string>>;

export function AddResultDialog({ open, onClose, profileId, documentId, today, onAdded }: {
  open: boolean;
  onClose: () => void;
  profileId: ID;
  /** The stored report the result is on; null for a paper report that is not stored. */
  documentId: ID | null;
  today: string;
  onAdded?: (result: LabResult) => void;
}) {
  const [v, setV] = useState<Values>({ analyte: '', value: '', unit: '', referenceText: '', takenOn: '' });
  const [errors, setErrors] = useState<Errors>({});
  const add = useServiceAction(
    (s, typed: { value: number; qualifier: LabQualifier | null }) => s.labs.add(profileId, documentId, {
      analyte: v.analyte, value: typed.value, qualifier: typed.qualifier, unit: v.unit, referenceText: v.referenceText || null, takenOn: documentId ? null : v.takenOn,
    }),
    { success: (r) => `${r.analyte} added`, errorPrefix: 'The result could not be added' },
  );
  const set = (key: keyof Values) => (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: Errors = {};
    const typed = parseLabValue(v.value);
    if (!v.analyte.trim()) next.analyte = 'Please enter the name of the test.';
    if (!typed) next.value = 'Please enter the result as a number, for example 7.1, or >8 if the report prints a limit.';
    if (!v.unit.trim()) next.unit = 'Please enter the unit, as printed on the report.';
    if (!documentId && !/^\d{4}-\d{2}-\d{2}$/.test(v.takenOn)) next.takenOn = 'Please enter the date printed on the report.';
    else if (!documentId && v.takenOn > today) next.takenOn = 'The date cannot be in the future.';
    setErrors(next);
    const first = (['analyte', 'value', 'unit', 'takenOn'] as const).find((k) => next[k]);
    if (first) {
      document.getElementById(`result-${first}`)?.focus();
      return;
    }
    const added = await add.run(typed!);
    if (added) {
      onAdded?.(added);
      setV({ analyte: '', value: '', unit: '', referenceText: '', takenOn: '' });
      onClose();
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Add a result" description={documentId ? 'Type a value printed on this report.' : 'Type a value from a paper report, with the date printed on it.'} size="md">
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <Field id="result-analyte" label="Test" hint="As printed, for example HbA1c or LDL cholesterol." list="known-tests" value={v.analyte} onChange={set('analyte')} error={errors.analyte} autoComplete="off" />
        <datalist id="known-tests">{KNOWN.map((k) => <option key={k} value={k} />)}</datalist>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="result-value" label="Result" hint="As printed, for example 7.1 or >8." value={v.value} onChange={set('value')} error={errors.value} autoComplete="off" />
          <Field id="result-unit" label="Unit" hint="For example mg/dL or %." value={v.unit} onChange={set('unit')} error={errors.unit} autoComplete="off" />
        </div>
        <Field id="result-reference" label="Range printed on the report (optional)" hint="For example: Below 100 mg/dL." value={v.referenceText} onChange={set('referenceText')} autoComplete="off" />
        {!documentId && <Field id="result-takenOn" type="date" label="Date on the report" max={today} value={v.takenOn} onChange={set('takenOn')} error={errors.takenOn} />}
        <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={add.pending}>Cancel</Button>
          <Button type="submit" loading={add.pending}>Add the result</Button>
        </div>
      </form>
    </Dialog>
  );
}
