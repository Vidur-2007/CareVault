// One kind of home reading over a period, as a small line chart drawn in SVG, with its numbers in a
// table for screen readers and anyone who prefers numbers. Each line has its own marker shape and
// dash, named in the legend, so nothing depends on colour. Values are labelled on the chart. No
// target band and no "normal" line: only what was recorded.
import { formatShortDate, formatTime } from '../../lib/format';
import type { KindSeries, Series } from './readings';
import { addDays, fmt, stats, statsText, SUGAR_CONTEXTS } from './readings';

type Marker = 'circle' | 'square' | 'triangle' | 'diamond' | 'cross';
const STYLES: readonly { color: string; dash?: string; marker: Marker; name: string }[] = [
  { color: 'var(--color-teal)', marker: 'circle', name: 'solid line, round dots' },
  { color: 'var(--color-blue-ink)', dash: '6 4', marker: 'square', name: 'dashed line, square dots' },
  { color: 'var(--color-violet-ink)', dash: '2 3', marker: 'triangle', name: 'dotted line, triangles' },
  { color: 'var(--color-amber-ink)', dash: '8 3 2 3', marker: 'diamond', name: 'dash-dot line, diamonds' },
  { color: 'var(--color-ink-2)', dash: '1 5', marker: 'cross', name: 'sparse dotted line, crosses' },
];

/** The same context always gets the same look (fasting is always round dots). */
function styleIndex(kind: KindSeries, s: Series, i: number): number {
  if (kind.kind === 'sugar') return Math.max(0, SUGAR_CONTEXTS.findIndex((c) => c.value === s.key));
  if (kind.kind === 'temperature') return s.key === 'temp-C' ? 1 : 0;
  return i;
}

function MarkerShape({ marker, x, y, color, r = 3.6 }: { marker: Marker; x: number; y: number; color: string; r?: number }) {
  switch (marker) {
    case 'square': return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} fill={color} />;
    case 'triangle': return <path d={`M${x} ${y - r * 1.2}L${x + r * 1.1} ${y + r * 0.8}L${x - r * 1.1} ${y + r * 0.8}Z`} fill={color} />;
    case 'diamond': return <path d={`M${x} ${y - r * 1.3}L${x + r * 1.1} ${y}L${x} ${y + r * 1.3}L${x - r * 1.1} ${y}Z`} fill={color} />;
    case 'cross': return <path d={`M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}`} stroke={color} strokeWidth={2} />;
    default: return <circle cx={x} cy={y} r={r} fill={color} />;
  }
}

function Swatch({ i }: { i: number }) {
  const st = STYLES[i % STYLES.length];
  return (
    <svg aria-hidden width="34" height="14" viewBox="0 0 34 14" className="shrink-0">
      <line x1="1" y1="7" x2="33" y2="7" stroke={st.color} strokeWidth="2" strokeDasharray={st.dash} />
      <MarkerShape marker={st.marker} x={17} y={7} color={st.color} />
    </svg>
  );
}

const W = 340;
const PAD = { left: 38, right: 14, top: 16, bottom: 26 };

/** Gridlines at the lowest and highest values recorded, and halfway. */
const ticks = (lo: number, hi: number): number[] => (lo === hi ? [lo] : [lo, (lo + hi) / 2, hi]);

