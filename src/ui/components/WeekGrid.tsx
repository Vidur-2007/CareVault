// The week schedule, laid out like a calendar week: Monday to Sunday across the top, each day a
// button with its date, and a row for each time around meals. A medicine taken on several days in
// a row is one bar; one taken on some days only is a mark on each of them. Arrows move between
// weeks and "Today" comes back; tapping a day lists that day's medicines by time beside or below the grid.
// The same medicines repeat every week: the dates only say which week is being looked at.
// Saved and shared Passports keep the full routine visible across weekdays. On paper
// the navigation and the day list are hidden and the whole week shows as plain day names.
import { Bed, ChevronLeft, ChevronRight, Clock3, Coffee, Moon, Sun, Sunrise, Sunset, Utensils } from 'lucide-react';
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
  /** Optional link to the medicine's page. */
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

const SLOT_ICON = {
  before_breakfast: Sunrise, after_breakfast: Coffee, before_lunch: Sun, after_lunch: Utensils,
  before_dinner: Sunset, after_dinner: Moon, bedtime: Bed,
} satisfies Record<MealSlot, typeof Sun>;

// The same medicine keeps its colour across meals. Colour has no clinical meaning.
const EVENT_COLORS = [
  'border-teal bg-teal-tint text-teal-ink',
  'border-blue-ink bg-blue-tint text-blue-ink',
  'border-violet-ink bg-violet-tint text-violet-ink',
  'border-amber-ink bg-amber-tint text-amber-ink',
];

