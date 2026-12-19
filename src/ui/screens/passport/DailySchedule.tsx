import { Bed, CalendarClock, ChevronLeft, ChevronRight, Coffee, Moon, Sun, Sunrise, Sunset, Utensils } from 'lucide-react';
import { useRef } from 'react';
import { Link } from 'react-router';
import { DAY_LABEL, describeSchedule, SLOT_LABEL, weekdayOf } from '../../../contract/schedule';
import type { ISODate, MealSlot } from '../../../contract/types';
import { addDays, amountOf } from '../../components/weekGridText';
import { cx } from '../../lib/cx';
import { formatShortDate, formatShortWeekdayDate, formatWeekdayDate } from '../../lib/format';
import type { TodaySlot } from '../../lib/medicinesOn';

interface DateStripProps {
  today: ISODate;
  selected: ISODate;
  onSelect: (date: ISODate) => void;
}

const arrowClass = 'flex size-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-grey-tint hover:text-teal';
const offsets = [-3, -2, -1, 0, 1, 2, 3];
const keySteps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, PageUp: -7, PageDown: 7 };
const fullDate = (date: ISODate) => `${formatWeekdayDate(date)} ${date.slice(0, 4)}`;

function DateStrip({ today, selected, onSelect }: DateStripProps) {
  const center = useRef<HTMLButtonElement>(null);
  return (
    <div className="border-b border-line">
      <div className="flex items-center justify-between gap-2 px-4 pt-3 @xl:px-6 @xl:pt-4">
        <h3 aria-live="polite" aria-atomic="true" className="text-body @sm:text-card-sm @xl:text-card">
          <time dateTime={selected}>
            <span className="hidden @sm:inline">{fullDate(selected)}</span>
            <span className="@sm:hidden">{formatShortWeekdayDate(selected)} {selected.slice(0, 4)}</span>
          </time>
        </h3>
        <button
          type="button"
          onClick={() => onSelect(today)}
          disabled={selected === today}
          className="min-h-11 shrink-0 rounded-button border border-line-strong/70 px-3 text-secondary font-semibold text-teal hover:bg-surface-muted disabled:cursor-default disabled:border-line disabled:text-ink-3 disabled:hover:bg-transparent"
        >
          Today
        </button>
      </div>
      <div className="flex items-center px-1 pt-2 pb-3 @xl:gap-2 @xl:px-3 @xl:pt-3 @xl:pb-5">
        <button type="button" aria-label="Previous day" onClick={() => onSelect(addDays(selected, -1))} className={arrowClass}>
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <div
          role="group"
          aria-label="Choose a date"
          className="flex min-w-0 flex-1 gap-1 @xl:gap-2"
          onKeyDown={(event) => {
            const step = keySteps[event.key];
            if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
            event.preventDefault();
            onSelect(addDays(selected, step));
          }}
        >
          {offsets.map((offset) => {
            const date = addDays(selected, offset);
            const active = offset === 0;
            const isToday = date === today;
            return (
              <button
                key={offset}
                ref={active ? center : undefined}
                type="button"
                aria-current={isToday ? 'date' : undefined}
                aria-pressed={active}
                aria-label={`${fullDate(date)}${isToday ? ', today' : ''}`}
                tabIndex={active ? 0 : -1}
                onClick={() => {
                  // The middle button stays selected as the strip moves under it.
                  center.current?.focus({ preventScroll: true });
                  onSelect(date);
                }}
                className={cx(
                  'min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-panel py-2.5 transition-colors',
                  Math.abs(offset) === 3 ? 'hidden @2xl:flex' : Math.abs(offset) === 2 ? 'hidden @md:flex' : 'flex',
                  active ? 'bg-teal text-white shadow-cta' : isToday ? 'bg-teal-tint text-teal-ink' : 'text-ink hover:bg-grey-tint',
                )}
              >
                <span className={cx('text-min font-medium @xl:text-secondary', !active && !isToday && 'text-ink-3')}>
                  {isToday && !active ? 'Today' : DAY_LABEL[weekdayOf(date)]}
                </span>
                <span className="text-secondary font-semibold tabular-nums @xs:text-body @xl:text-card-sm">{formatShortDate(date)}</span>
              </button>
            );
          })}
        </div>
        <button type="button" aria-label="Next day" onClick={() => onSelect(addDays(selected, 1))} className={arrowClass}>
          <ChevronRight aria-hidden className="size-5" />
        </button>
      </div>
    </div>
  );
}

