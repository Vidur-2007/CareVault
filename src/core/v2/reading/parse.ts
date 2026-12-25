// Raw text → structured lines, page by page. Deterministic: regular expressions and the drug
// reference only. It reports what is printed, keeps the literal text of every value it read,
// and never fills a gap with a guess: an unreadable strength stays unreadable (strength null)
// and is flagged by rules/verify.ts.
//
// Reuses the v1 helpers whose behaviour is unchanged (dates, doses, forms, doctor names).
import type { DoseUnit, MedicineForm, MedicineSchedule } from '../../../contract/types';
import { findProductsInText, isKnownIngredient, type DrugEntry } from '../../drugref/lookup';
import { cleanOcrText, findDate, findDocumentType, findDose, findForm, findPrescriber } from '../../reading/parse';
import { describeStrength, normalizeIngredientName } from '../../rules/normalize';

export interface ParsedIngredient {
  /** Normalized: 'paracetamol'. Empty when the name could not be read. */
  name: string;
  /** As printed: 'Paracetamol IP'. */
  nameRaw: string;
  /** Null when missing or unclear. */
  strength: number | null;
  unit: DoseUnit | null;
  /** As printed: '650 mg', '7? mg', '75'. Null when nothing was printed. */
  strengthRaw: string | null;
  unclear: boolean;
  /** True when the composition was not printed and comes from the drug reference. */
  fromReference: boolean;
  /** The ingredient's name is the reference's, but its strength is the one printed on the line. */
  strengthPrinted?: boolean;
}

export interface ParsedLine {
  page: number;
  /** The text line the medicine was read from. */
  sourceText: string;
  productName: string;
  /** Empty when the composition is not known: a brand name is never taken for an ingredient. */
  ingredients: ParsedIngredient[];
  /** The amount printed after a name whose ingredient is not known ('Thyronorm 50 mcg'). */
  printedStrength: { raw: string; value: number | null; unit: DoseUnit } | null;
  form: MedicineForm;
  dosesPerDay: number | null;
  instruction: string;
  /** The dose text as printed ('1-0-1', 'BD'), or null. */
  doseRaw: string | null;
  /** The schedule is not a plain number a day, so its wording is kept and checked. */
  scheduleUnclear: boolean;
  /** A dose pattern is printed but could not be read ('1-?-1'): doseRaw keeps it, and it is asked about. */
  doseUnread?: boolean;
  /** When it is taken, as the cloud reader wrote it. Absent: worked out from the instruction. */
  schedule?: MedicineSchedule | null;
  warnings: string[];
  reference: DrugEntry | null;
  /**
   * The line prints a strength or a suffix (DS, SR, XR, Forte…) that the reference entry does not
   * have. The reference's strength is then not used: what is printed stays, marked unclear.
   */
  referenceDiffers?: boolean;
  /** Read by the handwriting reader: each field as written, with its own unsure mark (handwriting.ts). */
  handwriting?: import('./handwriting').HandwritingFacts;
}

export interface ParsedPage {
  page: number;
  text: string;
}

export interface ParsedDocument {
  kind: 'prescription' | 'lab_report' | 'test' | 'discharge_summary' | 'other';
  clinicalDate: string | null;
  /** The text of the line the date was read from. */
  dateRaw: string | null;
  /** True when something looks like a date but is not a real one. */
  dateUnclear: boolean;
  prescriberName: string | null;
  lines: ParsedLine[];
  text: string;
}

export const WARNING_FROM_REFERENCE = (product: string) =>
  `The ingredients were not printed. They were filled in from the drug reference for ${product}. Please check.`;
export const WARNING_PRINTED_DIFFERS = (product: string, strength: string) =>
  `What is printed is not what the drug reference lists for ${product} (${strength}), so the strength is kept as printed and marked unclear. Please check it against the paper.`;
