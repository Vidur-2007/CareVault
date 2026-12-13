// The week schedule: Monday to Sunday across the top, a row for each time around meals. A medicine
// taken on several days in a row is one bar; one taken on some days only is a mark on each of them.
// Used live on the Passport (bars link to the medicine), in print and on the shared page.
import { Link } from 'react-router';
import { DAY_LABEL, describeSchedule, MEAL_SLOTS, SLOT_LABEL, WEEKDAYS } from '../../contract/schedule';
import type { MealSlot, MedicineSchedule, Weekday } from '../../contract/types';
import { cx } from '../lib/cx';
import { dayRuns } from './weekGridText';

export interface GridMedicine {
  key: string;
  name: string;
  /** '1 tablet', when the instruction says it. */
  amount?: string | null;
  schedule: MedicineSchedule;
  /** Live passport only: the medicine's page. */
  href?: string;
}

export interface WeekGridProps {
  medicines: GridMedicine[];
  /** Marks today's column on the live passport. */
  today?: Weekday | null;
  print?: boolean;
  className?: string;
}

export function WeekGrid({ medicines, today = null, print = false, className }: WeekGridProps) {
  const bySlot = (slot: MealSlot) => medicines.filter((m) => m.schedule.slots.includes(slot));
  return (
    <div className={cx('week-grid min-w-0', className)}>
      {/* Day names: repeated for screen readers in each bar's label instead. */}
      <div aria-hidden className="grid grid-cols-7 gap-1 md:ml-[9.5rem] print:ml-[7rem]">
        {WEEKDAYS.map((d) => (
          <span
            key={d}
            className={cx(
              'pb-1.5 text-center text-secondary font-semibold text-ink-3 print:text-[8.5pt]',
              d === today && 'text-ink underline decoration-2 underline-offset-4',
            )}
          >
            {DAY_LABEL[d]}
          </span>
        ))}
      </div>
      <ul className="flex flex-col border-t border-line">
        {MEAL_SLOTS.map((slot) => {
          const here = bySlot(slot);
          return (
            <li key={slot} className="flex flex-col gap-1 border-b border-line py-2 md:flex-row md:items-start print:flex-row print:py-1">
              <h4 className="w-[9.5rem] shrink-0 pt-1.5 text-secondary font-semibold text-ink-2 md:pr-3 print:w-[7rem] print:pt-0.5 print:text-[8.5pt]">
                {SLOT_LABEL[slot]}
              </h4>
              {here.length === 0 ? (
                <span className="hidden py-1.5 text-secondary text-ink-3 md:block print:block print:py-0 print:text-[8.5pt]">–</span>
              ) : (
                <ul className="flex min-w-0 flex-1 flex-col gap-1" aria-label={SLOT_LABEL[slot]}>
                  {here.map((m) => <Row key={m.key} medicine={m} slot={slot} print={print} />)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Row({ medicine: m, slot, print }: { medicine: GridMedicine; slot: MealSlot; print: boolean }) {
  const runs = dayRuns(m.schedule.days);
  const longest = runs.reduce((best, r, i) => (r[1] - r[0] > runs[best][1] - runs[best][0] ? i : best), 0);
  // The name sits in the longest bar when it spans three days or more; otherwise above the marks.
  const inside = runs[longest][1] - runs[longest][0] >= 2;
  const label = `${m.name}${m.amount ? `, ${m.amount}` : ''}: ${SLOT_LABEL[slot].toLowerCase()}, ${describeSchedule({ ...m.schedule, slots: [] }).toLowerCase()}`;
  const text = (
    <>
      <span className="font-semibold text-ink">{m.name}</span>
      {m.amount && <span className="text-ink-3"> · {m.amount}</span>}
    </>
  );
  const body = (
    <>
      {!inside && <span className="col-span-7 truncate px-1 text-secondary print:text-[8.5pt]">{text}</span>}
      {runs.map(([a, b], i) => (
        <span
          key={a}
          style={{ gridColumn: `${a + 1} / ${b + 2}` }}
          className={cx(
            'flex min-h-9 items-center overflow-hidden rounded-[10px] border border-line-strong/60 bg-grey-tint px-2.5 text-secondary leading-tight',
            'print:min-h-0 print:rounded-[4px] print:border-ink-3 print:bg-white print:px-1.5 print:py-0.5 print:text-[8.5pt]',
            !inside && 'justify-center px-0',
          )}
        >
          {inside ? (i === longest ? <span className="truncate">{text}</span> : null) : <span aria-hidden className="size-2 rounded-full bg-ink-2 print:size-1.5" />}
        </span>
      ))}
    </>
  );
  const grid = 'grid grid-cols-7 gap-x-1 gap-y-0.5';
  return (
    <li>
      {m.href && !print ? (
        <Link to={m.href} aria-label={label} title={label} className={cx(grid, 'min-h-11 rounded-[10px] hover:[&>span]:border-ink-3 focus-visible:outline-offset-1')}>
          {body}
        </Link>
      ) : (
        <div role="img" aria-label={label} title={label} className={grid}>{body}</div>
      )}
    </li>
  );
}
