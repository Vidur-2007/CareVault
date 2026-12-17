// The reported routine on the Passport: the week grid first, with the medicines taken only when
// needed and those whose times are not set beside it. The batch review of earlier (v1) medicines
// is opened from Home's "Needs attention".
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { asNeededOnly, describeSchedule, onGrid, proposeSchedule } from '../../../contract/schedule';
import type { Profile, RoutineMedicine } from '../../../contract/types';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Dialog } from '../../components/Dialog';
import { WeekGrid } from '../../components/WeekGrid';
import { amountOf } from '../../components/weekGridText';
import { useServiceAction } from '../../hooks/useServiceAction';
import { cx } from '../../lib/cx';
import { MedicineForm } from './MedicineForm';
import { EMPTY_MEDICINE } from './medicineValues';
import { howTaken, ingredientsText, isSelf, stillTakes, takes } from './passportText';

export interface WeekSectionProps {
  profile: Profile;
  /** Taken now, in passport order. */
  current: RoutineMedicine[];
}

/** Where each medicine taken now goes: the grid, "only when needed", or "times not set". */
function placeMedicines(current: readonly RoutineMedicine[]) {
  return {
    grid: current.filter((m) => onGrid(m.schedule)),
    asNeeded: current.filter((m) => asNeededOnly(m.schedule)),
    unset: current.filter((m) => !onGrid(m.schedule) && !asNeededOnly(m.schedule)),
  };
}

export function WeekSection({ profile, current }: WeekSectionProps) {
  const [adding, setAdding] = useState(false);
  const { grid, asNeeded, unset } = placeMedicines(current);
  const add = useServiceAction(
    (s, input: Parameters<typeof s.routine.add>[1]) =>
      s.routine.add(profile.id, input, { status: 'taking', source: isSelf(profile) ? 'patient_reported' : 'caregiver_reported', documentId: null }),
    { success: (m) => `${m.productName} added`, errorPrefix: 'The medicine could not be added' },
  );
  return (
    <section id="medicines" aria-labelledby="week-title" className="scroll-mt-24">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="week-title" className="text-section-sm md:text-section">Medicines this week</h2>
        <Button size="sm" variant="secondary" icon={<Plus aria-hidden className="size-4" />} onClick={() => setAdding(true)}>
          Add a medicine
        </Button>
      </div>

      {current.length === 0 ? (
        <p className="mt-4 text-ink-2">None listed as taken yet. Add one, or add a prescription.</p>
      ) : grid.length === 0 ? (
        // Nothing on the grid yet (as after the update that added times): the times to check come first.
        <div className="mt-5 flex flex-col gap-8">
          <UnsetList medicines={unset} wide />
          <AsNeededList medicines={asNeeded} />
        </div>
      ) : (
        <div className="mt-5 grid gap-8 wide:grid-cols-[minmax(0,1fr)_17rem]">
          <WeekGrid
            medicines={grid.map((m) => ({ key: m.id, name: m.productName, amount: amountOf(m.instruction), schedule: m.schedule!, href: `/passport/medicines/${m.id}` }))}
          />
          <div className="flex flex-col gap-6">
            <AsNeededList medicines={asNeeded} />
            {unset.length > 0 && <UnsetList medicines={unset} />}
          </div>
        </div>
      )}

      <Dialog open={adding} onClose={() => setAdding(false)} title={`Add a medicine ${takes(profile)}`} description="Added as taken. No prescription needed." size="lg">
        {adding && (
          <MedicineForm
            initial={EMPTY_MEDICINE}
            submitLabel="Add the medicine"
            pending={add.pending}
            onCancel={() => setAdding(false)}
            onSubmit={async (input) => {
              if (await add.run(input)) setAdding(false);
            }}
          />
        )}
      </Dialog>
    </section>
  );
}

