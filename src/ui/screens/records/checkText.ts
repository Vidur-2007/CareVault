// Pure helpers for "Add a record" (UI spec 4.4) and "Check the values" (4.6). Unit-tested.
//
// Field values follow contract request v2-1 (proposed): strength is a decimal with no unit, unit is a
// DoseUnit, frequency is doses per day, document_date is YYYY-MM-DD, names are text.
import type {
  CriticalField, DocumentKind, DoseUnit, ExtractedLine, FieldDecision, FieldEvidence, FieldStatus, ISODate, Prescriber,
} from '../../../contract/types';
import { checkedValue, isReviewed } from '../../../contract/review';
import { formatDate } from '../../lib/format';

export const FIELD_LABEL: Record<CriticalField, string> = {
  medicine_name: 'Medicine name',
  ingredient: 'Active ingredient',
  strength: 'Strength',
  unit: 'Unit',
  frequency: 'Doses a day',
  instruction: 'Instructions',
  document_date: 'Date on the document',
  patient_name: 'Patient name',
};

export const DOSE_UNITS: DoseUnit[] = ['mg', 'mcg', 'g', 'ml', 'IU'];

/** An answer given on screen, not sent yet. */
export interface Decision { action: FieldDecision['action']; value?: string }
export type Decisions = Record<string, Decision>;

const WAITING: FieldStatus[] = ['needs_verification', 'extracted'];
/** Nobody has compared this value with the paper yet. */
export const isWaiting = (e: Pick<FieldEvidence, 'status'>) => WAITING.includes(e.status);

/** The record needs the check step: a value is flagged, or a medicine on it was not compared with the paper. */
export const needsCheck = (fields: FieldEvidence[]) => fields.some((e) => e.status === 'needs_verification' || (e.lineIndex !== null && isWaiting(e)));

/** Fields to show, grouped by medicine line (document-level fields first). */
export function groupFields(fields: FieldEvidence[]): { lineIndex: number | null; fields: FieldEvidence[] }[] {
  const keys = [...new Set(fields.map((e) => e.lineIndex))].sort((a, b) => (a === null ? -1 : b === null ? 1 : a - b));
  return keys.map((lineIndex) => ({ lineIndex, fields: fields.filter((e) => e.lineIndex === lineIndex) }));
}

/** The value as it stands: the answer on screen, or what was read. Null when it is not known. */
export function valueNow(e: FieldEvidence | undefined, decisions: Decisions = {}): string | null {
  if (!e) return null;
  const d = decisions[e.id];
  return d?.action === 'correct' ? d.value ?? null : d?.action === 'leave_unknown' ? null : e.value;
}

// ---------- checked, unknown, not checked yet ----------

/** What was kept as unknown on a medicine, as it is counted. */
export type UnknownWhat = 'strength' | 'name' | 'frequency' | 'other';

/**
 * Where one medicine stands. A value kept as unknown has an answer, but it is not checked: the
 * medicine stays unverified and off the list (only an ingredient may be left unknown, see isReviewed).
 */
export type LineCheck = { state: 'checked' } | { state: 'unknown'; what: UnknownWhat } | { state: 'waiting' };

const UNKNOWN_OF: Partial<Record<CriticalField, UnknownWhat>> = { strength: 'strength', unit: 'strength', medicine_name: 'name', frequency: 'frequency' };

export const UNKNOWN_TEXT: Record<UnknownWhat, { one: string; many: string; pill: string }> = {
  strength: { one: 'strength unknown', many: 'strengths unknown', pill: 'Strength unknown' },
  name: { one: 'name unknown', many: 'names unknown', pill: 'Name unknown' },
  frequency: { one: 'with how often unknown', many: 'with how often unknown', pill: 'How often unknown' },
  other: { one: 'kept as unknown', many: 'kept as unknown', pill: 'Kept as unknown' },
};

/** The status a value has with the answer on screen applied. */
function statusNow(e: FieldEvidence, decisions: Decisions): FieldStatus {
  const d = decisions[e.id];
  if (!d) return e.status;
  return d.action === 'confirm' ? 'user_confirmed' : d.action === 'correct' ? 'user_corrected' : 'unknown';
}

