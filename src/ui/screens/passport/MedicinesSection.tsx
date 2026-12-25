// The selected day's medicines, with as-needed and untimed entries available on every date.
import { CalendarDays, Clock3, ClockAlert, Plus, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ALLERGY_ADVICE, allergyMatches, allergyWarning } from '../../../contract/allergy';
import type { AttentionItem, Profile, RoutineMedicine, RoutineMedicineInput } from '../../../contract/types';
import { ageOn, interactionsOnAdding, INTERACTIONS_NOT_CHECKED } from '../../../contract/medicineSafety';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Dialog } from '../../components/Dialog';
import { InteractionWarnings } from '../../components/InteractionWarnings';
import { useServiceAction } from '../../hooks/useServiceAction';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { cx } from '../../lib/cx';
import { medicinesOn } from '../../lib/medicinesOn';
import { deviceToday } from '../../lib/today';
import { DailySchedule } from './DailySchedule';
import { MedicineForm } from './MedicineForm';
import { EMPTY_MEDICINE } from './medicineValues';
import { howTaken, ingredientsText, isSelf, stillTakes, takes } from './passportText';

export interface MedicinesSectionProps {
  profile: Profile;
  /** Taken now, in passport order. */
  current: RoutineMedicine[];
  /** Every safety finding, allergy conflicts first (contract/safetyFindings.ts orderFindings). */
  findings: AttentionItem[];
  /** The allergies on record: a medicine that falls under one is not added without a second look. */
  allergies?: readonly string[];
}