export const WARNING_NO_FREQUENCY = 'How often it is taken was not found.';
export const WARNING_DOSE_UNREAD = (raw: string) => `The dose pattern “${raw}” could not be read. Check how often it is taken against the paper.`;
export const WARNING_SCHEDULE = 'This schedule is kept in its own words. It is not a plain number a day.';
export const WARNING_COMPOSITION = 'The active ingredient is not known, so overlap with other medicines could not be checked.';

const UNIT_WORDS: Record<string, DoseUnit> = {
  mcg: 'mcg', 'µg': 'mcg', 'μg': 'mcg', ug: 'mcg', mg: 'mg', g: 'g', gm: 'g', ml: 'ml', iu: 'IU', 'i.u': 'IU', 'i.u.': 'IU',
};

// A strength: digits that may contain '?' where OCR could not read a digit, then a unit.
// A unit followed by '/' is a concentration or a lab value ('180 mg/dL'), not a strength.
const STRENGTH = /(?<![\w?])(\d[\d?]*(?:\.\d+)?|\?+\d[\d?]*|\?+)\s?(mcg|µg|μg|ug|mg|gm|g|ml|i\.u\.?|iu)(?![a-z/])/gi;
const PREFIX = /^\s*(?:\d+[.)]\s*)?(?:tab|cap|syp|syr|inj)\b\.?\s*/i;
const SLOT = '(?:\\d\\/\\d|\\d?[½¼¾]|\\d(?:\\.\\d+)?)';
const DOSE_START = new RegExp(`(?<![\\d/.])${SLOT}\\s?-\\s?${SLOT}\\s?-\\s?${SLOT}|\\b(?:od|bd|tds|tid|qid|hs|sos|once|twice|thrice|every|alternate|weekly)\\b`, 'i');

// A morning-noon-night pattern with a slot that is not a readable amount: '1-?-1', 'l-0-1', '1-0-',
// '1--1'. A readable one ('1-0-1') is findDose's; this only finds what it could not read.
const ODD_SLOT = '[0-9?lIOox½¼¾]{0,2}';
const DOSE_UNREAD = new RegExp(`(?<![\\w/.?-])(${ODD_SLOT}\\s?-\\s?${ODD_SLOT}\\s?-\\s?${ODD_SLOT})(?![\\w?-])`);

/** The text of a dose pattern that is printed but could not be read, or null. */
export function unreadDose(text: string): string | null {
  const raw = text.match(DOSE_UNREAD)?.[1].trim() ?? '';
  return raw.replace(/[\s-]/g, '') ? raw : null;
}

interface RawStrength {
  start: number;
  end: number;
  raw: string;
  value: number | null;
  unit: DoseUnit;
  unclear: boolean;
}

export function findStrengths(text: string): RawStrength[] {
  return [...text.matchAll(STRENGTH)].map((m) => {
    const unclear = m[1].includes('?');
    return {
      start: m.index,
      end: m.index + m[0].length,
      raw: m[0].trim(),
      value: unclear ? null : Number(m[1]),
      unit: UNIT_WORDS[m[2].toLowerCase()],
      unclear,
    };
  });
}

const NAME_STOP = new Set([
  'contains', 'contain', 'containing', 'composition', 'each', 'tablet', 'tablets', 'capsule', 'capsules', 'uncoated',
  'coated', 'film', 'enteric', 'and', 'to', 'of', 'as', 'eq', 'equivalent', 'with', 'per', 'tab', 'cap', 'syp', 'syr',
  'inj', 'rx', 'the', 'hard', 'gelatin', 'sustained', 'release', 'is', 'take', 'give', 'dose', 'dosage', 'net', 'content',
  'contents', 'store', 'below', 'upto', 'about',
]);
const FORM_WORDS = new Set(['tablet', 'tablets', 'capsule', 'capsules', 'suspension', 'syrup']);
const PHARMACOPOEIA = /^(?:i\.?p\.?|b\.?p\.?|u\.?s\.?p\.?|ph\.?|eur\.?)$/i;