/** One medicine's fields, with the answers on screen. Matches lineReviewed once they are saved. */
export function lineCheck(fields: FieldEvidence[], decisions: Decisions = {}): LineCheck {
  const now = fields.map((e) => ({ field: e.field, status: statusNow(e, decisions) }));
  if (now.length === 0 || now.some(isWaiting)) return { state: 'waiting' };
  const unknown = [...new Set(now.filter((e) => !isReviewed(e)).map((e) => UNKNOWN_OF[e.field] ?? 'other'))];
  if (unknown.length === 0) return { state: 'checked' };
  return { state: 'unknown', what: unknown.length === 1 ? unknown[0] : 'other' };
}

export interface CheckCount { kind: LineCheck['state']; label: string }

/** "3 checked", "1 strength unknown", "1 not checked yet": a value kept as unknown is never counted as checked. */
export function checkCounts(lines: readonly LineCheck[]): CheckCount[] {
  const out: CheckCount[] = [];
  const checked = lines.filter((l) => l.state === 'checked').length;
  if (checked) out.push({ kind: 'checked', label: `${checked} checked` });
  for (const what of Object.keys(UNKNOWN_TEXT) as UnknownWhat[]) {
    const n = lines.filter((l) => l.state === 'unknown' && l.what === what).length;
    if (n) out.push({ kind: 'unknown', label: `${n} ${n === 1 ? UNKNOWN_TEXT[what].one : UNKNOWN_TEXT[what].many}` });
  }
  const waiting = lines.filter((l) => l.state === 'waiting').length;
  if (waiting) out.push({ kind: 'waiting', label: `${waiting} not checked yet` });
  return out;
}

/** Each medicine line of the saved fields. A line with no values to check is left out, as before. */
export function lineChecks(lines: readonly Pick<ExtractedLine, 'lineIndex'>[], fields: FieldEvidence[]): Map<number, LineCheck> {
  return new Map(lines.flatMap((l) => {
    const mine = fields.filter((e) => e.lineIndex === l.lineIndex);
    return mine.length ? [[l.lineIndex, lineCheck(mine)] as const] : [];
  }));
}

// ---------- the rows of a card ----------

export interface CheckRow {
  key: string;
  kind: 'name' | 'ingredient' | 'schedule' | 'date' | 'patient';
  label: string;
  fields: FieldEvidence[];
}

const pick = (fields: FieldEvidence[], field: CriticalField) => fields.find((e) => e.field === field);

/** One row per thing a person would compare: the name, what it contains (strength and unit together), how it is taken. */
export function checkRows(fields: FieldEvidence[]): CheckRow[] {
  const rows: CheckRow[] = [];
  const add = (key: string, kind: CheckRow['kind'], label: string, wanted: CriticalField[], from = fields) => {
    const mine = wanted.map((f) => pick(from, f)).filter((e): e is FieldEvidence => e !== undefined);
    if (mine.length > 0) rows.push({ key, kind, label, fields: mine });
  };
  add('date', 'date', 'Date on the document', ['document_date']);
  add('patient', 'patient', 'Patient name', ['patient_name']);
  add('name', 'name', 'Name', ['medicine_name']);
  const contents = fields.filter((e) => e.field === 'ingredient' || e.field === 'strength' || e.field === 'unit');
  const indexes = [...new Set(contents.map((e) => e.ingredientIndex))].sort((a, b) => (a ?? -1) - (b ?? -1));
  for (const index of indexes) {
    const mine = contents.filter((e) => e.ingredientIndex === index);
    const label = mine.some((e) => e.field === 'ingredient') ? 'Contains' : 'Strength';
    add(`content-${index ?? 'line'}`, 'ingredient', indexes.length > 1 ? `${label} (${indexes.indexOf(index) + 1} of ${indexes.length})` : label, ['ingredient', 'strength', 'unit'], mine);
  }
  add('schedule', 'schedule', 'How it is taken', ['frequency', 'instruction']);
  return rows;
}

