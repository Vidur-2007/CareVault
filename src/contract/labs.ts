// Lab results: deterministic helpers shared by the core and the mock (like today.ts).
// They read what is printed and normalize names so the same test lines up across reports.
// Nothing here interprets a value: a reference range is kept as printed, and only a plain
// numeric range is parsed so the UI can say "outside the range printed on the report".
import type { ID, ISODate, LabDecision, LabQualifier, LabResult, LabResultInput } from './types';
import { ServiceError } from './types';

/** Common names of the same test, mapped to one key. Anything else gets a key from its own name. */
const SYNONYMS: [RegExp, string, string][] = [
  [/^(hba1c|hb a1c|a1c|glycated ha?emoglobin|glycosylated ha?emoglobin)$/, 'hba1c', 'HbA1c'],
  [/^(estimated average glucose|eag)$/, 'estimated_average_glucose', 'Estimated average glucose'],
  [/^(total cholesterol|cholesterol total|cholesterol|serum cholesterol)$/, 'total_cholesterol', 'Total cholesterol'],
  [/^(ldl|ldl cholesterol|ldl c|ldl-c|cholesterol ldl)$/, 'ldl_cholesterol', 'LDL cholesterol'],
  [/^(hdl|hdl cholesterol|hdl c|hdl-c|cholesterol hdl)$/, 'hdl_cholesterol', 'HDL cholesterol'],
  [/^(triglycerides?|tg)$/, 'triglycerides', 'Triglycerides'],
  [/^(tsh|thyroid stimulating hormone)$/, 'tsh', 'TSH'],
  [/^(free t4|ft4|t4 free)$/, 'free_t4', 'Free T4'],
  [/^(free t3|ft3|t3 free)$/, 'free_t3', 'Free T3'],
  [/^(creatinine|serum creatinine|s creatinine)$/, 'creatinine', 'Creatinine'],
  [/^(ha?emoglobin|hb|hgb)$/, 'haemoglobin', 'Haemoglobin'],
  [/^(fasting blood sugar|fbs|fasting glucose|fasting plasma glucose|fpg)$/, 'fasting_glucose', 'Fasting glucose'],
  [/^(post ?prandial blood sugar|ppbs|post ?prandial glucose)$/, 'postprandial_glucose', 'Post-meal glucose'],
  [/^(urea|blood urea|serum urea)$/, 'urea', 'Urea'],
  [/^(egfr|estimated gfr)$/, 'egfr', 'eGFR'],
  [/^(heart rate|pulse)$/, 'heart_rate', 'Heart rate'],
];

const clean = (name: string) => name.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').replace(/\s+/g, ' ').trim();

/** 'LDL Cholesterol', 'ldl-c' → 'ldl_cholesterol'. */
export function analyteKeyOf(name: string): string {
  const c = clean(name);
  const hit = SYNONYMS.find(([re]) => re.test(c));
  return hit ? hit[1] : c.replace(/[ -]+/g, '_');
}

/** The usual display name for a known test; otherwise the name as given, trimmed. */
export function analyteNameOf(name: string): string {
  const c = clean(name);
  const hit = SYNONYMS.find(([re]) => re.test(c));
  return hit ? hit[2] : name.trim().replace(/\s+/g, ' ');
}

/** 'Below 100 mg/dL' → high 100; 'Above 40' → low 40; '0.4 to 4.0 μIU/mL' or '0.4 - 4.0' → both. Anything else: neither. */
export function parseReference(text: string | null | undefined): { low: number | null; high: number | null } {
  if (!text) return { low: null, high: null };
  const t = text.trim().toLowerCase();
  const num = '(\\d+(?:\\.\\d+)?)';
  let m = new RegExp(`^(?:below|less than|under|up to|<=?)\\s*${num}`).exec(t);
  if (m) return { low: null, high: Number(m[1]) };
  m = new RegExp(`^(?:above|more than|over|at least|>=?)\\s*${num}`).exec(t);
  if (m) return { low: Number(m[1]), high: null };
  m = new RegExp(`^${num}\\s*(?:to|-|–)\\s*${num}`).exec(t);
  if (m) return { low: Number(m[1]), high: Number(m[2]) };
  return { low: null, high: null };
}

