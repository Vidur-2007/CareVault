// A prescription read by the handwriting reader (CLOUD_READING=modal), as parsed lines for the
// field evidence. Pure and deterministic: the model only transcribed; everything here is fixed rules.
//
// - A name stays as written. The medicine list on this device is only searched for close matches,
//   which are offered to the person (FieldEvidence.suggestions) and never put in its place.
// - A strength is taken only when it reads exactly as an amount and a unit ('500 mg', '0.5 mg').
//   Anything else ('5OO mg', '20') keeps its text and asks to be typed: it is never completed.
// - A field the reader could not read is blank, and says so.
import { findDate, findDose } from '../../reading/parse';
import { isKnownIngredient, lookupProduct, searchProducts } from '../../drugref/lookup';
import { normalizeIngredientName } from '../../rules/normalize';
import type { DoseUnit, MedicineForm } from '../../../contract/types';
import type { HandwritingRead, HandwrittenLine } from '../../reading/cloud';
import { instructionFor, WARNING_COMPOSITION, WARNING_SCHEDULE, type ParsedDocument, type ParsedLine } from './parse';

/** What the handwriting reader said about a line, kept for the field evidence (verify.ts). */
export interface HandwritingFacts {
  rawText: string;
  name: string | null;
  strengthText: string | null;
  strength: { value: number; unit: DoseUnit } | null;
  dosePattern: string | null;
  duration: string | null;
  unsure: { name: boolean; strength: boolean; form: boolean; dosePattern: boolean; duration: boolean };
  /** Close matches in this device's medicine list, best first; never applied without the person. */
  suggestions: string[];
  /** The name is a medicine in this device's list, exactly as written. */
  known: boolean;
}

const UNITS: Record<string, DoseUnit> = { mcg: 'mcg', µg: 'mcg', μg: 'mcg', ug: 'mcg', mg: 'mg', g: 'g', gm: 'g', ml: 'ml', iu: 'IU' };
/** Exactly an amount and a unit, nothing else: '500 mg', '0.5mg', '2.5 ml'. */
const EXACT_STRENGTH = /^(\d+(?:\.\d+)?|\.\d+)\s*(mcg|µg|μg|ug|mg|gm|g|ml|iu)$/i;

/** The amount and unit, only when the text is exactly that; otherwise null. */
export function exactStrength(text: string | null): { value: number; unit: DoseUnit } | null {
  const m = text ? EXACT_STRENGTH.exec(text.trim()) : null;
  if (!m) return null;
  const value = Number(m[1]);
  return value > 0 && Number.isFinite(value) ? { value, unit: UNITS[m[2].toLowerCase()] } : null;
}



const numbers = (text: string | null) => (text?.match(/\d+(?:\.\d+)?/g) ?? []).join(' ');

/** The ways the name can be written in the medicine list: with its strength, with only the number, or alone. */
const spellings = (name: string, strengthText: string | null) =>
  [[name, strengthText], [name, numbers(strengthText)], [name, null]].map((parts) => parts.filter(Boolean).join(' '));

/** The name, as written, is a product in this device's medicine list. */
export function inMedicineList(name: string | null, strengthText: string | null): boolean {
  return name !== null && spellings(name, strengthText).some((text) => lookupProduct(text)?.score === 1);
}

/**
 * Up to three product names in the medicine list close to what was written. None when the name is
 * already in the list as written. When a strength was written, only products with that number:
 * a suggestion never offers another strength.
 */
export function closeMatches(name: string | null, strengthText: string | null): string[] {
  if (!name || inMedicineList(name, strengthText)) return [];
  const wanted = numbers(strengthText);
  const out: string[] = [];
  const add = (productName: string) => {
    if (wanted && numbers(productName) !== wanted) return;
    if (!out.includes(productName)) out.push(productName);
  };
  for (const text of spellings(name, strengthText)) {
    const near = lookupProduct(text);
    if (near) add(near.entry.productName);
  }
  for (const entry of searchProducts(name).slice(0, 8)) add(entry.productName);
  return out.slice(0, 3);
}

function lineFrom(l: HandwrittenLine): ParsedLine {
  const name = l.name.text;
  const strengthText = l.strength.text;
  const strength = exactStrength(strengthText);
  const ingredientName = name ? normalizeIngredientName(name) : '';
  const isIngredient = ingredientName !== '' && isKnownIngredient(ingredientName);
  const known = isIngredient || inMedicineList(name, strengthText);
  const form: MedicineForm = l.form.text ?? 'tablet';
  const dose = l.dosePattern.text ? findDose(l.dosePattern.text) : null;
  const warnings: string[] = [];
  if (!isIngredient) warnings.push(WARNING_COMPOSITION);
  if (dose?.unclear) warnings.push(WARNING_SCHEDULE);
  if (l.form.unsure) warnings.push('The reader was not sure of the form (tablet, capsule or syrup). Compare it with the photo.');
  if (l.duration.text) warnings.push(`For how long, as written: ${l.duration.text}${l.duration.unsure ? ' (the reader was not sure)' : ''}.`);

  const how = dose && !dose.unclear && dose.when ? instructionFor(form, dose.when) : l.dosePattern.text ?? '';
  const instruction = [how, l.duration.text].filter(Boolean).join(', ');
  const facts: HandwritingFacts = {
    rawText: l.rawText,
    name,
    strengthText,
    strength,
    dosePattern: l.dosePattern.text,
    duration: l.duration.text,
    unsure: { name: l.name.unsure, strength: l.strength.unsure, form: l.form.unsure, dosePattern: l.dosePattern.unsure, duration: l.duration.unsure },
    suggestions: closeMatches(name, strengthText),
    known,
  };
  return {
    page: 1,
    sourceText: l.rawText,
    // As written: the name, then the strength as written.
    productName: [name, strengthText].filter(Boolean).join(' '),
    // A name that is an ingredient is the ingredient. A brand is never taken for one, and the
    // reference's composition is not filled in: only what is written is claimed.
    ingredients: isIngredient ? [{
      name: ingredientName, nameRaw: name!, strength: strength?.value ?? null, unit: strength?.unit ?? null,
      strengthRaw: strengthText, unclear: l.strength.unsure, fromReference: false,
    }] : [],
    printedStrength: null,
    form,
    dosesPerDay: dose?.dosesPerDay ?? null,
    instruction,
    doseRaw: l.dosePattern.text,
    scheduleUnclear: dose?.unclear ?? false,
    warnings,
    reference: null,
    handwriting: facts,
  };
}

/** The handwriting reader's answer as a parsed prescription. */
export function parsedFromHandwriting(read: HandwritingRead, rawText: string): ParsedDocument {
  const dateText = read.documentDate.text;
  const iso = dateText ? findDate(dateText) : null;
  return {
    kind: 'prescription',
    clinicalDate: iso,
    dateRaw: dateText,
    // A date the reader was not sure of, or that is not a real date, is checked on its own.
    dateUnclear: dateText !== null && (iso === null || read.documentDate.unsure),
    prescriberName: read.prescriberName.text,
    lines: read.lines.map(lineFrom),
    text: rawText,
  };
}
