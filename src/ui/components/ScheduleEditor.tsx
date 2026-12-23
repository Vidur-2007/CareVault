// "When is it taken?": at set times around meals (and on which days), only when needed, or not
// known yet. Used for a medicine typed by hand, on a medicine's page, and in Check the values.
import { ALTERNATE_DAYS, DAY_LABEL, SLOT_LABEL, WEEKDAYS } from '../../contract/schedule';
import type { MealSlot, Weekday } from '../../contract/types';
import { cx } from '../lib/cx';
import type { ScheduleDraft } from './scheduleDraft';

const MEALS: { name: string; slots: MealSlot[] }[] = [
  { name: 'Breakfast', slots: ['before_breakfast', 'after_breakfast'] },
  { name: 'Lunch', slots: ['before_lunch', 'after_lunch'] },
  { name: 'Dinner', slots: ['before_dinner', 'after_dinner'] },
  { name: 'Night', slots: ['bedtime'] },
];

const sameDays = (a: readonly Weekday[], b: readonly Weekday[]) => a.length === b.length && a.every((d) => b.includes(d));

function Chip({ on, children, onClick, label }: { on: boolean; children: string; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      onClick={onClick}
      className={cx(
        'min-h-11 rounded-button border px-3 text-[length:calc(16px*var(--text-scale))] font-medium transition-colors',
        on ? 'border-teal bg-teal-tint text-teal-ink' : 'border-line-strong bg-surface text-ink-2 hover:border-ink-3',
      )}
    >
      {children}
    </button>
  );
}

export interface ScheduleEditorProps {
  value: ScheduleDraft;
  onChange: (next: ScheduleDraft) => void;
  error?: string | null;
  /** The legend; visually hidden when the surrounding section already says it. */
  legend?: string;
  hideLegend?: boolean;
}

export function ScheduleEditor({ value: d, onChange, error, legend = 'When is it taken?', hideLegend }: ScheduleEditorProps) {
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const dayMode = sameDays(d.days, WEEKDAYS) ? 'every' : sameDays(d.days, ALTERNATE_DAYS) ? 'alternate' : 'some';
  return (
    <fieldset className="flex min-w-0 flex-col gap-4">
      <legend className={cx('mb-1 font-semibold text-ink', hideLegend && 'sr-only')}>{legend}</legend>
      <div role="group" aria-label="How it is taken" className="flex flex-wrap gap-2">
        <Chip on={d.mode === 'times'} onClick={() => onChange({ ...d, mode: 'times' })}>At set times</Chip>
        <Chip on={d.mode === 'as_needed'} onClick={() => onChange({ ...d, mode: 'as_needed' })}>Only when needed</Chip>
        <Chip on={d.mode === 'unknown'} onClick={() => onChange({ ...d, mode: 'unknown' })}>Not sure yet</Chip>
      </div>

      {d.mode === 'times' && (
        <>
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-[6rem_minmax(0,1fr)]">
            {MEALS.map((meal) => (
              <div key={meal.name} role="group" aria-label={meal.name} className="contents">
                <span aria-hidden className="pt-2.5 text-secondary font-semibold text-ink-3">{meal.name}</span>
                <div className="flex flex-wrap gap-2">
                  {meal.slots.map((slot) => (
                    <Chip key={slot} on={d.slots.includes(slot)} label={SLOT_LABEL[slot]} onClick={() => onChange({ ...d, slots: toggle(d.slots, slot) })}>
                      {slot === 'bedtime' ? 'Bedtime' : slot.startsWith('before') ? 'Before' : 'After'}
                    </Chip>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <div role="group" aria-label="Which days" className="flex flex-wrap gap-2">
              <Chip on={dayMode === 'every'} onClick={() => onChange({ ...d, days: [...WEEKDAYS] })}>Every day</Chip>
              <Chip on={dayMode === 'alternate'} onClick={() => onChange({ ...d, days: [...ALTERNATE_DAYS] })}>Alternate days</Chip>
              <Chip on={dayMode === 'some'} onClick={() => onChange({ ...d, days: dayMode === 'some' ? d.days : [] })}>Some days</Chip>
            </div>
            {dayMode === 'some' && (
              <div role="group" aria-label="Days" className="flex flex-wrap gap-2">
                {WEEKDAYS.map((day) => (
                  <Chip key={day} on={d.days.includes(day)} onClick={() => onChange({ ...d, days: WEEKDAYS.filter((x) => (x === day ? !d.days.includes(day) : d.days.includes(x))) })}>
                    {DAY_LABEL[day]}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {error && <p role="alert" className="font-semibold text-red-ink">{error}</p>}
    </fieldset>
  );
}
