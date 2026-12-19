// The latest result compared with the patient's own earlier results of the same test: their
// average, range and usual spread (sample standard deviation). Descriptive only: it says how far
// the latest value is from the earlier ones, never whether that matters. Needs two earlier results.
import { formatValue, type Series } from './resultsText';

export interface Baseline {
  count: number;
  mean: number;
  sd: number;
  min: number;
  max: number;
  /** latest − mean. */
  difference: number;
  /** |difference| / sd, or null when the earlier results do not vary. */
  spreads: number | null;
}

export const MIN_EARLIER = 2;

export function baselineOf(series: Pick<Series, 'points'>): Baseline | null {
  // An average needs exact values; a limit ('>8') is not one.
  if (series.points.some((p) => Boolean(p.qualifier))) return null;
  const earlier = series.points.slice(0, -1).map((p) => p.value);
  if (earlier.length < MIN_EARLIER) return null;
  const latest = series.points[series.points.length - 1].value;
  const mean = earlier.reduce((s, v) => s + v, 0) / earlier.length;
  const sd = Math.sqrt(earlier.reduce((s, v) => s + (v - mean) ** 2, 0) / (earlier.length - 1));
  const difference = latest - mean;
  return {
    count: earlier.length, mean, sd, min: Math.min(...earlier), max: Math.max(...earlier), difference,
    spreads: sd > 0 ? Math.abs(difference) / sd : null,
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** "Compared with 2 earlier results (average 7.45 %, from 7.3 to 7.6): 0.35 % lower, 1.7 times their usual spread." */
export function baselineText(series: Pick<Series, 'points' | 'unit'>): string {
  const b = baselineOf(series);
  const unit = series.unit === '%' ? ' %' : ` ${series.unit}`;
  if (series.points.some((p) => Boolean(p.qualifier))) return 'Not compared with earlier results: some are printed as a limit, such as >8, not an exact value.';
  if (!b) return `Too few earlier results to compare with (${MIN_EARLIER} are needed).`;
  const range = b.min === b.max ? `all ${formatValue(b.min)}` : `from ${formatValue(b.min)} to ${formatValue(b.max)}`;
  const head = `Compared with ${b.count} earlier results (average ${formatValue(r2(b.mean))}${unit}, ${range})`;
  if (r2(b.difference) === 0) return `${head}: the same as their average.`;
  const way = `${formatValue(r2(Math.abs(b.difference)))}${unit} ${b.difference > 0 ? 'higher' : 'lower'}`;
  return b.spreads === null ? `${head}: ${way}.` : `${head}: ${way}, ${formatValue(Math.round(b.spreads * 10) / 10)} times their usual spread.`;
}
