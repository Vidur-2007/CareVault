// Text helpers the v2 reader builds on (src/core/v2/reading/parse.ts): strengths, ingredients,
// forms, doses, dates, the prescriber and the document type. Deterministic: regular
// expressions and the drug reference only. They report what is printed and never guess.
import type { DoseUnit, Ingredient, ISODate, MedicineForm } from '../../contract/types';
import { normalizeIngredientName } from '../rules/normalize';
import { parseLabLines } from '../../contract/labs';

/** The document types the text alone can tell apart. */
export type DocumentType = 'prescription' | 'lab_report' | 'test' | 'discharge_summary' | 'other';


// ---------- strengths ----------

const UNIT_WORDS: Record<string, DoseUnit> = {
  mcg: 'mcg', 'µg': 'mcg', 'μg': 'mcg', ug: 'mcg',
  mg: 'mg', g: 'g', gm: 'g',
  ml: 'ml',
  iu: 'IU', 'i.u': 'IU', 'i.u.': 'IU',
};

// A unit followed by '/' is a concentration or a lab value ('180 mg/dL'), not a strength.
const STRENGTH = /(\d+(?:\.\d+)?)\s?(mcg|µg|μg|ug|mg|gm|g|ml|i\.u\.?|iu)(?![a-z/])/gi;

interface Strength {
  value: number;
  unit: DoseUnit;
  start: number;
  end: number;
}

export function findStrengths(text: string): Strength[] {
  return [...text.matchAll(STRENGTH)].map((m) => ({
    value: Number(m[1]),
    unit: UNIT_WORDS[m[2].toLowerCase()],
    start: m.index,
    end: m.index + m[0].length,
  }));
}

// ---------- ingredients ----------

const NAME_STOP = new Set([
  'contains', 'contain', 'containing', 'composition', 'each', 'tablet', 'tablets', 'capsule', 'capsules',
  'uncoated', 'coated', 'film', 'enteric', 'and', 'to', 'of', 'as', 'eq', 'equivalent', 'with', 'per',
  'tab', 'cap', 'syp', 'syr', 'inj', 'rx', 'the', 'hard', 'gelatin', 'sustained', 'release', 'is',
  'take', 'give', 'dose', 'dosage', 'net', 'content', 'contents', 'store', 'below', 'upto', 'about',
]);
const FORM_WORDS = new Set(['tablet', 'tablets', 'capsule', 'capsules', 'suspension', 'syrup']);
const PHARMACOPOEIA = /^(i\.?p\.?|b\.?p\.?|u\.?s\.?p\.?|ph\.?|eur\.?)$/i;

/** The words just before a strength, back to the nearest punctuation or filler word. */
function nameBefore(text: string): string {
  const segment = text.split(/[:;,+()]|\d+(?:\.\d+)?\s?(?:mcg|mg|gm|g|ml|iu)\b/i).pop() ?? '';
  const words = segment.trim().split(/\s+/).filter(Boolean);
  const name: string[] = [];
  for (let i = words.length - 1; i >= 0 && name.length < 4; i -= 1) {
    const word = words[i].replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.]+$/g, '');
    if (!word || PHARMACOPOEIA.test(word)) {
      if (name.length === 0) continue;
      break;
    }
    const lower = word.toLowerCase().replace(/\.$/, '');
    // A stray letter between the name and the strength is OCR debris: 'Ibuprofen |.P. 400 mg'
    // reads as 'P.' once the bar is dropped.
    if (name.length === 0 && /^[a-z]$/.test(lower)) continue;
    // 'Paracetamol Tablets IP 650 mg': the form sits between the name and the strength.
    if (name.length === 0 && FORM_WORDS.has(lower)) continue;
    if (NAME_STOP.has(lower) || /^\d/.test(word)) break;
    name.unshift(word);
  }
  return name.join(' ');
}

/** Every 'name strength unit' in a piece of text: 'Paracetamol IP 650 mg' and so on. */
export function findIngredients(text: string): Ingredient[] {
  const found: Ingredient[] = [];
  let from = 0;
  for (const strength of findStrengths(text)) {
    const name = normalizeIngredientName(nameBefore(text.slice(from, strength.start)));
    from = strength.end;
    if (!name || !/[a-z]{3}/.test(name)) continue;
    if (!found.some((i) => i.name === name)) found.push({ name, strength: strength.value, unit: strength.unit });
  }
  return found;
}

// ---------- form and dose ----------

export function findForm(text: string): MedicineForm | null {
  if (/\b(tab|tabs|tablet|tablets)\b\.?/i.test(text)) return 'tablet';
  if (/\b(cap|caps|capsule|capsules)\b\.?/i.test(text)) return 'capsule';
  if (/\b(syp|syr|syrup|suspension|oral solution)\b\.?/i.test(text)) return 'syrup';
  return null;
}

