// What is left of one medicine at home: the count, the day it was counted and the expiry date,
// with the run-out estimate. Shown on the medicine's page; the Doses page lists every medicine.
import { useState } from 'react';
import { estimateSupply, type SupplyEstimate } from '../../../contract/doses';
import type { ISODate, MedicineSupply, RoutineMedicine } from '../../../contract/types';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { Pill } from '../../components/Pill';
import { useServiceAction } from '../../hooks/useServiceAction';
import { formatDate } from '../../lib/format';
import { supplyText } from './supplyText';

/** Pills for what needs doing: refill soon, expired, expires soon. */
export function SupplyPills({ estimate: e }: { estimate: SupplyEstimate }) {
  return (
    <>
      {e.refillSoon && <Pill tone="amber">Refill soon</Pill>}
      {e.expired && <Pill tone="red">Expired</Pill>}
      {e.expiresSoon && <Pill tone="amber">Expires soon</Pill>}
    </>
  );
}

export function SupplySection({ medicine: m, supply, today }: { medicine: RoutineMedicine; supply: MedicineSupply | null; today: ISODate }) {
  const [open, setOpen] = useState(false);
  const [units, setUnits] = useState('');
  const [counted, setCounted] = useState(today);
  const [expires, setExpires] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const save = useServiceAction(
    (s, input: Parameters<typeof s.doses.setSupply>[1]) => s.doses.setSupply(m.id, input),
    { success: 'Saved', errorPrefix: 'It could not be saved' },
  );
  const estimate = estimateSupply(m, supply, today);
  const start = () => {
    setUnits(supply?.unitsLeft === null || supply === null ? '' : String(supply.unitsLeft));
    setCounted(today);
    setExpires(supply?.expiresOn ?? '');
    setProblem(null);
    setOpen(true);
  };

  return (
    <section id="supply" aria-labelledby="supply-title" className="scroll-mt-24 py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="supply-title" className="font-sans text-card-sm font-semibold">At home</h2>
        {!open && <Button size="sm" variant="secondary" onClick={start}>{supply ? 'Update the count' : 'Add a count'}</Button>}
      </div>
      {!open ? (
        <>
          <p className="mt-2 text-ink">{supplyText(estimate)}</p>
          {estimate.leftToday !== null && <p className="mt-1 text-secondary text-ink-3">{estimate.basis}</p>}
          {supply?.expiresOn && <p className="mt-1 text-ink-2">Expiry date on the pack: {formatDate(supply.expiresOn)}</p>}
          <div className="mt-2 flex flex-wrap gap-2"><SupplyPills estimate={estimate} /></div>
        </>
      ) : (
        <form
          noValidate
          className="mt-3 flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const n = units.trim() === '' ? null : Number(units);
            if (n !== null && (!Number.isInteger(n) || n < 0)) {
              setProblem('Please enter how many are left as a whole number.');
              return;
            }
            setProblem(null);
            if (await save.run({ unitsLeft: n, countedOn: n === null ? null : counted, expiresOn: expires || null })) setOpen(false);
          }}
        >
          <Field label="How many are left" hint="Tablets, capsules or doses, as counted." inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} error={problem ?? undefined} autoFocus />
          <Field label="Counted on" type="date" max={today} value={counted} onChange={(e) => setCounted(e.target.value)} />
          <Field label="Expiry date on the pack" hint="Optional." type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={save.pending}>Save</Button>
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      )}
    </section>
  );
}