// Units as printed on lab reports. A unit is required: a bare number on a line is not a result.
const UNIT = '%|per minute|bpm|mmHg|fL|fl|pg|Pg|cumm|\\/(?:HPF|hpf|LPF|lpf|cumm|cmm|μL|µL|uL)|[A-Za-zμµ0-9^.]*[A-Za-zμµ]\\/[A-Za-zμµ0-9.²]+(?:\\/[0-9.]+\\s?m[²2])?|ms';
// A value as printed: '7.3', '12,000', or with Indian grouping '1,50,000'.
const VALUE = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{1,2}(?:,\\d{2})+,\\d{3}(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';

// A limit printed before the value: '>8.00', '< 0.01', '>=90', '≥ 90'.
const QUALIFIER = '(?:[<>]=?|≤|≥)';
const QUALIFIERS: readonly LabQualifier[] = ['<', '>', '≤', '≥'];

export const isLabQualifier = (q: unknown): q is LabQualifier => QUALIFIERS.includes(q as LabQualifier);

/** '>=' → '≥', '<=' → '≤'; '>' and '<' as they are. */
function qualifierOf(printed: string | undefined): LabQualifier | null {
  const q = printed?.replace(/\s/g, '');
  if (!q) return null;
  if (q === '>=') return '≥';
  if (q === '<=') return '≤';
  return isLabQualifier(q) ? q : null;
}

/**
 * A result as the user types it: '7.1', '7,1', '>8' or '< 0.01'. null when it is not a number.
 * The value of '>8' is 8, with the qualifier '>'.
 */
export function parseLabValue(text: string): { value: number; qualifier: LabQualifier | null } | null {
  const m = new RegExp(`^(${QUALIFIER})?\\s*(\\d+(?:[.,]\\d+)?|[.,]\\d+)$`).exec(text.trim());
  if (!m) return null;
  const value = Number(m[2].replace(',', '.'));
  return Number.isFinite(value) ? { value, qualifier: qualifierOf(m[1]) } : null;
}

/** '>8', '7.1': the value with its qualifier, as the report printed it. */
export function labValueText(value: number, qualifier: LabQualifier | null | undefined, format: (n: number) => string = String): string {
  return `${qualifier ?? ''}${format(value)}`;
}

/** Lines that hold a heading or a detail, never a result. */
const NOT_A_RESULT = /:|^(test|measurement|investigation)\b|\b(phone|page|road|street|date)\b/i;

// A high/low flag printed next to the value: 'H', 'L', 'HH', 'LL', 'High', 'Low', with or without
// asterisks ('L**'), a bare '*', or an arrow. The flag is dropped so the line reads like any other;
// the raw line keeps it, and the range printed on the report still says whether it is outside.
const FLAG = '(?:(?:HH|LL|H|L|High|Low)\\*{0,3}|\\*{1,3}|↑|↓)';
const FLAG_BEFORE_VALUE = new RegExp(`\\s${FLAG}\\s+(?=${QUALIFIER}?\\s*\\d)`);
const FLAG_AFTER_VALUE = new RegExp(`(\\d)(?:\\s*\\*{1,3}|\\s+${FLAG})(?=\\s)`);
const FLAG_AFTER_UNIT = new RegExp(`^${FLAG}(?:\\s+|$)`);

/** A sentence, not a test name: a note under a table ('… the order of 50% …'). */
function isSentence(name: string): boolean {
  return name.split(/\s+/).length > 8 || /\s\.\s|\.\s+[a-z]/.test(name) || /\b(?:the|is|are|was|were|between)\b/i.test(name);
}

export interface ReadLabLine extends LabResultInput {
  raw: string;
}

/**
 * Reads the result lines of a lab report's text: '<name> <number> <unit> [reference range]'.
 * Lines that do not have that shape are skipped. Deterministic: the same text gives the same
 * results, in the order printed.
 */
export function parseLabLines(text: string): ReadLabLine[] {
  const out: ReadLabLine[] = [];
  const line = new RegExp(`^([A-Za-z][A-Za-z0-9 ()/,.;-]*?(?:[A-Za-z0-9)]|(?<=[A-Z]\\.[A-Z])\\.))\\s*\\|?\\s+(?:(${QUALIFIER})\\s*)?(${VALUE})\\s*(${UNIT})(?=\\s|\\||$)\\s*\\|?\\s*(.*)$`);
  for (const rawLine of text.split(/\r?\n/)) {
    const raw = rawLine.replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (!raw || NOT_A_RESULT.test(raw)) continue;
    const m = line.exec(raw.replace(FLAG_BEFORE_VALUE, ' ').replace(FLAG_AFTER_VALUE, '$1'));
    if (!m) continue;
    const [, name, qualifier, value, unit, rest] = m;
    if (isSentence(name)) continue;
    const referenceText = rest.replace(FLAG_AFTER_UNIT, '').trim() || null;
    out.push({ analyte: analyteNameOf(name), value: Number(value.replace(/,/g, '')), qualifier: qualifierOf(qualifier), unit: unit.trim(), referenceText, raw });
  }
  return out;
}

// ---------- rules shared by the core and the mock ----------


const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A typed result, checked and normalized. Throws a ServiceError the UI can show. */
export function labFromInput(
  input: LabResultInput,
  ids: { id: ID; profileId: ID; documentId: ID | null; takenOn: ISODate | null },
  now: string,
): LabResult {
  const analyte = input.analyte.trim().replace(/\s+/g, ' ');
  if (!analyte) throw new ServiceError('unknown', 'Please enter the name of the test.');
  if (!Number.isFinite(input.value)) throw new ServiceError('unknown', 'Please enter the result as a number.');
  const unit = input.unit.trim();
  if (!unit) throw new ServiceError('unknown', 'Please enter the unit, as printed on the report.');
  if (ids.takenOn !== null && !ISO_DATE.test(ids.takenOn)) throw new ServiceError('unknown', 'Please enter a valid date.');
  const qualifier = input.qualifier ?? null;
  if (qualifier !== null && !isLabQualifier(qualifier)) throw new ServiceError('unknown', 'Please enter the result as a number, with > or < before it if the report prints one.');
  const referenceText = input.referenceText?.trim() || null;
  const range = parseReference(referenceText);
  return {
    id: ids.id, profileId: ids.profileId, documentId: ids.documentId,
    analyte: analyteNameOf(analyte), analyteKey: analyteKeyOf(analyte), value: input.value, qualifier, unit,
    referenceText, referenceLow: range.low, referenceHigh: range.high, takenOn: ids.takenOn,
    raw: null, status: 'checked', source: 'user', createdAt: now, updatedAt: now,
  };
}

/**
 * The results of one document after reading it again: results the user checked, corrected or
 * typed are kept as they are; earlier unchecked results are replaced by what is read now, except
 * for a test the user has already answered.
 */
export function mergeReadResults(
  existing: readonly LabResult[],
  read: readonly ReadLabLine[],
  ids: { profileId: ID; documentId: ID; takenOn: ISODate | null; newId: () => ID },
  now: string,
): { keep: LabResult[]; add: LabResult[]; remove: ID[] } {
  const keep = existing.filter((r) => r.status !== 'read');
  const answered = new Set(keep.map((r) => r.analyteKey));
  const remove = existing.filter((r) => r.status === 'read').map((r) => r.id);
  const add: LabResult[] = [];
  for (const line of read) {
    const key = analyteKeyOf(line.analyte);
    if (answered.has(key)) continue;
    answered.add(key);
    const range = parseReference(line.referenceText ?? null);
    add.push({
      id: ids.newId(), profileId: ids.profileId, documentId: ids.documentId,
      analyte: analyteNameOf(line.analyte), analyteKey: key, value: line.value, qualifier: line.qualifier ?? null, unit: line.unit,
      referenceText: line.referenceText ?? null, referenceLow: range.low, referenceHigh: range.high,
      takenOn: ids.takenOn, raw: line.raw, status: 'read', source: 'pdf_text', createdAt: now, updatedAt: now,
    });
  }
  return { keep, add, remove };
}

/** Applies one check decision. Returns the updated result, or null when it is removed. */
export function applyLabDecision(result: LabResult, decision: LabDecision, now: string): LabResult | null {
  if (decision.action === 'remove') return null;
  if (decision.action === 'confirm') return result.status === 'read' ? { ...result, status: 'checked', updatedAt: now } : result;
  if (decision.value === undefined || !Number.isFinite(decision.value)) {
    throw new ServiceError('unknown', 'Please enter the correct result as a number.');
  }
  const qualifier = decision.qualifier ?? null;
  if (qualifier !== null && !isLabQualifier(qualifier)) throw new ServiceError('unknown', 'Please enter the correct result as a number.');
  const unit = decision.unit?.trim() || result.unit;
  return { ...result, value: decision.value, qualifier, unit, status: 'corrected', updatedAt: now };
}

/** Newest first; undated results last; by test name within a day. */
export function labOrder(a: LabResult, b: LabResult): number {
  if (a.takenOn !== b.takenOn) {
    if (a.takenOn === null) return 1;
    if (b.takenOn === null) return -1;
    return b.takenOn.localeCompare(a.takenOn);
  }
  return a.analyte.localeCompare(b.analyte);
}