const TIMES = ['morning', 'afternoon', 'night'];
const FREQUENCY_WORDS: [RegExp, number, string][] = [
  [/\b(once (a|per) day|once daily|od|o\.d\.?|qd)\b/i, 1, 'once a day'],
  [/\b(twice (a|per) day|twice daily|two times a day|bd|b\.d\.?|bid)\b/i, 2, 'twice a day'],
  [/\b(three times (a|per) day|thrice (a|per) day|thrice daily|tds|t\.d\.s\.?|tid)\b/i, 3, 'three times a day'],
  [/\b(four times (a|per) day|qid|q\.i\.d\.?|qds)\b/i, 4, 'four times a day'],
  [/\b(at bedtime|at night|hs|h\.s\.?)\b/i, 1, 'night'],
];
const MEAL_WORDS: [RegExp, string][] = [
  [/\bbefore breakfast\b/i, 'before breakfast'],
  [/\b(before (food|meals?)|a\.?c\.?)\b/i, 'before food'],
  [/\b(after (food|meals?)|p\.?c\.?)\b/i, 'after food'],
];

export interface Dose {
  dosesPerDay: number | null;
  /** Words for the instruction, without the form: 'morning', 'twice a day', '½ morning, ½ night'. */
  when: string;
  /** The schedule as printed, or null when none was found. */
  raw: string | null;
  /** A schedule was printed that is not a plain number a day ("alternate days"): its wording is kept. */
  unclear: boolean;
}

// One slot of 'morning-afternoon-night': 1, 0.5, ½, 1½, 1/2.
const SLOT = '(?:\\d\\/\\d|\\d?[½¼¾]|\\d(?:\\.\\d+)?)';
const SLOTS = new RegExp(`(?<![\\d/.½¼¾-])${SLOT}(?:\\s?-\\s?${SLOT}){2,}(?![\\d/½¼¾-])`);
// A schedule that a number a day would misstate.
const OTHER_SCHEDULE =
  /\b(?:(?:on\s+)?alternate\s+days?|every\s+other\s+day|(?:once|twice|thrice)\s+(?:(?:a|per|in\s+a)\s+)?(?:week|month|weekly|monthly)|weekly|monthly|sos|prn|(?:as|when(?:ever)?|if)\s+(?:needed|required)|every\s+\d+\s*(?:hours?|hrs?|days?)|q\d+h|stat)\b/i;
const GLYPH: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75 };

/** '1/2' → 0.5, '1½' → 1.5. Null when it is not an amount a tablet is taken in. */
function slotAmount(slot: string): number | null {
  const fraction = slot.match(/^(\d)\/(\d)$/);
  if (fraction) {
    const [top, bottom] = [Number(fraction[1]), Number(fraction[2])];
    return top < bottom && [2, 4].includes(bottom) ? top / bottom : null;
  }
  const glyph = slot.match(/^(\d?)([½¼¾])$/);
  return glyph ? Number(glyph[1] || 0) + GLYPH[glyph[2]] : Number(slot);
}

/** 0.5 → '½', 1.5 → '1½', 2 → '2'. */
export function amountText(n: number): string {
  const glyph = Object.entries(GLYPH).find(([, v]) => v === n % 1)?.[0];
  return glyph ? `${Math.floor(n) || ''}${glyph}` : String(n);
}

/** '1-0-1', 'BD', 'twice a day' and the like. Null per day when nothing is stated. */
export function findDose(text: string): Dose {
  const meal = MEAL_WORDS.find(([pattern]) => pattern.test(text))?.[1];
  const withMeal = (when: string) => [when, meal].filter(Boolean).join(', ');

  const slots = text.match(SLOTS);
  const word = FREQUENCY_WORDS.find(([pattern]) => pattern.test(text));
  const other = text.match(OTHER_SCHEDULE);
  const printed = [slots, word ? text.match(word[0]) : null, other].filter((m): m is RegExpMatchArray => m !== null);
  // Everything that was printed about the schedule, from its first word to its last.
  const raw = printed.length === 0 ? null
    : text.slice(Math.min(...printed.map((m) => m.index!)), Math.max(...printed.map((m) => m.index! + m[0].length))).trim();
  const amounts = slots ? slots[0].split('-').map((s) => slotAmount(s.trim())) : [];
  // '1 1/2-0-1' would read as a half: the number before it belongs to it.
  const cut = slots !== null && /^\d\//.test(slots[0]) && /\d\s+$/.test(text.slice(0, slots.index));
  if (other || cut || (slots && (amounts.length !== 3 || amounts.includes(null)))) {
    return { dosesPerDay: null, when: withMeal(raw!), raw, unclear: true };
  }

  if (slots) {
    const counts = amounts as number[];
    const total = counts.reduce((sum, n) => sum + n, 0);
    const taken = counts.map((n, i) => ({ n, time: TIMES[i] })).filter((slot) => slot.n > 0);
    let when: string;
    if (taken.length === 0) when = '';
    else if (taken.length === 1 && taken[0].n === 1) when = taken[0].time;
    else if (taken.length > 1 && taken.every((slot) => slot.n === 1)) when = taken.length === 2 ? 'twice a day' : 'three times a day';
    else when = taken.map((slot) => `${amountText(slot.n)} ${slot.time}`).join(', ');
    return { dosesPerDay: total > 0 ? total : null, when: withMeal(when), raw: slots[0].trim(), unclear: false };
  }

  if (word) return { dosesPerDay: word[1], when: withMeal(word[2]), raw, unclear: false };
  return { dosesPerDay: null, when: withMeal(''), raw: null, unclear: false };
}

