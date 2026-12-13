// The reported routine on the Passport: the week grid first, with the medicines taken only when
// needed and those whose times are not set beside it. Below the grid, collapsed: medicines whose
// use is not confirmed (with the batch review of earlier ones) and prescription lines not settled.
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { asNeededOnly, describeSchedule, onGrid, proposeSchedule, weekdayOf } from '../../../contract/schedule';
import type { ISODate, Passport, Profile, RoutineMedicine } from '../../../contract/types';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Dialog } from '../../components/Dialog';
import { Pill } from '../../components/Pill';
import { WeekGrid } from '../../components/WeekGrid';
import { amountOf } from '../../components/weekGridText';
import { useServiceAction } from '../../hooks/useServiceAction';
import { cx } from '../../lib/cx';
import { unresolvedSource, unresolvedText } from '../../lib/changes';
import { MedicineForm } from './MedicineForm';
import { EMPTY_MEDICINE } from './medicineValues';
import { howTaken, ingredientsText, isSelf, statusPill, stillTakes, takes, unconfirmedOf } from './passportText';

export interface WeekSectionProps {
  profile: Profile;
  /** Taken now, in passport order. */
  current: RoutineMedicine[];
  today: ISODate;
}

/** Where each medicine taken now goes: the grid, "only when needed", or "times not set". */
function placeMedicines(current: readonly RoutineMedicine[]) {
  return {
    grid: current.filter((m) => onGrid(m.schedule)),
    asNeeded: current.filter((m) => asNeededOnly(m.schedule)),
    unset: current.filter((m) => !onGrid(m.schedule) && !asNeededOnly(m.schedule)),
  };
}

export function WeekSection({ profile, current, today }: WeekSectionProps) {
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
            today={weekdayOf(today)}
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

/** Prescription lines whose use is not settled: never counted as taken, never left out in silence. */
export function UnresolvedList({ passport }: { passport: Passport | null }) {
  const unresolved = passport?.unresolved ?? [];
  if (unresolved.length === 0) return <p className="text-ink-3">None.</p>;
  return (
    <ul aria-label="On a prescription, not settled" className="flex flex-col divide-y divide-line">
      {unresolved.map((u, i) => (
        <li key={`${u.documentId}-${i}`} className="flex flex-col gap-2 py-3 md:flex-row md:items-center md:justify-between">
          <span className="min-w-0">
            <span className="block font-semibold text-ink [overflow-wrap:anywhere]">{unresolvedText(u)}</span>
            <span className="block text-secondary text-ink-3">{unresolvedSource(u)}</span>
          </span>
          <Button size="sm" variant="secondary" className="shrink-0 self-start" to={`/records/${u.documentId}`} aria-label={`Open the prescription: ${unresolvedText(u)}`}>Open</Button>
        </li>
      ))}
    </ul>
  );
}

/** "Current use not confirmed", answered one by one, or all earlier entries at once. */
export function UnconfirmedList({ profile, routine }: { profile: Profile; routine: RoutineMedicine[] }) {
  const [stopping, setStopping] = useState<RoutineMedicine | null>(null);
  const unconfirmed = unconfirmedOf(routine);
  const legacy = unconfirmed.filter((m) => m.legacyReviewPending);
  // Earlier (legacy) entries are settled through resolveLegacy, so they leave the batch review too.
  const answer = useServiceAction(
    async (s, m: RoutineMedicine, taking: boolean): Promise<unknown> =>
      m.legacyReviewPending
        ? s.routine.resolveLegacy(profile.id, taking ? [m.id] : [], taking ? [] : [m.id])
        : s.routine.setStatus(m.id, taking ? 'taking' : 'stopped'),
    { errorPrefix: 'The answer could not be saved' },
  );
  if (unconfirmed.length === 0) return <p className="text-ink-3">None.</p>;
  return (
    <>
      <ul aria-label="Current use not confirmed" className="flex flex-col divide-y divide-line">
        {unconfirmed.map((m) => (
          <li key={m.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/passport/medicines/${m.id}`} className="inline-flex min-h-11 items-center font-semibold text-ink hover:underline">{m.productName}</Link>
                <Pill spec={statusPill(m)} />
              </div>
              <p className="text-secondary text-ink-3">{ingredientsText(m)} · {howTaken(m)}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" variant="secondary" aria-label={`${m.productName}: still taking`} onClick={() => void answer.run(m, true)} disabled={answer.pending}>Still taking</Button>
              <Button size="sm" variant="secondary" aria-label={`${m.productName}: stopped`} onClick={() => setStopping(m)} disabled={answer.pending}>Stopped</Button>
            </div>
          </li>
        ))}
      </ul>
      {legacy.length > 0 && <LegacyBatch profile={profile} entries={legacy} />}
      <ConfirmDialog
        open={stopping !== null}
        title={stopping ? `Mark ${stopping.productName} as stopped?` : ''}
        message="It stays in the history."
        confirmLabel="Mark as stopped"
        pending={answer.pending}
        onCancel={() => setStopping(null)}
        onConfirm={async () => {
          if (stopping) await answer.run(stopping, false);
          setStopping(null);
        }}
      />
    </>
  );
}

/** "Choose the medicines he still takes": settles all earlier entries at once. Never blocks printing. */
function LegacyBatch({ profile, entries }: { profile: Profile; entries: RoutineMedicine[] }) {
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