function AsNeededList({ medicines }: { medicines: RoutineMedicine[] }) {
  return (
    <div>
      <h3 id="as-needed-title" className="text-secondary font-semibold uppercase tracking-wide text-ink-3">Only when needed</h3>
      {medicines.length === 0 ? (
        <p className="mt-2 text-secondary text-ink-3">None</p>
      ) : (
        <ul aria-labelledby="as-needed-title" className="mt-2 flex flex-col divide-y divide-line border-y border-line">
          {medicines.map((m) => (
            <li key={m.id}>
              <Link to={`/passport/medicines/${m.id}`} className="flex min-h-11 flex-col justify-center py-2 hover:bg-surface-muted">
                <span className="font-semibold text-ink">{m.productName}</span>
                {m.instruction && <span className="text-secondary text-ink-3">{m.instruction}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const proposalOf = (m: RoutineMedicine) => m.schedule ?? proposeSchedule(m.instruction, m.dosesPerDay);

/** Medicines taken now whose times nobody has confirmed: a suggestion to accept, or a link to set them. */
function UnsetList({ medicines, wide = false }: { medicines: RoutineMedicine[]; wide?: boolean }) {
  const suggested = medicines.filter((m) => proposalOf(m) !== null);
  const confirm = useServiceAction(
    async (s, list: RoutineMedicine[]) => {
      for (const m of list) await s.routine.update(m.id, { schedule: { ...proposalOf(m)!, confirmed: true } });
      return list;
    },
    { success: (list) => (list.length === 1 ? `${list[0].productName} is on the week` : `${list.length} medicines are on the week`), errorPrefix: 'The times could not be saved' },
  );
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="unset-title" className="text-secondary font-semibold uppercase tracking-wide text-amber-ink">Times not set</h3>
        {wide && suggested.length > 1 && (
          <Button size="sm" onClick={() => void confirm.run(suggested)} loading={confirm.pending}>All suggestions are right</Button>
        )}
      </div>
      {wide && <p className="mt-1 text-ink-2">Check each suggestion against the prescription.</p>}
      <ul aria-labelledby="unset-title" className={cx('mt-3 border-t border-line', wide ? 'grid md:grid-cols-2 md:gap-x-8' : 'flex flex-col')}>
        {medicines.map((m) => {
          const proposal = proposalOf(m);
          return (
            <li key={m.id} className="flex flex-col gap-2 border-b border-line py-3">
              <Link to={`/passport/medicines/${m.id}`} className="font-semibold text-ink hover:underline">{m.productName}</Link>
              {proposal ? (
                <>
                  <span className="text-secondary text-ink-2">Suggested: {describeSchedule(proposal)}</span>
                  <span className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => void confirm.run([m])} disabled={confirm.pending} aria-label={`${m.productName}: yes, ${describeSchedule(proposal)}`}>Yes</Button>
                    <Button size="sm" variant="secondary" to={`/passport/medicines/${m.id}#when`} aria-label={`${m.productName}: change the times`}>Change</Button>
                  </span>
                </>
              ) : (
                <Button size="sm" variant="secondary" className="self-start" to={`/passport/medicines/${m.id}#when`} aria-label={`${m.productName}: set the times`}>Set the times</Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "Choose the medicines he still takes": settles all earlier entries at once. Never blocks printing. */
export function LegacyBatch({ profile, entries }: { profile: Profile; entries: RoutineMedicine[] }) {
  const [taking, setTaking] = useState<Set<string>>(new Set());
  const resolve = useServiceAction(
    (s) => s.routine.resolveLegacy(profile.id, entries.filter((m) => taking.has(m.id)).map((m) => m.id), entries.filter((m) => !taking.has(m.id)).map((m) => m.id)),
    { success: 'The earlier medicines are settled', errorPrefix: 'The answers could not be saved' },
  );
  return (
    <section id="legacy-review" aria-labelledby="legacy-title" className="mt-4 scroll-mt-24 border-t border-line pt-4">
      <h4 id="legacy-title" className="font-sans font-semibold">Choose the medicines {stillTakes(profile)}</h4>
      <p className="mt-1 text-secondary text-ink-3">From the earlier version. The rest are marked as stopped.</p>
      <div className="mt-3 flex flex-col">
        {entries.map((m) => (
          <Checkbox
            key={m.id}
            label={m.productName}
            description={`${ingredientsText(m)} · ${howTaken(m)}`}
            checked={taking.has(m.id)}
            onChange={(e) =>
              setTaking((t) => {
                const next = new Set(t);
                if (e.target.checked) next.add(m.id);
                else next.delete(m.id);
                return next;
              })
            }
          />
        ))}
      </div>
      <Button className="mt-4" onClick={() => void resolve.run()} loading={resolve.pending}>
        Save: {taking.size} still taken, {entries.length - taking.size} stopped
      </Button>
    </section>
  );
}
