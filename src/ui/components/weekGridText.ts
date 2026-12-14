// Pure helpers of the week grid (WeekGrid.tsx). Unit-tested.
import { WEEKDAYS } from '../../contract/schedule';
import type { Weekday } from '../../contract/types';

/** Runs of consecutive days, as [first, last] column indexes. */
export function dayRuns(days: readonly Weekday[]): [number, number][] {
  const idx = WEEKDAYS.map((d, i) => (days.includes(d) ? i : -1)).filter((i) => i >= 0);
  const runs: [number, number][] = [];
  for (const i of idx) {
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  }
  return runs;
}

/** '1 tablet', '½ tablet', '5 ml': the amount at the start of an instruction, if any. */
export function amountOf(instruction: string): string | null {
  const m = instruction.trim().match(/^([\d½¼¾]+(?:\.\d+)?\s*(?:tablets?|tabs?|capsules?|caps?|ml|drops?|puffs?|doses?|units?|sachets?))\b/i);
  return m ? m[1].replace(/\s+/g, ' ') : null;
}
