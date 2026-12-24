// What "Read aloud" says for a day's medicines: each time, then each medicine due then, as short
// sentences so a pause comes between them. Pure and unit-tested; speech.ts does the speaking.
import { DOSE_STATUS_LABEL } from '../../contract/doses';
import { SLOT_LABEL } from '../../contract/schedule';
import type { DoseLog, RoutineMedicine } from '../../contract/types';
import { amountOf } from '../components/weekGridText';
import { isSuggestedTime, type TodaySlot } from './medicinesOn';

export interface DayMedicines {
  slots: readonly TodaySlot[];
  asNeeded: readonly RoutineMedicine[];
  unset: readonly RoutineMedicine[];
}

const list = (items: readonly string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const named = (m: RoutineMedicine) => {
  const amount = amountOf(m.instruction);
  return amount ? `${m.productName}, ${amount}` : m.productName;
};

export interface SpeechOptions {
  /** Say "suggested time" after a medicine whose time was suggested and not confirmed. */
  suggested?: boolean;
}

/**
 * The day's medicines as lines to read: the heading, then each time with its medicines and, when
 * logs are given, what was logged. Medicines with no time set are said last.
 */
export function scheduleSpeech(heading: string, day: DayMedicines, logs?: readonly DoseLog[], options: SpeechOptions = {}): string[] {
  const lines = [heading];
  if (day.slots.length === 0 && day.asNeeded.length === 0 && day.unset.length === 0) return [...lines, 'No medicines listed.'];
  if (day.slots.length === 0) lines.push('None at set times.');
  for (const { slot, medicines } of day.slots) {
    lines.push(`${SLOT_LABEL[slot]}.`);
    for (const m of medicines) {
      const done = logs?.find((l) => l.medicineId === m.id && l.slot === slot);
      const status = logs ? (done ? DOSE_STATUS_LABEL[done.status].toLowerCase() : 'not logged yet') : null;
      const suggested = options.suggested && isSuggestedTime(m) ? 'suggested time' : null;
      lines.push(`${[named(m), suggested, status].filter(Boolean).join(', ')}.`);
    }
  }
  if (day.asNeeded.length > 0) {
    const items = day.asNeeded.map((m) => {
      if (!logs) return m.productName;
      const n = logs.filter((l) => l.medicineId === m.id && l.slot === 'as_needed').length;
      return `${m.productName}: ${n === 0 ? 'none logged' : n === 1 ? 'taken once' : `taken ${n} times`}`;
    });
    lines.push(`Only when needed: ${list(items)}.`);
  }
  if (day.unset.length > 0) lines.push(`Time not set: ${list(day.unset.map((m) => m.productName))}.`);
  return lines;
}