/** The words just before a strength, back to the nearest punctuation, filler word or line break. */
function nameBefore(text: string): string {
  // A name never runs across lines: on a pack, the brand line above is not part of it.
  const parts = text.split(/[:;,+()\n]|(?:\d[\d?]*(?:\.\d+)?|\?+)\s?(?:mcg|mg|gm|g|ml|iu)\b/i);
  const segment = parts[parts.length - 1];
  const words = segment.trim().split(/\s+/).filter(Boolean);
  const name: string[] = [];
  for (let i = words.length - 1; i >= 0 && name.length < 4; i -= 1) {
    const word = words[i].replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.]+$/g, '');
    if (!word || PHARMACOPOEIA.test(word)) {
      if (name.length === 0) continue;
      break;
    }
    const lower = word.toLowerCase().replace(/\.$/, '');
    if (name.length === 0 && /^[a-z]$/.test(lower)) continue;
    if (name.length === 0 && FORM_WORDS.has(lower)) continue;
    if (NAME_STOP.has(lower) || /^\d/.test(word)) break;
    name.unshift(word);
  }
  return name.join(' ');
}

/** Every 'name strength unit' in a piece of text, keeping what was printed. */
export function findIngredients(text: string): ParsedIngredient[] {
  const found: ParsedIngredient[] = [];
  let from = 0;
  for (const s of findStrengths(text)) {
    const nameRaw = nameBefore(text.slice(from, s.start));
    from = s.end;
    const name = normalizeIngredientName(nameRaw);
    if (!name || !/[a-z]{3}/.test(name) || found.some((i) => i.name === name)) continue;
    found.push({ name, nameRaw, strength: s.value, unit: s.unit, strengthRaw: s.raw, unclear: s.unclear, fromReference: false });
  }
  return found;
}

const KEEP_CASE: Record<string, string> = {
  mg: 'mg', mcg: 'mcg', ml: 'ml', g: 'g', gm: 'g', iu: 'IU', ip: 'IP', bp: 'BP', usp: 'USP',
  ds: 'DS', sr: 'SR', xr: 'XR', er: 'ER', cr: 'CR', mr: 'MR', xl: 'XL',
};

