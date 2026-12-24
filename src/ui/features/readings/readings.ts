// Home readings: blood pressure, blood sugar, weight and temperature taken at home, kept in this
// browser only (localStorage), one list per profile. Not in the records, backups or share links yet.
// Pure: checks what was typed, keeps it, and makes the CSV, JSON and text for the doctor. It never
// says whether a number is high or low; it only notices a number in a clearly dangerous range, so
// the screen can show the emergency numbers.

export type SugarContext = 'fasting' | 'before_meal' | 'after_meal' | 'random' | 'bedtime';
export type TempUnit = 'F' | 'C';

export const SUGAR_CONTEXTS: readonly { value: SugarContext; label: string }[] = [
  { value: 'fasting', label: 'Fasting' },
  { value: 'before_meal', label: 'Before a meal' },
  { value: 'after_meal', label: 'After a meal (2 h)' },
  { value: 'random', label: 'Random' },
  { value: 'bedtime', label: 'Bedtime' },
];

export const sugarContextLabel = (c: SugarContext) => SUGAR_CONTEXTS.find((x) => x.value === c)?.label ?? c;

export interface Reading {
  id: string;
  /** When it was taken, as typed, with the device's offset: '2026-12-23T08:10:00+05:30'. */
  at: string;
  bp?: { systolic: number; diastolic: number; pulse?: number };
  sugar?: { value: number; context: SugarContext };
  weightKg?: number;
  temperature?: { value: number; unit: TempUnit };
  note?: string;
}

/** The numbers CareVault accepts, so a slip of the finger is caught. Not targets. */
export const LIMITS = {
  systolic: [50, 300],
  diastolic: [30, 200],
  pulse: [30, 220],
  sugar: [20, 700],
  weightKg: [2, 300],
  tempF: [90, 110],
  tempC: [32, 43],
} as const;

export const NOTE_MAX = 140;

// ---------- the form ----------

export interface ReadingDraft {
  date: string;
  time: string;
  systolic: string;
  diastolic: string;
  pulse: string;
  sugar: string;
  sugarContext: SugarContext | null;
  weight: string;
  temperature: string;
  tempUnit: TempUnit;
  note: string;
}

export type DraftField = 'when' | 'systolic' | 'diastolic' | 'pulse' | 'sugar' | 'sugarContext' | 'weight' | 'temperature' | 'note' | 'form';
export type DraftErrors = Partial<Record<DraftField, string>>;

const pad = (n: number) => String(n).padStart(2, '0');

/** A new, empty form, dated now. */
export function emptyDraft(now: Date = new Date()): ReadingDraft {
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    systolic: '', diastolic: '', pulse: '', sugar: '', sugarContext: null, weight: '', temperature: '', tempUnit: 'F', note: '',
  };
}

const str = (n: number | undefined) => (n === undefined ? '' : String(n));

/** The form, filled in from a saved reading, to change it. */
export function draftOf(r: Reading): ReadingDraft {
  return {
    date: r.at.slice(0, 10),
    time: r.at.slice(11, 16),
    systolic: str(r.bp?.systolic),
    diastolic: str(r.bp?.diastolic),
    pulse: str(r.bp?.pulse),
    sugar: str(r.sugar?.value),
    sugarContext: r.sugar?.context ?? null,
    weight: str(r.weightKg),
    temperature: str(r.temperature?.value),
    tempUnit: r.temperature?.unit ?? 'F',
    note: r.note ?? '',
  };
}

