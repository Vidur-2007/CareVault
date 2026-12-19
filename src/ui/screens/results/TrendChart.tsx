// A small line chart of one test over time, drawn as SVG (no chart library). The table beside it
// is the accessible source of the values; the chart has a text summary for screen readers. The
// range printed on the latest report is drawn as dashed lines, labelled as printed. A result
// printed as a limit ('>8') is drawn at the limit as a dashed ring: its true value is past it.
import { formatShortDate } from '../../lib/format';
import { formatResult, formatValue, type Series } from './resultsText';

const W = 320;
const H = 132;
const PAD = { left: 40, right: 12, top: 12, bottom: 26 };

export function TrendChart({ series }: { series: Series }) {
  const pts = series.points;
  const { low, high } = series.latest;
  const values = [...pts.map((p) => p.value), ...(low !== null ? [low] : []), ...(high !== null ? [high] : [])];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= Math.abs(min) * 0.1 || 1;
    max += Math.abs(max) * 0.1 || 1;
  }
  const span = max - min;
  min -= span * 0.12;
  max += span * 0.12;

  const t0 = Date.parse(pts[0].date);
  const t1 = Date.parse(pts[pts.length - 1].date);
  const x = (date: string) => (pts.length === 1 || t1 === t0 ? (PAD.left + W - PAD.right) / 2 : PAD.left + ((Date.parse(date) - t0) / (t1 - t0)) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const summary = `${series.analyte} in ${series.unit}: ${pts.map((p) => `${formatResult(p)} on ${formatShortDate(p.date)}`).join(', ')}.`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} className="h-auto w-full max-w-[520px] text-ink-2">
      {[low, high].map((v, i) => (v === null ? null : (
        <g key={i}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} className="stroke-ink-3" strokeDasharray="4 4" strokeWidth={1} />
          <text x={W - PAD.right} y={y(v) - 3} textAnchor="end" className="fill-ink-3 text-[9px]">printed range {formatValue(v)}</text>
        </g>
      )))}
      <line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={H - PAD.bottom} className="stroke-line" strokeWidth={1} />
      {/* The highest and lowest results, labelled at their own height. */}
      {[...new Set([Math.max(...pts.map((p) => p.value)), Math.min(...pts.map((p) => p.value))])].map((v) => (
        <text key={v} x={PAD.left - 6} y={y(v) + 3} textAnchor="end" className="fill-ink-3 text-[9px]">{formatValue(v)}</text>
      ))}
      {pts.length > 1 && <path d={path} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />}
      {pts.map((p) => (
        <circle key={p.id} cx={x(p.date)} cy={y(p.value)} r={4} className="fill-surface" stroke="currentColor" strokeWidth={2} strokeDasharray={p.qualifier ? '2 2' : undefined} />
      ))}
      <text x={x(pts[0].date)} y={H - 8} textAnchor={pts.length > 1 ? 'start' : 'middle'} className="fill-ink-3 text-[9px]">{formatShortDate(pts[0].date)}</text>
      {pts.length > 1 && <text x={x(pts[pts.length - 1].date)} y={H - 8} textAnchor="end" className="fill-ink-3 text-[9px]">{formatShortDate(pts[pts.length - 1].date)}</text>}
    </svg>
  );
}