/** 'ZYLORIC 100' → 'Zyloric 100'; units and pharmacopoeia marks keep their usual case. */
export function titleCase(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => KEEP_CASE[word.toLowerCase().replace(/\./g, '')] ?? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function instructionFor(form: MedicineForm, when: string): string {
  if (!when) return '';
  if (/^[\d½¼¾]/.test(when)) return when;
  const unit = form === 'other' || form === 'syrup' ? 'dose' : form;
  return `1 ${unit}, ${when}`;
}

function fromReference(entry: DrugEntry): ParsedIngredient[] {
  return entry.ingredients.map((i) => ({
    name: i.name, nameRaw: i.name, strength: i.strength, unit: i.unit, strengthRaw: null, unclear: false, fromReference: true,
  }));
}

/** A strength or release suffix that makes a different product: Septran DS, Glycomet SR, Dolo Forte. */
const SUFFIX = /\b(DS|SR|XR|ER|CR|MR|XL|Forte)\b/gi;
/** '800/160 mg': one strength for each of two ingredients. */
const PAIR = /(?<![\w.?/])(\d+(?:\.\d+)?)\s?\/\s?(\d+(?:\.\d+)?)\s?(mcg|µg|μg|ug|mg|gm|g|ml|i\.u\.?|iu)(?![a-z/])/i;

/**
 * The composition of a known product whose ingredients are not printed. The reference fills in
 * the names, but never a strength in place of one that is printed, and never for a suffix (DS, SR,
 * XR, Forte…) its entry does not have: then the printed strength stays (or none), marked unclear.
 */
function referenceComposition(entry: DrugEntry, text: string): { ingredients: ParsedIngredient[]; differs: boolean } {
  const names = [entry.productName, ...entry.aliases].join(' ').toLowerCase();
  const suffixDiffers = [...text.matchAll(SUFFIX)].some((m) => !new RegExp(`\\b${m[1].toLowerCase()}\\b`).test(names));
  const pair = text.match(PAIR);
  const strengths = findStrengths(text);
  const printed: { raw: string; values: (number | null)[]; units: (DoseUnit | null)[] } | null = pair
    ? { raw: pair[0], values: [Number(pair[1]), Number(pair[2])], units: [UNIT_WORDS[pair[3].toLowerCase()], UNIT_WORDS[pair[3].toLowerCase()]] }
    : strengths.length ? { raw: strengths.map((x) => x.raw).join(' + '), values: strengths.map((x) => x.value), units: strengths.map((x) => x.unit) } : null;
  const sameCount = printed !== null && printed.values.length === entry.ingredients.length;
  const strengthDiffers = printed !== null && (!sameCount
    || entry.ingredients.some((i, k) => printed.values[k] !== i.strength || printed.units[k] !== i.unit));
  if (!printed && !suffixDiffers) return { ingredients: fromReference(entry), differs: false };
  const differs = suffixDiffers || strengthDiffers;
  return {
    differs,
    ingredients: entry.ingredients.map((i, k) => ({
      name: i.name, nameRaw: i.name,
      strength: sameCount ? printed.values[k] : null,
      unit: sameCount ? printed.units[k] : null,
      strengthRaw: printed?.raw ?? null,
      unclear: differs,
      fromReference: true,
      strengthPrinted: printed !== null,
    })),
  };
}

/** One medicine per line of a prescription: a known product or ingredient, or 'Tab.' and a name. */
function prescriptionLine(page: number, raw: string): ParsedLine | null {
  const text = raw.trim();
  if (!text) return null;
  const product = findProductsInText(text)[0] ?? null;
  // A name the reference does not know is an ingredient only where a composition is printed, in
  // brackets. Anywhere else it may be a brand, which says nothing about what is in the tablet.
  const bracketed = new Set([...text.matchAll(/\(([^)]*)\)/g)].flatMap((m) => findIngredients(m[1]).map((i) => i.name)));
  const printed = findIngredients(text).filter((i) => isKnownIngredient(i.name) || bracketed.has(i.name));
  const prefixed = PREFIX.test(text);
  if (!product && printed.length === 0 && !prefixed) return null;

  const rest = text.replace(PREFIX, '');
  const warnings: string[] = [];
  let ingredients: ParsedIngredient[];
  let productName: string;
  let printedStrength: ParsedLine['printedStrength'] = null;
  let referenceDiffers = false;

  if (printed.length > 0) {
    ingredients = printed;
    // A printed ingredient was found next to a strength, so the line has at least one.
    productName = product?.entry.productName ?? titleCase(rest.slice(0, findStrengths(rest).at(-1)!.end));
  } else if (product) {
    const composition = referenceComposition(product.entry, rest.split(DOSE_START)[0]);
    ingredients = composition.ingredients;
    referenceDiffers = composition.differs;
    if (composition.differs) {
      // The name as printed, with its suffix and strength: 'Septran DS 800/160 mg'.
      productName = titleCase(rest.split(DOSE_START)[0]);
      warnings.push(WARNING_PRINTED_DIFFERS(product.entry.productName, describeStrength(product.entry.ingredients)));
    } else {
      productName = product.entry.productName;
      if (!ingredients.some((i) => i.strengthPrinted)) warnings.push(WARNING_FROM_REFERENCE(product.entry.productName));
    }
  } else {
    // 'Tab. Something …' with no known product: keep what is printed.
    const strengths = findStrengths(rest);
    if (strengths.length > 0) {
      ingredients = [];
      printedStrength = { raw: strengths[0].raw, value: strengths[0].value, unit: strengths[0].unit };
    } else {
      // A name with no readable strength: 'Tab. Aspirin 0-1-0' or 'Tab. Aspirin 75'.
      const beforeDose = rest.split(DOSE_START)[0];
      const words = beforeDose.trim().split(/\s+/).filter((w) => w && !/^\d/.test(w));
      const nameRaw = words.slice(0, 3).join(' ');
      const bareNumber = beforeDose.match(/(?:^|\s)(\d+(?:\.\d+)?)(?=\s|$)/)?.[1] ?? null;
      const name = normalizeIngredientName(nameRaw);
      ingredients = name && isKnownIngredient(name)
        ? [{ name, nameRaw, strength: null, unit: null, strengthRaw: bareNumber, unclear: bareNumber !== null, fromReference: false }]
        : [];
    }
    if (ingredients.length === 0) warnings.push(WARNING_COMPOSITION);
    const end = strengths[0]?.end ?? rest.split(DOSE_START)[0].trimEnd().length;
    productName = titleCase(rest.slice(0, end));
    // 'Tab.' followed only by a dose is not a medicine line.
    if (!productName) return null;
  }

  const dose = findDose(text);
  // Printed but not readable: said and kept, never dropped.
  const unread = dose.raw === null && dose.dosesPerDay === null ? unreadDose(rest) : null;
  if (dose.unclear) warnings.push(WARNING_SCHEDULE);
  else if (unread) warnings.push(WARNING_DOSE_UNREAD(unread));
  else if (dose.dosesPerDay === null) warnings.push(WARNING_NO_FREQUENCY);
  // The contract has no injection form, so an injection is 'other'.
  const form = findForm(text) ?? product?.entry.form ?? (/^\s*(?:\d+[.)]\s*)?inj\b/i.test(text) ? 'other' : 'tablet');
  return {
    page,
    sourceText: text,
    productName,
    ingredients,
    printedStrength,
    form,
    dosesPerDay: dose.dosesPerDay,
    instruction: dose.unclear ? dose.when : instructionFor(form, dose.when),
    doseRaw: dose.raw ?? unread,
    scheduleUnclear: dose.unclear,
    ...(unread ? { doseUnread: true } : {}),
    warnings,
    reference: product?.entry ?? null,
    ...(referenceDiffers ? { referenceDiffers } : {}),
  };
}