const perDay = (n: string) => (n === '1' ? 'once a day' : n === '2' ? 'twice a day' : `${n} times a day`);
const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, '') === b.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The row in words: "aspirin 75 mg", "1 tablet, morning (once a day)", "aspirin, strength not clear". */
export function rowText(row: CheckRow, decisions: Decisions): string {
  const now = (field: CriticalField) => valueNow(pick(row.fields, field), decisions);
  switch (row.kind) {
    case 'date': {
      const date = now('document_date');
      return date ? formatDate(date) : 'Not clear';
    }
    case 'patient': return now('patient_name') ?? 'Not clear';
    case 'name': return now('medicine_name') ?? 'Not clear';
    case 'ingredient': {
      const strength = now('strength');
      const amount = strength ? `${strength} ${now('unit') ?? '(unit not clear)'}` : pick(row.fields, 'strength') ? 'strength not clear' : null;
      const ingredient = pick(row.fields, 'ingredient') ? now('ingredient') ?? 'ingredient not known' : null;
      return [ingredient, amount].filter(Boolean).join(strength && ingredient ? ' ' : ', ').replace(/^./, (c) => c.toUpperCase());
    }
    default: {
      const instruction = now('instruction');
      const often = now('frequency');
      if (instruction && often) return `${instruction} (${perDay(often)})`;
      return instruction ?? (often ? perDay(often) : 'Not clear');
    }
  }
}

/** The literal text on the paper, when it says more than the row does. */
export function rowPrinted(row: CheckRow): string | null {
  const source = row.kind === 'ingredient' ? pick(row.fields, 'strength') : row.kind === 'schedule' ? pick(row.fields, 'frequency') ?? pick(row.fields, 'instruction') : row.fields[0];
  if (!source?.raw) return null;
  const shown = row.kind === 'ingredient' ? `${source.value ?? ''}${pick(row.fields, 'unit')?.value ?? ''}` : source.value ?? '';
  return same(source.raw, shown) || same(source.raw, source.value ?? '') ? null : source.raw;
}

/**
 * The answers one edited row gives. A value left as it was is confirmed by the edit: it was on
 * screen, beside the original, when the row was accepted.
 */
export function editRow(row: CheckRow, draft: Record<string, string>, today: ISODate): { decisions: Decisions } | { error: { id: string; message: string } } {
  const decisions: Decisions = {};
  for (const e of row.fields) {
    const typed = (draft[e.id] ?? '').trim();
    if (!typed) {
      if (e.field === 'ingredient') {
        decisions[e.id] = { action: 'leave_unknown' };
        continue;
      }
      // "Alternate days" has no number a day: its own words are what is confirmed.
      if (e.field === 'frequency' && e.value === null && e.raw) {
        decisions[e.id] = { action: 'confirm' };
        continue;
      }
      return { error: { id: e.id, message: e.value === null ? 'Type it from the paper, or cancel and choose Keep as unknown.' : 'Type it from the paper, or cancel.' } };
    }
    if (typed === e.value) {
      decisions[e.id] = { action: 'confirm' };
      continue;
    }
    const parsed = parseCorrection(e.field, typed, today);
    if ('error' in parsed) return { error: { id: e.id, message: parsed.error } };
    decisions[e.id] = { action: 'correct', value: parsed.value };
  }
  return { decisions };
}

/** "Aspirin 75 mg" from the line's name, with a corrected strength in place of the unclear one. */
export function lineTitle(lineIndex: number | null, fields: FieldEvidence[], decisions: Decisions = {}): string {
  if (lineIndex === null) return 'The document';
  const mine = fields.filter((e) => e.lineIndex === lineIndex);
  const name = valueNow(pick(mine, 'medicine_name'), decisions) ?? pick(mine, 'medicine_name')?.raw;
  if (!name) return `Medicine ${lineIndex + 1}`;
  const strength = pick(mine, 'strength');
  const value = valueNow(strength, decisions);
  return strength?.raw && value && name.includes(strength.raw) ? name.replace(strength.raw, `${value} ${valueNow(pick(mine, 'unit'), decisions) ?? 'mg'}`) : name;
}