/** Date and time typed into the form, with the device's offset at that moment. */
export function localIso(date: string, time: string): string {
  const d = new Date(`${date}T${time}:00`);
  const offset = -d.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  return `${date}T${time}:00${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

/** '120', ' 98.6 ', '98,6' -> a number; '' -> null; anything else -> NaN. */
function num(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

const inRange = (n: number, [lo, hi]: readonly [number, number]) => Number.isFinite(n) && n >= lo && n <= hi;
const round1 = (n: number) => Math.round(n * 10) / 10;

export function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Checks the form. Returns the reading, or a plain message for each field to fix. A few minutes in
 * the future are allowed, for a phone clock that runs a little fast.
 */
export function checkDraft(d: ReadingDraft, id: string, now: Date = new Date()): { reading: Reading; errors: null } | { reading: null; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const reading: Reading = { id, at: '' };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !/^\d{2}:\d{2}$/.test(d.time) || Number.isNaN(Date.parse(`${d.date}T${d.time}:00`))) {
    errors.when = 'Add the date and the time it was taken.';
  } else if (new Date(`${d.date}T${d.time}:00`).getTime() > now.getTime() + 10 * 60_000) {
    errors.when = 'This date and time are still to come. Check them.';
  } else {
    reading.at = localIso(d.date, d.time);
  }

  const sys = num(d.systolic);
  const dia = num(d.diastolic);
  const pulse = num(d.pulse);
  if (sys !== null && !inRange(sys, LIMITS.systolic)) errors.systolic = `The upper number should be between ${LIMITS.systolic[0]} and ${LIMITS.systolic[1]}. Check what the machine shows.`;
  if (dia !== null && !inRange(dia, LIMITS.diastolic)) errors.diastolic = `The lower number should be between ${LIMITS.diastolic[0]} and ${LIMITS.diastolic[1]}. Check what the machine shows.`;
  if (pulse !== null && !inRange(pulse, LIMITS.pulse)) errors.pulse = `The pulse should be between ${LIMITS.pulse[0]} and ${LIMITS.pulse[1]}. Check what the machine shows.`;
  if (sys !== null && dia === null && !errors.systolic) errors.diastolic = 'Add the lower number too. The machine shows two numbers.';
  if (dia !== null && sys === null && !errors.diastolic) errors.systolic = 'Add the upper number too. The machine shows two numbers.';
  if (pulse !== null && sys === null && dia === null && !errors.pulse) errors.pulse = 'Add the pulse with the blood pressure numbers it came with.';
  if (sys !== null && dia !== null && !errors.systolic && !errors.diastolic && dia >= sys) {
    errors.diastolic = 'The lower number is smaller than the upper one on the machine. Check they are the right way round.';
  }
  if (sys !== null && dia !== null && !errors.systolic && !errors.diastolic) {
    reading.bp = { systolic: Math.round(sys), diastolic: Math.round(dia), ...(pulse !== null && !errors.pulse ? { pulse: Math.round(pulse) } : {}) };
  }

  const sugar = num(d.sugar);
  if (sugar !== null) {
    if (!inRange(sugar, LIMITS.sugar)) errors.sugar = `Blood sugar should be between ${LIMITS.sugar[0]} and ${LIMITS.sugar[1]} mg/dL. Check what the meter shows.`;
    if (!d.sugarContext) errors.sugarContext = 'Choose when the sugar was taken.';
    if (!errors.sugar && d.sugarContext) reading.sugar = { value: Math.round(sugar), context: d.sugarContext };
  }

  const weight = num(d.weight);
  if (weight !== null) {
    if (inRange(weight, LIMITS.weightKg)) reading.weightKg = round1(weight);
    else errors.weight = `Weight should be between ${LIMITS.weightKg[0]} and ${LIMITS.weightKg[1]} kg.`;
  }

  const temp = num(d.temperature);
  if (temp !== null) {
    const limits = d.tempUnit === 'F' ? LIMITS.tempF : LIMITS.tempC;
    if (inRange(temp, limits)) reading.temperature = { value: round1(temp), unit: d.tempUnit };
    else errors.temperature = `Temperature in °${d.tempUnit} should be between ${limits[0]} and ${limits[1]}. Check the unit too.`;
  }

  const note = d.note.trim();
  if (note.length > NOTE_MAX) errors.note = `Keep the note under ${NOTE_MAX} letters.`;
  else if (note) reading.note = note;

  const anyNumber = sys !== null || dia !== null || pulse !== null || sugar !== null || weight !== null || temp !== null;
  if (!anyNumber) errors.form = 'Add at least one number: blood pressure, sugar, weight or temperature.';

  return Object.keys(errors).length ? { reading: null, errors } : { reading, errors: null };
}

// ---------- the dangerous range ----------

/**
 * The numbers of a reading that are in a clearly dangerous range (sugar under 54 or over 400 mg/dL,
 * upper BP 180 or more, lower BP 120 or more). Only so the screen can show the emergency numbers:
 * it is not a judgement of any other number.
 */
export function dangerousParts(r: Reading): string[] {
  const out: string[] = [];
  if (r.bp && (r.bp.systolic >= 180 || r.bp.diastolic >= 120)) out.push(`blood pressure ${r.bp.systolic}/${r.bp.diastolic} mmHg`);
  if (r.sugar && (r.sugar.value < 54 || r.sugar.value > 400)) out.push(`blood sugar ${r.sugar.value} mg/dL`);
  return out;
}

// ---------- keeping them ----------

export const READINGS_PREFIX = 'carevault.readings.v1.';
const PREFIX = READINGS_PREFIX;
export const readingsKey = (profileId: string) => `${PREFIX}${profileId}`;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const CONTEXTS = new Set<string>(SUGAR_CONTEXTS.map((c) => c.value));

/** A reading read back from storage or a file, checked again; null when it is not one. */
export function parseReading(v: unknown): Reading | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || typeof o.at !== 'string' || Number.isNaN(Date.parse(o.at)) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(o.at)) return null;
  const r: Reading = { id: o.id, at: o.at };
  const bp = o.bp as Record<string, unknown> | undefined;
  if (bp && isNum(bp.systolic) && isNum(bp.diastolic) && inRange(bp.systolic, LIMITS.systolic) && inRange(bp.diastolic, LIMITS.diastolic)) {
    r.bp = { systolic: bp.systolic, diastolic: bp.diastolic, ...(isNum(bp.pulse) && inRange(bp.pulse, LIMITS.pulse) ? { pulse: bp.pulse } : {}) };
  }
  const sugar = o.sugar as Record<string, unknown> | undefined;
  if (sugar && isNum(sugar.value) && inRange(sugar.value, LIMITS.sugar) && typeof sugar.context === 'string' && CONTEXTS.has(sugar.context)) {
    r.sugar = { value: sugar.value, context: sugar.context as SugarContext };
  }
  if (isNum(o.weightKg) && inRange(o.weightKg, LIMITS.weightKg)) r.weightKg = o.weightKg;
  const t = o.temperature as Record<string, unknown> | undefined;
  if (t && isNum(t.value) && (t.unit === 'F' || t.unit === 'C') && inRange(t.value, t.unit === 'F' ? LIMITS.tempF : LIMITS.tempC)) {
    r.temperature = { value: t.value, unit: t.unit };
  }
  if (typeof o.note === 'string' && o.note.trim()) r.note = o.note.trim().slice(0, NOTE_MAX);
  return r.bp || r.sugar || r.weightKg !== undefined || r.temperature ? r : null;
}

export const byTime = (a: Reading, b: Reading) => Date.parse(a.at) - Date.parse(b.at);

export function loadReadings(profileId: string): Reading[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(readingsKey(profileId)) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.map(parseReading).filter((r): r is Reading => r !== null).sort(byTime);
  } catch {
    return [];
  }
}

/** Returns false when the browser would not keep them. */
export function saveReadings(profileId: string, readings: readonly Reading[]): boolean {
  try {
    if (readings.length === 0) localStorage.removeItem(readingsKey(profileId));
    else localStorage.setItem(readingsKey(profileId), JSON.stringify([...readings].sort(byTime)));
    return true;
  } catch {
    return false;
  }
}

/** Removes the readings of one profile, or of every profile when profileId is null. */
export function forgetReadings(profileId: string | null) {
  try {
    if (profileId) {
      localStorage.removeItem(readingsKey(profileId));
      return;
    }
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k): k is string => !!k?.startsWith(PREFIX));
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Storage not available: nothing was kept.
  }
}

// ---------- days and periods ----------

/** The calendar day a reading was taken, as typed. */
export const dayOf = (r: Pick<Reading, 'at'>) => r.at.slice(0, 10);

/** 'YYYY-MM-DD' plus n days. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** The readings of the last `days` days, today included. */
export function inLastDays(readings: readonly Reading[], days: number, today: string): Reading[] {
  const from = addDays(today, -(days - 1));
  return readings.filter((r) => dayOf(r) >= from && dayOf(r) <= today);
}

/** Newest day first, newest reading first within the day. */
export function groupByDay(readings: readonly Reading[]): { day: string; readings: Reading[] }[] {
  const days = new Map<string, Reading[]>();
  for (const r of [...readings].sort(byTime).reverse()) {
    const list = days.get(dayOf(r)) ?? [];
    list.push(r);
    days.set(dayOf(r), list);
  }
  return [...days.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).map(([day, list]) => ({ day, readings: list }));
}

// ---------- series for the charts and the summary ----------

export type Kind = 'bp' | 'pulse' | 'sugar' | 'weight' | 'temperature';

export interface Point { at: string; t: number; v: number }
export interface Series { key: string; label: string; points: Point[] }
export interface KindSeries { kind: Kind; title: string; unit: string; decimals: number; series: Series[] }

export interface Stats { count: number; min: number; max: number; average: number }

export function stats(values: readonly number[], decimals: number): Stats | null {
  if (values.length === 0) return null;
  const f = 10 ** decimals;
  const avg = values.reduce((s, v) => s + v, 0) / values.length;
  return { count: values.length, min: Math.min(...values), max: Math.max(...values), average: Math.round(avg * f) / f };
}

const point = (r: Reading, v: number): Point => ({ at: r.at, t: Date.parse(r.at), v });

/** One chart per kind that has a number in these readings, in a fixed order. Sugar has a line per context. */
export function seriesByKind(readings: readonly Reading[]): KindSeries[] {
  const sorted = [...readings].sort(byTime);
  const pick = (f: (r: Reading) => number | undefined) => sorted.flatMap((r) => { const v = f(r); return v === undefined ? [] : [point(r, v)]; });
  const out: KindSeries[] = [];
  const bpSeries: Series[] = [
    { key: 'systolic', label: 'Upper (systolic)', points: pick((r) => r.bp?.systolic) },
    { key: 'diastolic', label: 'Lower (diastolic)', points: pick((r) => r.bp?.diastolic) },
  ];
  if (bpSeries[0].points.length) out.push({ kind: 'bp', title: 'Blood pressure', unit: 'mmHg', decimals: 0, series: bpSeries });
  const pulse = pick((r) => r.bp?.pulse);
  if (pulse.length) out.push({ kind: 'pulse', title: 'Pulse', unit: 'beats a minute', decimals: 0, series: [{ key: 'pulse', label: 'Pulse', points: pulse }] });
  const sugar = SUGAR_CONTEXTS.map((c) => ({ key: c.value, label: c.label, points: pick((r) => (r.sugar?.context === c.value ? r.sugar.value : undefined)) })).filter((s) => s.points.length);
  if (sugar.length) out.push({ kind: 'sugar', title: 'Blood sugar', unit: 'mg/dL', decimals: 0, series: sugar });
  const weight = pick((r) => r.weightKg);
  if (weight.length) out.push({ kind: 'weight', title: 'Weight', unit: 'kg', decimals: 1, series: [{ key: 'weight', label: 'Weight', points: weight }] });
  const temps = (['F', 'C'] as const).map((u) => ({ key: `temp-${u}`, label: `In °${u}`, points: pick((r) => (r.temperature?.unit === u ? r.temperature.value : undefined)) })).filter((s) => s.points.length);
  if (temps.length) out.push({ kind: 'temperature', title: 'Temperature', unit: temps.length === 1 ? `°${temps[0].key.slice(-1)}` : '°F or °C', decimals: 1, series: temps });
  return out;
}

export const fmt = (n: number, decimals: number) => (decimals ? n.toFixed(decimals).replace(/\.0+$/, '') : String(Math.round(n)));

/** 'from 118 to 164, average 138' — the range as recorded and the average, never a target. */
export function statsText(s: Stats, decimals: number): string {
  return s.min === s.max ? `${fmt(s.min, decimals)}${s.count > 1 ? ' each time' : ''}` : `from ${fmt(s.min, decimals)} to ${fmt(s.max, decimals)}, average ${fmt(s.average, decimals)}`;
}

/** The numbers of one reading, in a line: 'BP 138/86, pulse 72 · Sugar 118 mg/dL (fasting)'. */
export function readingParts(r: Reading): string[] {
  const parts: string[] = [];
  if (r.bp) parts.push(`BP ${r.bp.systolic}/${r.bp.diastolic} mmHg${r.bp.pulse !== undefined ? `, pulse ${r.bp.pulse}` : ''}`);
  if (r.sugar) parts.push(`Sugar ${r.sugar.value} mg/dL (${sugarContextLabel(r.sugar.context).toLowerCase()})`);
  if (r.weightKg !== undefined) parts.push(`Weight ${fmt(r.weightKg, 1)} kg`);
  if (r.temperature) parts.push(`Temperature ${fmt(r.temperature.value, 1)} °${r.temperature.unit}`);
  return parts;
}

// ---------- files and text ----------

const CSV_HEAD = ['Date', 'Time', 'Upper BP (systolic) mmHg', 'Lower BP (diastolic) mmHg', 'Pulse per minute', 'Sugar mg/dL', 'Sugar taken', 'Weight kg', 'Temperature', 'Temperature unit', 'Note'];

function cell(v: string | number | undefined): string {
  if (v === undefined) return '';
  let s = String(v);
  // A cell a spreadsheet would run as a formula is kept as text.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Oldest first, one row per reading, for a spreadsheet or the doctor. */
export function toCsv(readings: readonly Reading[]): string {
  const rows = [...readings].sort(byTime).map((r) => [
    dayOf(r), r.at.slice(11, 16), r.bp?.systolic, r.bp?.diastolic, r.bp?.pulse, r.sugar?.value,
    r.sugar ? sugarContextLabel(r.sugar.context) : undefined, r.weightKg, r.temperature?.value, r.temperature ? `°${r.temperature.unit}` : undefined, r.note,
  ].map(cell).join(','));
  return [CSV_HEAD.join(','), ...rows].join('\r\n') + '\r\n';
}

export const FILE_FORMAT = 'carevault-home-readings';

export function toJson(readings: readonly Reading[], now: Date = new Date()): string {
  return JSON.stringify({ format: FILE_FORMAT, version: 1, exportedAt: now.toISOString(), readings: [...readings].sort(byTime) }, null, 2);
}

/** The readings in a file made by Export, or null when it is not such a file. */
export function fromJson(text: string): Reading[] | null {
  try {
    const v: unknown = JSON.parse(text);
    const list = Array.isArray(v) ? v : v && typeof v === 'object' && (v as { format?: unknown }).format === FILE_FORMAT ? (v as { readings?: unknown }).readings : null;
    if (!Array.isArray(list)) return null;
    return list.map(parseReading).filter((r): r is Reading => r !== null);
  } catch {
    return null;
  }
}

const sameNumbers = (a: Reading, b: Reading) => a.at === b.at && JSON.stringify({ ...a, id: '' }) === JSON.stringify({ ...b, id: '' });

/** Adds the readings from a file; one already here (same id, or same time and numbers) is not added twice. */
export function mergeReadings(current: readonly Reading[], incoming: readonly Reading[]): { readings: Reading[]; added: number; skipped: number } {
  const out = [...current];
  let added = 0;
  for (const r of incoming) {
    if (out.some((x) => x.id === r.id || sameNumbers(x, r))) continue;
    out.push(r);
    added += 1;
  }
  return { readings: out.sort(byTime), added, skipped: incoming.length - added };
}

export const fileSlug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'person';
