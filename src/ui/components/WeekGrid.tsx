// The week schedule, laid out like a calendar week: Monday to Sunday across the top, each day a
// button with its date, and a row for each time around meals. A medicine taken on several days in
// a row is one bar; one taken on some days only is a mark on each of them. Arrows move between
// weeks and "Today" comes back; tapping a day lists that day's medicines by time below the grid.
// The same medicines repeat every week: the dates only say which week is being looked at.
// Used live on the Passport (bars link to the medicine), on the shared page and in print. On paper
// the navigation and the day list are hidden and the whole week shows as plain day names.
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { DAY_LABEL, describeSchedule, MEAL_SLOTS, SLOT_LABEL, WEEKDAYS } from '../../contract/schedule';
import type { ISODate, MealSlot, MedicineSchedule } from '../../contract/types';
import { cx } from '../lib/cx';
import { formatWeekdayDate } from '../lib/format';
import { deviceToday } from '../lib/today';
import { addDays, dayOfMonth, dayRuns, weekDates, weekRangeLabel, weekStartOf } from './weekGridText';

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
  /** The date marked as today. Defaults to the device's date. */
  today?: ISODate;
  /** Paper only: no navigation, no day list. */
  print?: boolean;
  className?: string;
}

const FULL_DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function WeekGrid({ medicines, today: todayProp, print = false, className }: WeekGridProps) {
  const today = todayProp ?? deviceToday();
  const [selected, setSelected] = useState<ISODate>(today);
  const monday = weekStartOf(selected);
  const dates = weekDates(monday);
  const selectedIndex = dates.indexOf(selected);
  const bySlot = (slot: MealSlot) => medicines.filter((m) => m.schedule.slots.includes(slot));

  return (
    <div className={cx('week-grid min-w-0', className)}>
      {!print && (
        <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
          <div className="flex items-center">
            <button type="button" onClick={() => setSelected(addDays(selected, -7))} aria-label="Previous week" className="inline-flex size-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-muted">
              <ChevronLeft aria-hidden className="size-5" />
            </button>
            <button type="button" onClick={() => setSelected(addDays(selected, 7))} aria-label="Next week" className="inline-flex size-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-muted">
              <ChevronRight aria-hidden className="size-5" />
            </button>
          </div>
          <p aria-live="polite" className="font-semibold text-ink">{weekRangeLabel(monday)}</p>
          <button
            type="button"
            onClick={() => setSelected(today)}
            disabled={selected === today}
            className="ml-auto inline-flex min-h-11 items-center rounded-button border border-line-strong px-4 text-secondary font-semibold text-ink hover:bg-surface-muted disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"
          >
            Today
          </button>
        </div>
      )}

      {/* Days. Live: a button for each date. On paper: plain day names. */}
      {!print && (
        <div role="group" aria-label="Days of the week" className="grid grid-cols-7 gap-1 pb-1.5 md:ml-[9.5rem] print:hidden">
          {dates.map((date, i) => {
            const isToday = date === today;
            const isSelected = date === selected;
            return (
              <button
                key={date}
                type="button"
                onClick={() => setSelected(date)}
                aria-pressed={isSelected}
                aria-current={isToday ? 'date' : undefined}
                aria-label={`${FULL_DAY[i]} ${dayOfMonth(date)}${isToday ? ', today' : ''}`}
                className={cx(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-[10px] text-secondary',
                  isSelected ? 'bg-surface-muted ring-1 ring-line-strong' : 'hover:bg-surface-muted',
                )}
              >
                <span className={cx('font-semibold', isToday ? 'text-ink' : 'text-ink-3')}>{DAY_LABEL[WEEKDAYS[i]]}</span>
                <span className={cx('inline-flex size-7 items-center justify-center rounded-full font-semibold', isToday ? 'bg-ink text-white' : 'text-ink-2')}>
                  {dayOfMonth(date)}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div aria-hidden className={cx('grid-cols-7 gap-1 md:ml-[9.5rem] print:ml-[7rem]', print ? 'grid' : 'hidden print:grid')}>
        {WEEKDAYS.map((d) => (
          <span key={d} className="pb-1.5 text-center text-secondary font-semibold text-ink-3 print:text-[8.5pt]">{DAY_LABEL[d]}</span>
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
                <ul className="relative flex min-w-0 flex-1 flex-col gap-1" aria-label={SLOT_LABEL[slot]}>
                  {/* The chosen day's column, lightly shaded behind the bars. */}
                  {!print && selectedIndex >= 0 && (
                    <span aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-7 gap-x-1 print:hidden">
                      <span style={{ gridColumn: `${selectedIndex + 1}` }} className="-my-1 rounded-[6px] bg-surface-muted" />
                    </span>
                  )}
                  {here.map((m) => <Row key={m.key} medicine={m} slot={slot} print={print} />)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {!print && selectedIndex >= 0 && <DayList date={selected} weekday={selectedIndex} medicines={medicines} isToday={selected === today} />}
    </div>
  );
}

/** The chosen day's medicines, time by time. */
function DayList({ date, weekday, medicines, isToday }: { date: ISODate; weekday: number; medicines: GridMedicine[]; isToday: boolean }) {
  const day = WEEKDAYS[weekday];
  const slots = MEAL_SLOTS.map((slot) => ({ slot, list: medicines.filter((m) => m.schedule.slots.includes(slot) && m.schedule.days.includes(day)) }))
    .filter((s) => s.list.length > 0);
  const titleId = `day-${date}`;
  return (
    <section aria-labelledby={titleId} className="mt-5 print:hidden">
      <h3 id={titleId} className="font-semibold text-ink">
        {formatWeekdayDate(date)}{isToday && <span className="text-ink-3"> · Today</span>}
      </h3>
      {slots.length === 0 ? (
        <p className="mt-2 text-secondary text-ink-3">No medicines at set times on this day.</p>
      ) : (
        <dl className="mt-2 divide-y divide-line border-y border-line">
          {slots.map(({ slot, list }) => (
            <div key={slot} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4">
              <dt className="w-[9.5rem] shrink-0 text-secondary font-semibold text-ink-2">{SLOT_LABEL[slot]}</dt>
              <dd className="flex flex-col gap-0.5">
                {list.map((m) => {
                  const text = <><span className="font-semibold">{m.name}</span>{m.amount && <span className="text-ink-3"> · {m.amount}</span>}</>;
                  return m.href
                    ? <Link key={m.key} to={m.href} className="inline-flex min-h-8 items-center text-ink hover:underline">{text}</Link>
                    : <span key={m.key} className="text-ink">{text}</span>;
                })}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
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
  const grid = 'relative grid grid-cols-7 gap-x-1 gap-y-0.5';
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