/** A pack label describes one product: its name, and a composition line. */
function packLine(pages: ParsedPage[]): ParsedLine | null {
  const text = pages.map((p) => p.text).join('\n');
  const product = findProductsInText(text)[0] ?? null;
  const compositionAt = text.search(/\b(?:contains?|composition)\b/i);
  const composition = compositionAt >= 0 ? findIngredients(text.slice(compositionAt)) : [];
  const printed = composition.length > 0 ? composition : findIngredients(text).filter((i) => isKnownIngredient(i.name));
  if (!product && printed.length === 0) return null;

  const warnings: string[] = [];
  let ingredients = printed;
  let referenceDiffers = false;
  if (printed.length === 0 && product) {
    // Only the product's own line: a pack's other lines hold batch numbers, weights and prices.
    const own = text.split(/\r?\n/).find((l) => findProductsInText(l).length > 0) ?? '';
    const composition = referenceComposition(product.entry, own);
    ingredients = composition.ingredients;
    referenceDiffers = composition.differs;
    warnings.push(composition.differs
      ? WARNING_PRINTED_DIFFERS(product.entry.productName, describeStrength(product.entry.ingredients))
      : WARNING_FROM_REFERENCE(product.entry.productName));
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  // A product or a printed ingredient was found, so a line with letters exists, and the
  // product's own line exists; each of these lines is on one of the pages.
  const firstLine = lines.find((l) => /[A-Za-z]{3}/.test(l))!;
  const sourceText = product ? lines.find((l) => findProductsInText(l).length > 0)! : firstLine;
  const page = pages.find((p) => p.text.includes(sourceText))!.page;
  const dose = findDose(text);
  if (dose.dosesPerDay === null) warnings.push(WARNING_NO_FREQUENCY);
  const form = findForm(text) ?? product?.entry.form ?? 'other';
  return {
    page,
    sourceText,
    productName: product && !referenceDiffers ? product.entry.productName : titleCase(product ? sourceText : firstLine).slice(0, 60),
    ingredients,
    printedStrength: null,
    form,
    dosesPerDay: dose.dosesPerDay,
    instruction: dose.unclear ? dose.when : instructionFor(form, dose.when),
    doseRaw: dose.raw,
    scheduleUnclear: dose.unclear,
    warnings,
    reference: product?.entry ?? null,
    ...(referenceDiffers ? { referenceDiffers } : {}),
  };
}

const DATE_LIKE = /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/;
const NOT_A_DOCUMENT_DATE = /\b(?:mfg|mfd|manufactur|exp|expiry|use before|best before|batch|dob|date of birth|born)\b/i;

function dateFacts(text: string): { iso: string | null; raw: string | null; unclear: boolean } {
  const iso = findDate(text);
  const candidates = text.split(/\r?\n/).filter((l) => !NOT_A_DOCUMENT_DATE.test(l));
  if (iso) {
    // findDate found it on one of these lines.
    const raw = candidates.find((l) => findDate(l) === iso)!.trim();
    return { iso, raw, unclear: false };
  }
  const odd = candidates.find((l) => DATE_LIKE.test(l));
  return { iso: null, raw: odd ? odd.match(DATE_LIKE)![0] : null, unclear: odd !== undefined };
}

// The heading of the medicines a patient goes home with: "Medicines on discharge", "Discharge
// medication", "Advice on discharge", "Treatment at discharge". The list runs to the next heading.
const DISCHARGE_MEDICINES = /^\s*(?:(?:medicines?|medications?|drugs?|treatment|advice|prescription|rx)\s+(?:on|at|after)\s+discharge|discharge\s+(?:medicines?|medications?|drugs?|prescription|advice|treatment|rx))\b\s*[:.-]?\s*/i;
const HEADING = /^\s*[A-Za-z][A-Za-z /&-]{2,40}:/;

/** The medicine lines under a discharge summary's "Medicines on discharge" heading, page by page. */
function dischargeLines(pages: ParsedPage[]): ParsedLine[] {
  const lines: ParsedLine[] = [];
  let inList = false;
  for (const p of pages) {
    for (const raw of p.text.split(/\r?\n/)) {
      const heading = raw.match(DISCHARGE_MEDICINES);
      if (heading) {
        inList = true;
        // "Medicines on discharge: Tab. Telma 40 1-0-0" has the first medicine on the heading line.
        const rest = raw.slice(heading[0].length);
        const first = rest.trim() ? prescriptionLine(p.page, rest) : null;
        if (first) lines.push(first);
        continue;
      }
      if (!inList || !raw.trim()) continue;
      const line = prescriptionLine(p.page, raw);
      if (line) lines.push(line);
      // Another heading, or text that is not a medicine, ends the list.
      else if (HEADING.test(raw) || lines.length > 0) inList = false;
    }
  }
  return lines;
}

export function parsePages(pages: ParsedPage[]): ParsedDocument {
  const cleaned = pages.map((p) => ({ page: p.page, text: cleanOcrText(p.text) }));
  const text = cleaned.map((p) => p.text).join('\n');
  const kind = findDocumentType(text);
  let lines: ParsedLine[] = [];
  if (kind === 'prescription') {
    lines = cleaned.flatMap((p) => p.text.split(/\r?\n/).map((l) => prescriptionLine(p.page, l)).filter((l): l is ParsedLine => l !== null));
  } else if (kind === 'discharge_summary') {
    lines = dischargeLines(cleaned);
  } else if (kind === 'other') {
    const line = packLine(cleaned);
    lines = line ? [line] : [];
  }
  const date = dateFacts(text);
  return {
    kind,
    clinicalDate: date.iso,
    dateRaw: date.raw,
    dateUnclear: date.unclear,
    prescriberName: findPrescriber(text),
    lines,
    text,
  };
}

/** True when a product or an ingredient from the drug reference was recognised. */
export function recognisedSomething(lines: readonly ParsedLine[]): boolean {
  return lines.some((line) => line.reference !== null || line.ingredients.some((i) => i.name && isKnownIngredient(i.name)));
}