const slotIcons = {
  before_breakfast: Sunrise, after_breakfast: Coffee, before_lunch: Sun, after_lunch: Utensils,
  before_dinner: Sunset, after_dinner: Moon, bedtime: Bed,
} satisfies Record<MealSlot, typeof Sun>;

function MealGroup({ slot, medicines, allSuggested }: TodaySlot & { allSuggested: boolean }) {
  const Icon = slotIcons[slot];
  return (
    <div className="relative flex gap-3 pb-5 last:pb-0 last:before:hidden before:absolute before:inset-y-0 before:left-[17px] before:w-px before:bg-line @xl:gap-4">
      <span className={cx(
        'relative flex size-9 shrink-0 items-center justify-center rounded-full ring-4 ring-surface',
        slot.endsWith('breakfast') ? 'bg-amber-tint text-amber-ink' : slot.endsWith('lunch') ? 'bg-teal-tint text-teal-ink' : 'bg-violet-tint text-violet-ink',
      )}>
        <Icon aria-hidden className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1 @4xl:grid @4xl:grid-cols-[12rem_minmax(0,1fr)] @4xl:items-start">
        <h4 className="flex min-h-9 items-center @xl:text-card-sm">{SLOT_LABEL[slot]}</h4>
        <ul aria-label={SLOT_LABEL[slot]} className="mt-1 divide-y divide-line @4xl:-mt-2">
          {medicines.map((m) => {
            const amount = amountOf(m.instruction);
            const days = describeSchedule({ ...m.schedule!, slots: [] });
            const suggested = !m.schedule!.confirmed;
            const label = `${m.productName}${amount ? `, ${amount}` : ''}: ${SLOT_LABEL[slot].toLowerCase()}, ${days.toLowerCase()}${suggested ? ', suggested time' : ''}`;
            return (
              <li key={m.id}>
                <Link
                  to={`/passport/medicines/${m.id}`}
                  aria-label={label}
                  className="group flex min-h-13 items-center gap-2 rounded-button py-2 text-ink hover:bg-surface-muted hover:text-teal"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-x-4 @md:flex-row @md:items-center @md:justify-between">
                    <span className="font-medium">
                      {m.productName}
                      {suggested && !allSuggested && <span className="ml-2 inline-block text-min font-normal text-amber-ink">Suggested time</span>}
                    </span>
                    <span className="text-secondary text-ink-3 @md:text-right">{amount && <span className="font-medium text-ink-2">{amount} · </span>}{days}</span>
                  </span>
                  <ChevronRight aria-hidden className="mr-1 size-4 shrink-0 text-ink-3 group-hover:text-teal" />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

interface DailyScheduleProps extends DateStripProps {
  slots: TodaySlot[];
  emptyMessage: string;
}

export function DailySchedule({ slots, emptyMessage, ...dates }: DailyScheduleProps) {
  const allSuggested = slots.every((group) => group.medicines.every((m) => !m.schedule?.confirmed));
  return (
    <div className="@container min-w-0 rounded-card border border-line bg-surface shadow-card">
      <DateStrip {...dates} />
      {slots.length > 0 ? (
        <div className="p-4 @xl:p-6">
          {allSuggested && (
            <p className="mb-4 text-secondary text-ink-2">
              Times are suggested from the recorded instructions. Select a medicine to edit its timing.
            </p>
          )}
          {slots.map((group) => <MealGroup key={group.slot} {...group} allSuggested={allSuggested} />)}
        </div>
      ) : (
        <div className="flex items-center justify-center gap-3 px-4 py-5 @xl:py-6">
          <CalendarClock aria-hidden className="size-6 shrink-0 text-teal" />
          <p className="font-medium text-ink">{emptyMessage}</p>
        </div>
      )}
    </div>
  );
}