/** Checks a typed correction with the rules of the contract; returns the value to send, or an error. */
export function parseCorrection(field: CriticalField, input: string, today: ISODate): { value: string } | { error: string } {
  const typed = field === 'strength' || field === 'frequency' ? input.replace(',', '.') : input;
  try {
    const value = checkedValue(field, typed, today);
    return { value: field === 'ingredient' ? value.toLowerCase() : value };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

const HUMAN: FieldStatus[] = ['user_confirmed', 'user_corrected'];

/**
 * The lines with the user's checks applied, for prescriptions.save and routine.add. A corrected
 * strength also replaces the strength as read in the product name ("Aspirin 7? mg" → "Aspirin 75 mg").
 */
export function linesWithChecks(lines: ExtractedLine[], fields: FieldEvidence[]): ExtractedLine[] {
  return lines.map((line) => {
    const out: ExtractedLine = structuredClone(line);
    for (const e of fields) {
      if (e.lineIndex !== line.lineIndex || !HUMAN.includes(e.status) || e.value === null) continue;
      const ing = out.ingredients[e.ingredientIndex ?? 0];
      switch (e.field) {
        case 'medicine_name': out.productName = e.value; break;
        case 'ingredient': if (ing) ing.name = e.value.toLowerCase(); break;
        case 'unit': if (ing && DOSE_UNITS.includes(e.value as DoseUnit)) ing.unit = e.value as DoseUnit; break;
        case 'strength': {
          const n = Number(e.value);
          if (ing && Number.isFinite(n)) ing.strength = n;
          break;
        }
        case 'frequency': { const n = Number(e.value); if (Number.isFinite(n)) out.dosesPerDay = n; break; }
        case 'instruction': out.instruction = e.value; break;
        default: break;
      }
    }
    // The strength as read inside the name follows the correction.
    const strength = fields.find((e) => e.lineIndex === line.lineIndex && e.field === 'strength' && e.status === 'user_corrected');
    const ing = out.ingredients[strength?.ingredientIndex ?? 0];
    if (strength?.raw && ing && out.productName.includes(strength.raw)) {
      out.productName = out.productName.replace(strength.raw, `${ing.strength} ${ing.unit}`);
    }
    const unknown = new Set(fields.filter((e) => e.lineIndex === line.lineIndex && e.field === 'ingredient' && e.status === 'unknown').map((e) => e.ingredientIndex));
    out.ingredients = out.ingredients.filter((_, i) => !unknown.has(i));
    if (strength) out.warnings = out.warnings.filter((w) => !w.startsWith('Strength'));
    return out;
  });
}

const key = (e: Pick<FieldEvidence, 'field' | 'lineIndex' | 'ingredientIndex'>) => `${e.field}:${e.lineIndex}:${e.ingredientIndex}`;

/**
 * "Retake the photo, keeping all decisions": the earlier record's decisions, applied to the same
 * fields of the new photo. A typed correction and "Leave unknown" carry over as they were. "It is
 * right" carries over only when the new photo reads the same value; otherwise that field is
 * checked again, because the value on screen is new. Nothing about a medicine carries over to a
 * line with another name: its position alone does not say it is the same medicine.
 */
export function carryDecisions(earlier: FieldEvidence[], fresh: FieldEvidence[]): FieldDecision[] {
  const byKey = new Map(earlier.map((e) => [key(e), e]));
  const lines = (fields: FieldEvidence[]) => new Set(fields.map((e) => e.lineIndex).filter((i) => i !== null));
  const single = lines(earlier).size === 1 && lines(fresh).size === 1;
  const sameMedicine = (lineIndex: number) => {
    const [a, b] = [earlier, fresh].map((all) => all.find((e) => e.lineIndex === lineIndex && e.field === 'medicine_name'));
    return single || (!!a?.raw && !!b?.raw && same(a.raw, b.raw));
  };
  const out: FieldDecision[] = [];
  for (const e of fresh) {
    if (!isWaiting(e)) continue;
    const old = byKey.get(key(e));
    if (!old || (e.lineIndex !== null && !sameMedicine(e.lineIndex))) continue;
    if (old.status === 'user_corrected' && old.value !== null) out.push({ evidenceId: e.id, action: 'correct', value: old.value });
    else if (old.status === 'unknown') out.push({ evidenceId: e.id, action: 'leave_unknown' });
    else if (old.status === 'user_confirmed' && old.value !== null && old.value === e.value) out.push({ evidenceId: e.id, action: 'confirm' });
  }
  return out;
}

/** The reader names pack photos (contract request UI v2-3); the UI no longer guesses. */
export const isPack = (kind: DocumentKind, lines: ExtractedLine[]) => kind === 'medicine_pack' && lines.length === 1;

const nameWords = (name: string) => name.toLowerCase().replace(/^dr\.?\s+/, '').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);

/** Matches a name read on a document ("Dr. K. Rao", "Kavita Rao") to the profile's doctors by surname. */
export function matchPrescriber(readName: string | null, prescribers: Prescriber[]): Prescriber | null {
  if (!readName) return null;
  const words = nameWords(readName);
  if (words.length === 0) return null;
  const candidates = prescribers.filter((p) => nameWords(p.name).at(-1) === words.at(-1));
  if (candidates.length === 1) return candidates[0];
  return candidates.find((p) => nameWords(p.name).join(' ') === words.join(' ')) ?? null;
}