export function WeekGrid({ medicines, today: todayProp, print = false, className }: WeekGridProps) {
  const today = todayProp ?? deviceToday();
  const [selected, setSelected] = useState<ISODate>(today);
  const monday = weekStartOf(selected);
  const dates = weekDates(monday);
  const selectedIndex = dates.indexOf(selected);
  const events = medicines.map((medicine, i) => ({ medicine, color: EVENT_COLORS[i % EVENT_COLORS.length] }));

  return (
    <div className={cx('week-grid min-w-0', className)}>
      <div className={cx('@container min-w-0', !print && 'rounded-card border border-line bg-surface shadow-card print:rounded-none print:border-none print:shadow-none')}>
        {!print && (
          <div className="flex flex-wrap items-center gap-x-1 border-b border-line px-3 py-2 @xl:gap-x-3 @xl:px-5 @xl:py-3 print:hidden">
            <button
              type="button"
              onClick={() => setSelected(today)}
              disabled={selected === today}
              className="inline-flex min-h-11 items-center rounded-button border border-line-strong/70 px-3 text-secondary font-semibold text-teal hover:bg-surface-muted disabled:cursor-default disabled:text-ink-3 disabled:hover:bg-transparent"
            >
              Today
            </button>
            <div className="flex items-center">
              <button type="button" onClick={() => setSelected(addDays(selected, -7))} aria-label="Previous week" className="inline-flex size-11 items-center justify-center rounded-full text-ink-2 hover:bg-grey-tint">
                <ChevronLeft aria-hidden className="size-5" />
              </button>
              <button type="button" onClick={() => setSelected(addDays(selected, 7))} aria-label="Next week" className="inline-flex size-11 items-center justify-center rounded-full text-ink-2 hover:bg-grey-tint">
                <ChevronRight aria-hidden className="size-5" />
              </button>
            </div>
            <p aria-live="polite" className="flex-1 text-center text-min font-semibold text-ink tabular-nums @xs:text-secondary @xl:text-left @xl:text-card-sm">
              {weekRangeLabel(monday)}
            </p>
          </div>
        )}

        {/* The date buttons and event rows use the same seven tracks, even in a narrow panel. */}
        {!print && (
          <div className="flex print:hidden">
            <span aria-hidden className="flex w-20 shrink-0 items-center gap-2 pl-2 text-min font-medium text-ink-3 @xl:w-[10rem] @xl:pl-4">
              <Clock3 className="hidden size-4 @xl:block" />Time
            </span>
            <div role="group" aria-label="Days of the week" className="grid flex-1 grid-cols-7">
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
                      'flex min-w-0 flex-col items-center justify-center gap-1 border-l border-line py-2 transition-colors focus-visible:z-10 focus-visible:outline-offset-[-3px] @xl:py-3',
                      isSelected ? 'bg-teal-tint/60 text-teal-ink' : 'text-ink-3 hover:bg-surface-muted',
                    )}
                  >
                    <span className="text-[length:calc(11px*var(--text-scale))] font-medium @xs:text-min @xl:uppercase @xl:tracking-wider">{DAY_LABEL[WEEKDAYS[i]]}</span>
                    <span className={cx(
                      'inline-flex size-6 items-center justify-center rounded-full text-secondary font-medium tabular-nums @xs:size-8 @xs:text-[length:calc(17px*var(--text-scale))] @xl:size-9 @xl:text-[length:calc(21px*var(--text-scale))]',
                      isToday ? 'bg-teal text-white' : isSelected ? 'text-teal-ink ring-1 ring-teal' : 'text-ink',
                    )}>
                      {dayOfMonth(date)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div aria-hidden className={cx('grid-cols-7 gap-1 md:ml-[9.5rem] print:ml-[7rem]', print ? 'grid' : 'hidden print:grid')}>
          {WEEKDAYS.map((d) => (
            <span key={d} className="pb-1.5 text-center text-secondary font-semibold text-ink-3 print:text-[8.5pt]">{DAY_LABEL[d]}</span>
          ))}
        </div>

        <div className="relative isolate border-t border-line">
          {!print && (
            <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 grid grid-cols-7 overflow-hidden rounded-b-card left-20 @xl:left-[10rem] print:hidden">
              {dates.map((date) => (
                <span key={date} className={cx('border-l border-line', date === selected && 'bg-teal-tint/35')} />
              ))}
            </div>
          )}
          <ul className="flex flex-col divide-y divide-line">
            {MEAL_SLOTS.map((slot) => {
              const here = events.filter(({ medicine }) => medicine.schedule.slots.includes(slot));
              const Icon = SLOT_ICON[slot];
              return (
                <li key={slot} className={cx(
                  'flex print:min-h-0 print:items-start print:py-1',
                  print ? 'gap-1 py-2' : 'min-h-11 @xl:min-h-[52px]',
                )}>
                  <h4 className={cx(
                    'shrink-0 text-ink-2 print:block print:w-[7rem] print:pt-0.5 print:text-[8.5pt]',
                    print ? 'w-[9.5rem] text-secondary' : 'flex w-20 items-center gap-2 pl-2 text-min font-medium @xl:w-[10rem] @xl:pl-4',
                  )}>
                    {!print && <Icon aria-hidden className="hidden size-4 shrink-0 text-ink-3 @xl:block print:hidden" />}
                    {SLOT_LABEL[slot]}
                  </h4>
                  {here.length === 0 ? (
                    <span className="hidden text-secondary text-ink-3 print:block print:text-[8.5pt]">–</span>
                  ) : (
                    <ul aria-label={SLOT_LABEL[slot]} className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-1 print:py-0">
                      {here.map(({ medicine, color }) => (
                        <Row key={medicine.key} medicine={medicine} slot={slot} print={print} color={color} />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {!print && (
        <div className="mt-4 min-w-0 [overflow-wrap:anywhere] print:hidden">
          <DayList date={selected} weekday={selectedIndex} medicines={medicines} isToday={selected === today} />
        </div>
      )}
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
    <section aria-labelledby={titleId} className="@container rounded-card border border-line bg-surface px-5 py-4 shadow-card">
      <h3 id={titleId} className="flex flex-wrap items-center justify-between gap-1 font-semibold text-ink">
        {formatWeekdayDate(date)}{isToday && <span className="rounded-full bg-teal-tint px-2 py-1 text-min text-teal-ink">Today</span>}
      </h3>
      {slots.length === 0 ? (
        <p className="mt-2 text-secondary text-ink-3">No medicines at set times on this day.</p>
      ) : (
        <dl className="mt-3 divide-y divide-line border-t border-line">
          {slots.map(({ slot, list }) => (
            <div key={slot} className="flex flex-col gap-0.5 pt-3 pb-1 last:pb-0 @xl:flex-row @xl:gap-4">
              <dt className="w-[9.5rem] shrink-0 text-min font-medium text-ink-3">{SLOT_LABEL[slot]}</dt>
              <dd className="flex min-w-0 flex-col gap-0.5">
                {list.map((m) => {
                  const text = <><span className="font-semibold">{m.name}</span>{m.amount && <span className="inline-block max-w-full pl-1 text-ink-2">· {m.amount}</span>}</>;
                  return m.href
                    ? <Link key={m.key} to={m.href} className="inline-flex min-h-11 items-center text-secondary text-ink hover:underline"><span>{text}</span></Link>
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

function Row({ medicine: m, slot, print, color }: { medicine: GridMedicine; slot: MealSlot; print: boolean; color: string }) {
  const runs = dayRuns(m.schedule.days);
  const longest = runs.reduce((best, r, i) => (r[1] - r[0] > runs[best][1] - runs[best][0] ? i : best), 0);
  // The name sits in the longest bar when it spans three days or more; otherwise above the marks.
  const inside = runs[longest][1] - runs[longest][0] >= 2;
  const label = `${m.name}${m.amount ? `, ${m.amount}` : ''}: ${SLOT_LABEL[slot].toLowerCase()}, ${describeSchedule({ ...m.schedule, slots: [] }).toLowerCase()}`;
  const text = (
    <>
      <span className="font-semibold">{m.name}</span>
      {m.amount && <span className="inline-block max-w-full pl-1">· {m.amount}</span>}
    </>
  );
  const body = (
    <>
      {!inside && <span className="col-span-7 px-2 text-secondary text-ink [overflow-wrap:anywhere] print:text-[8.5pt]">{text}</span>}
      {runs.map(([a, b], i) => (
        <span
          key={a}
          style={{ gridColumn: `${a + 1} / ${b + 2}` }}
          className={cx(
            'mx-0.5 flex min-h-9 @xl:mx-1 min-w-0 items-center rounded-[6px] border-l-[3px] py-1.5 text-secondary leading-snug',
            'print:mx-0 print:min-h-0 print:rounded-[4px] print:border print:border-ink-3 print:bg-white print:px-1.5 print:py-0.5 print:text-[8.5pt] print:text-ink',
            inside ? 'px-1.5 @xl:px-2.5' : 'justify-center',
            color,
          )}
        >
          {inside ? (i === longest ? <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span> : null) : <span aria-hidden className="size-2 rounded-full bg-current print:size-1.5" />}
        </span>
      ))}
    </>
  );
  const grid = 'relative grid grid-cols-7 gap-y-0.5 print:gap-x-1';
  return (
    <li>
      {m.href && !print ? (
        <Link to={m.href} aria-label={label} title={label} className={cx(grid, 'min-h-11 rounded-button hover:brightness-95 focus-visible:outline-offset-[-2px]')}>
          {body}
        </Link>
      ) : (
        <div role="img" aria-label={label} title={label} className={grid}>{body}</div>
      )}
    </li>
  );
}