export function MedicinesSection({ profile, current, findings, allergies = [] }: MedicinesSectionProps) {
  const [adding, setAdding] = useState(false);
  // A medicine that matches a recorded allergy, or makes a serious interaction with the list, waits
  // here until the user says to add it anyway.
  const [held, setHeld] = useState<{ input: RoutineMedicineInput; warnings: string[]; interactions: AttentionItem[] } | null>(null);
  // Kidney results, for the pairs that depend on them.
  const labs = useServiceQuery((s) => s.labs.list(profile.id), [profile.id]);
  const close = () => { setAdding(false); setHeld(null); };
  const today = deviceToday();
  const [selected, setSelected] = useState(today);
  const { slots, asNeeded, unset, hasSchedule } = medicinesOn(current, selected);
  const showSidebar = hasSchedule && (unset.length > 0 || asNeeded.length > 0 || findings.length > 0);
  // On a phone the side list falls below the day's medicines, so an allergy conflict is shown above
  // them instead; the wide layout keeps it in the side list.
  const allergyFound = current.length > 0 ? findings.filter((f) => f.kind === 'allergy_match') : [];
  const onlyAllergies = allergyFound.length === findings.length;
  const add = useServiceAction(
    (s, input: Parameters<typeof s.routine.add>[1]) =>
      s.routine.add(profile.id, input, { status: 'taking', source: isSelf(profile) ? 'patient_reported' : 'caregiver_reported', documentId: null }),
    { success: (m) => `${m.productName} added`, errorPrefix: 'The medicine could not be added' },
  );
  return (
    <section id="medicines" aria-labelledby="medicines-title" className="scroll-mt-24">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 md:mb-4">
        <h2 id="medicines-title" className="flex items-center gap-2.5 text-card-sm md:text-section">
          <CalendarDays aria-hidden className="hidden size-6 text-teal sm:block" />
          Medicine schedule
        </h2>
        <Button size="sm" variant="secondary" className="max-sm:px-2" icon={<Plus aria-hidden className="size-4" />} onClick={() => setAdding(true)}>
          Add a medicine
        </Button>
      </div>

      {allergyFound.length > 0 && (
        <section aria-labelledby="top-allergy-title" className="mb-4 rounded-card border border-red-ink/40 bg-surface p-5 shadow-card [overflow-wrap:anywhere] lg:hidden">
          <h3 id="top-allergy-title" className="flex items-center gap-2 text-red-ink">
            <TriangleAlert aria-hidden className="size-[18px]" />
            Matches a recorded allergy
          </h3>
          <ul className="mt-2 flex flex-col divide-y divide-line">
            {allergyFound.map((f) => (
              <li key={f.id} className="py-2">
                <p className="font-semibold text-red-ink">{f.title}</p>
                <p className="mt-0.5 text-secondary text-ink-2">{f.body}</p>
                {f.source && <p className="mt-0.5 text-secondary text-ink-3">Source: {f.source.name}</p>}
              </li>
            ))}
          </ul>
          <Link to="/passport/conflicts" className="mt-1 inline-flex min-h-11 items-center text-secondary font-semibold text-teal hover:underline">See all in Possible conflicts</Link>
        </section>
      )}

      <div className={cx('grid items-start gap-4 [overflow-wrap:anywhere] lg:gap-5', showSidebar && 'lg:grid-cols-[minmax(0,1fr)_22rem]')}>
        <DailySchedule
          today={today}
          selected={selected}
          onSelect={setSelected}
          slots={slots}
          emptyMessage={hasSchedule ? 'No medicines at set times on this day.'
            : current.length === 0 ? 'No current medicines. Add a medicine or a prescription.'
            : unset.length ? 'No times available for this routine.' : 'All current medicines are taken only when needed.'}
        />
        {current.length > 0 && (
          <div className="flex min-w-0 flex-col gap-4">
            <RoutineList medicines={asNeeded} />
            {unset.length > 0 && <RoutineList medicines={unset} untimed />}
            {findings.length > 0 && (
              <section aria-labelledby="side-findings-title" className={cx('rounded-card border border-line bg-surface p-5 shadow-card', onlyAllergies && 'max-lg:hidden')}>
                <h3 id="side-findings-title" className="flex items-center gap-2">
                  <TriangleAlert aria-hidden className="size-[18px] text-red-ink" />
                  Safety findings
                </h3>
                <ul aria-label="Safety findings" className="mt-2 flex flex-col divide-y divide-line">
                  {findings.map((f) => (
                    <li key={f.id} className={cx('py-2', f.kind === 'allergy_match' && 'max-lg:hidden')}>
                      <p className={cx('font-semibold', f.kind === 'allergy_match' ? 'text-red-ink' : 'text-ink')}>{f.title}</p>
                      {f.kind === 'allergy_match' && <p className="mt-0.5 text-secondary text-ink-2">{f.body}</p>}
                      {f.source && <p className="mt-0.5 text-secondary text-ink-3">Source: {f.source.name}</p>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-secondary text-ink-3">{INTERACTIONS_NOT_CHECKED}</p>
                <Link to="/passport/conflicts" className="mt-1 inline-flex min-h-11 items-center text-secondary font-semibold text-teal hover:underline">See all in Possible conflicts</Link>
              </section>
            )}
          </div>
        )}
      </div>

      <Dialog open={adding} onClose={close} title={`Add a medicine ${takes(profile)}`} description="Only the name is required. You can add the rest later." size="lg">
        {adding && held && (
          <div role="alert" aria-labelledby="allergy-held-title" className="flex flex-col gap-4">
            <h3 id="allergy-held-title" className="flex items-center gap-2 font-sans text-card-sm font-semibold text-red-ink">
              <TriangleAlert aria-hidden className="size-5" />
              {held.warnings.length > 0 ? 'This medicine matches a recorded allergy' : 'A serious interaction with a medicine on the list'}
            </h3>
            {held.warnings.length > 0 && <ul className="flex flex-col gap-2">{held.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
            {held.warnings.length > 0 && held.interactions.length > 0 && <h4 className="font-sans font-semibold text-red-ink">A serious interaction with a medicine on the list</h4>}
            <InteractionWarnings items={held.interactions} />
            <p className="text-ink-2">{ALLERGY_ADVICE} It is not on the schedule yet.</p>
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" onClick={() => setHeld(null)}>Go back</Button>
              <Button variant="danger" loading={add.pending} onClick={async () => { if (await add.run(held.input)) close(); }}>
                Add it anyway
              </Button>
            </div>
          </div>
        )}
        {/* Kept while a warning shows, so "Go back" returns to what was typed. */}
        {adding && (
          <div hidden={held !== null}>
            <MedicineForm
              initial={EMPTY_MEDICINE}
              submitLabel="Add the medicine"
              pending={add.pending}
              onCancel={close}
              onSubmit={async (input) => {
                const warnings = allergyMatches(input, allergies).map((m) => allergyWarning(input.productName, m));
                const interactions = interactionsOnAdding(input, { routine: current, age: ageOn(profile.birthYear, today), labs: labs.data ?? [] });
                if (warnings.length > 0 || interactions.length > 0) {
                  setHeld({ input, warnings, interactions });
                  return;
                }
                if (await add.run(input)) close();
              }}
            />
          </div>
        )}
      </Dialog>
    </section>
  );
}

function RoutineList({ medicines, untimed = false }: { medicines: RoutineMedicine[]; untimed?: boolean }) {
  const titleId = untimed ? 'untimed-title' : 'as-needed-title';
  const Icon = untimed ? ClockAlert : Clock3;
  return (
    <div className={cx('rounded-card border border-line bg-surface p-5 shadow-card', medicines.length === 0 && 'flex flex-wrap items-center justify-between gap-2')}>
      <h3 id={titleId} className="flex items-center gap-2">
        <Icon aria-hidden className="size-[18px] text-teal" />
        {untimed ? 'Timing unavailable' : 'Only when needed'}
      </h3>
      {medicines.length === 0 ? (
        <p className="text-secondary text-ink-3">None</p>
      ) : (
        <ul aria-labelledby={titleId} className="mt-2 flex flex-col divide-y divide-line border-y border-line">
          {medicines.map((m) => (
            <li key={m.id}>
              <Link to={`/passport/medicines/${m.id}${untimed ? '#when' : ''}`} className="flex min-h-11 flex-col justify-center py-2 hover:bg-surface-muted">
                <span className="font-semibold text-ink">{m.productName}</span>
                {untimed && <span className="text-secondary font-medium text-teal">Set the times</span>}
                {m.instruction && <span className="text-secondary text-ink-3">{m.instruction}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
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