export function ReadingChart({ kind, from, to, compact = false, idPrefix }: { kind: KindSeries; from: string; to: string; compact?: boolean; idPrefix: string }) {
  const H = compact ? 130 : 170;
  const id = `${idPrefix}-${kind.kind}`;
  const all = kind.series.flatMap((s) => s.points);
  const t0 = new Date(`${from}T00:00:00`).getTime();
  const t1 = new Date(`${addDays(to, 1)}T00:00:00`).getTime();
  const values = all.map((p) => p.v);
  const vMin = Math.min(...values);
  const vMax = Math.max(...values);
  const pad = Math.max((vMax - vMin) * 0.12, kind.decimals ? 0.5 : 4);
  const lo = vMin - pad;
  const hi = vMax + pad;
  const x = (t: number) => PAD.left + ((Math.min(Math.max(t, t0), t1) - t0) / (t1 - t0 || 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD.top - PAD.bottom);
  const labelAll = all.length <= 10;

  const lines = kind.series.map((s, i) => {
    const st = STYLES[styleIndex(kind, s, i) % STYLES.length];
    const sum = stats(s.points.map((p) => p.v), kind.decimals)!;
    const last = s.points[s.points.length - 1];
    const labelled = new Set(labelAll ? s.points.map((_, j) => j) : [s.points.findIndex((p) => p.v === sum.min), s.points.findIndex((p) => p.v === sum.max), s.points.length - 1]);
    return { s, st, sum, last, labelled, below: kind.kind === 'bp' && s.key === 'diastolic', styleI: styleIndex(kind, s, i) };
  });
  const unitOf = (s: Series) => (kind.kind === 'temperature' ? `°${s.key.slice(-1)}` : kind.unit);
  const description = `${kind.title}, ${formatShortDate(from)} to ${formatShortDate(to)}. ${lines.map((l) => `${l.s.label}: ${l.sum.count} ${l.sum.count === 1 ? 'reading' : 'readings'}, ${statsText(l.sum, kind.decimals)} ${unitOf(l.s)}`).join('. ')}.`;

  // The table alternative: blood pressure has its two numbers side by side; sugar and temperature
  // say when or in which unit each was taken.
  const parallel = kind.kind === 'bp';
  const rows = parallel
    ? [...new Set(all.map((p) => p.at))].sort((a, b) => Date.parse(a) - Date.parse(b)).map((at) => ({ at, cells: kind.series.map((s) => s.points.find((p) => p.at === at)?.v) }))
    : kind.series.flatMap((s) => s.points.map((p) => ({ at: p.at, label: s.label, v: p.v }))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  return (
    <figure aria-labelledby={`${id}-title`} className="break-inside-avoid">
      <figcaption id={`${id}-title`} className="font-sans text-[length:calc(18px*var(--text-scale))] font-semibold text-ink print:text-[11pt]">
        {kind.title} <span className="text-secondary font-normal text-ink-3">({kind.unit})</span>
      </figcaption>
      <svg role="img" aria-labelledby={`${id}-desc`} viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full max-w-[560px] overflow-visible" preserveAspectRatio="xMidYMid meet">
        <desc id={`${id}-desc`}>{description}</desc>
        {ticks(vMin, vMax).map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth="1" />
            <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-ink-3)">{fmt(v, kind.decimals)}</text>
          </g>
        ))}
        <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke="var(--color-line-strong)" strokeWidth="1" />
        <text x={PAD.left} y={H - 8} fontSize="11" fill="var(--color-ink-3)">{formatShortDate(from)}</text>
        <text x={W - PAD.right} y={H - 8} textAnchor="end" fontSize="11" fill="var(--color-ink-3)">{formatShortDate(to)}</text>
        {lines.map(({ s, st, labelled, below }) => (
          <g key={s.key} data-series={s.label}>
            {s.points.length > 1 && (
              <polyline points={s.points.map((p) => `${x(p.t)},${y(p.v)}`).join(' ')} fill="none" stroke={st.color} strokeWidth="2" strokeDasharray={st.dash} strokeLinejoin="round" />
            )}
            {s.points.map((p, j) => (
              <g key={`${p.at}-${j}`}>
                <MarkerShape marker={st.marker} x={x(p.t)} y={y(p.v)} color={st.color} />
                {labelled.has(j) && (
                  <text x={x(p.t)} y={below ? y(p.v) + 15 : y(p.v) - 7} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--color-ink)" stroke="var(--color-surface)" strokeWidth="3" paintOrder="stroke">
                    {fmt(p.v, kind.decimals)}
                  </text>
                )}
              </g>
            ))}
          </g>
        ))}
      </svg>
      <ul aria-label={`${kind.title}: the lines`} className="mt-2 flex flex-col gap-1 text-secondary text-ink-2">
        {lines.map(({ s, sum, styleI }) => (
          <li key={s.key} className="flex items-start gap-2">
            <Swatch i={styleI} />
            <span>
              <span className="font-semibold text-ink">{s.label}</span>
              <span className="sr-only"> ({STYLES[styleI % STYLES.length].name})</span>: {sum.count} {sum.count === 1 ? 'reading' : 'readings'}, {statsText(sum, kind.decimals)} {unitOf(s)}
            </span>
          </li>
        ))}
      </ul>
      {!compact && (
        <details className="mt-2" data-print-hide>
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-teal underline underline-offset-4">The numbers in a table</summary>
          <table className="mt-1 w-full text-left text-secondary">
            <caption className="sr-only">{kind.title} readings, {formatShortDate(from)} to {formatShortDate(to)}</caption>
            <thead>
              <tr className="border-b border-line text-ink-3">
                <th scope="col" className="py-1.5 pr-3 font-semibold">Date</th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">Time</th>
                {parallel ? kind.series.map((s) => <th key={s.key} scope="col" className="py-1.5 pr-3 font-semibold">{s.label}</th>)
                  : <>{kind.series.length > 1 || kind.kind === 'sugar' ? <th scope="col" className="py-1.5 pr-3 font-semibold">{kind.kind === 'sugar' ? 'When' : 'Unit'}</th> : null}<th scope="col" className="py-1.5 font-semibold">{kind.title} ({kind.unit})</th></>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.at}-${i}`} className="border-b border-line last:border-0">
                  <td className="py-1.5 pr-3">{formatShortDate(r.at)}</td>
                  <td className="py-1.5 pr-3">{formatTime(r.at)}</td>
                  {'cells' in r ? r.cells.map((v, j) => <td key={j} className="py-1.5 pr-3 font-semibold text-ink">{v === undefined ? '–' : fmt(v, kind.decimals)}</td>)
                    : <>{kind.series.length > 1 || kind.kind === 'sugar' ? <td className="py-1.5 pr-3">{r.label}</td> : null}<td className="py-1.5 font-semibold text-ink">{fmt(r.v, kind.decimals)}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </figure>
  );
}