// ---------- header fields ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(year: number, month: number, day: number): ISODate | null {
  if (year < 100) year += 2000;
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The first date on one line, or null. */
function dateOnLine(line: string): ISODate | null {
  let m = line.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) {
    const date = iso(Number(m[1]), Number(m[2]), Number(m[3]));
    if (date) return date;
  }
  // Both separators the same, and no decimal after it: '5.1-14.1' is a range, not 5 Jan 2014.
  m = line.match(/(?<![\d.])(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?![\d]|\.\d)/);
  if (m) {
    const date = iso(Number(m[4]), Number(m[3]), Number(m[1]));
    if (date) return date;
  }
  // '28 Oct 2026', '03-Dec-2026', '08/Jul/2026'.
  m = line.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s/-]+([A-Za-z]{3,9})\.?,?[\s/-]+(\d{4})\b/);
  if (m) {
    const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    const date = iso(Number(m[3]), month, Number(m[1]));
    if (date) return date;
  }
  m = line.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(\d{4})\b/);
  if (m) {
    const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    const date = iso(Number(m[3]), month, Number(m[2]));
    if (date) return date;
  }
  return null;
}

const NOT_A_DOCUMENT_DATE_LINE = /\b(mfg|mfd|manufactur|exp|expiry|use before|best before|batch|dob|date of birth|born)\b/i;

/**
 * The date of the document. Numeric dates are read day first (the Indian convention).
 * A discharge summary is dated by its discharge, not its admission. Manufacturing, expiry and
 * birth dates are skipped, and so are result lines, whose ranges can look like dates.
 */
export function findDate(text: string): ISODate | null {
  const lines = text.split(/\r?\n/).filter((line) => !NOT_A_DOCUMENT_DATE_LINE.test(line) && parseLabLines(line).length === 0);
  for (const line of lines) {
    const at = line.search(/\bdischarg(?:ed|e)\b/i);
    const date = at >= 0 ? dateOnLine(line.slice(at)) : null;
    if (date) return date;
  }
  for (const line of lines) {
    const date = dateOnLine(line);
    if (date) return date;
  }
  return null;
}

/** 'Dr. Kavita Rao'. Stops at the end of the line and at qualifications. */
export function findPrescriber(text: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    if (/\b(ref(erred|\.)? by|referring)\b/i.test(line) && !/\bDr\b/.test(line)) continue;
    const m = line.match(/\bDr\.?\s+((?:[A-Z][A-Za-z'.]*\s?){1,4})/);
    if (!m) continue;
    const words: string[] = [];
    for (const word of m[1].trim().split(/\s+/)) {
      // Qualifications and labels printed after the name end it.
      if (/^(MBBS|MD|DM|MS|DNB|FRCP|MRCP|Date|Reg|Consultant|Patient|Age|Ref)\b/i.test(word) || words.length === 3) break;
      words.push(word);
    }
    const name = words.join(' ').replace(/[.,]+$/, '');
    if (name) return `Dr. ${name}`;
  }
  return null;
}

export function findDocumentType(text: string): DocumentType {
  const t = text.toLowerCase();
  if (/\bdischarge summary\b/.test(t)) return 'discharge_summary';
  const reportWords = /\b(lab(oratory)? report|test report|pathology|reference (range|interval)|specimen|sample collected|lipid profile|hba1c|haemoglobin|hemoglobin|blood (sugar|glucose)|cbc|thyroid profile|creatinine)\b/;
  const testWords = /\b(ecg|electrocardiogram|echocardiogra\w+|x-?ray|ultrasound|usg|ct scan|mri|radiology|impression)\b/;
  const rxWords = /(\brx\b|℞|\bprescription\b|\b\d\s?-\s?\d\s?-\s?\d\b|(?:½|1\/2)\s?-|\b(tab|cap|syp)\.)/;
  if (rxWords.test(t)) return 'prescription';
  if (testWords.test(t) && !reportWords.test(t)) return 'test';
  if (reportWords.test(t)) return 'lab_report';
  if (testWords.test(t)) return 'test';
  return 'other';
}

// ---------- lines ----------

/**
 * Undoes the commonest OCR confusion before parsing: a capital I or a lowercase l read as
 * a vertical bar ('|.P.' for 'I.P.'). A bar has no meaning on a pack or a prescription.
 */
export function cleanOcrText(text: string): string {
  return text.replace(/\|/g, 'I');
}
