// Field evidence for the critical fields of a read document (overview section 9.2). Pure:
// plain data in, plain data out; ids and time passed in.
//
// A field needs verification when OCR was unsure, the value is malformed or missing a unit,
// the date is not a real date, the strength disagrees with a manufacturer-level drug
// reference entry, the value came from the cloud reader, or it is a strength, unit or
// frequency read from a photo. Nothing here ever changes a value: it only says what to check.
import type {
  CriticalField,
  DoseUnit,
  ExtractedLine,
  FieldEvidence,
  FieldStatus,
  ID,
  ISODate,
  ISODateTime,
  PatientMatch,
} from '../../../contract/types';
import { COMPARE_REASONS, DOSE_UNITS, HANDWRITING_REASONS, lineReviewed } from '../../../contract/review';
import { proposeSchedule } from '../../../contract/schedule';
import { describeStrength, strengthSignature } from '../../rules/normalize';
import type { ParsedDocument, ParsedIngredient, ParsedLine } from '../reading/parse';

export const CONFIDENCE_THRESHOLD = 0.8;

export const REASONS = {
  unclearPhoto: 'The photo is not clear here.',
  ...COMPARE_REASONS,
  unclearDigit: 'A digit could not be read.',
  missingUnit: 'The unit is missing.',
  missingStrength: 'The strength was not found.',
  missingIngredient: 'The ingredient could not be read.',
  fromReference: 'Not printed on the document. Taken from the drug reference.',
  notARealDate: 'This does not read as a real date.',
  otherPatient: 'This name is different from the profile name.',
  partialName: 'This name is not enough to tell whose record it is.',
  futureDate: 'This date is in the future.',
  schedule: 'This schedule is kept in its own words. Please compare them with the original.',
  doseUnread: 'The dose pattern could not be read. Check how often it is taken against the paper.',
  readAgain: 'You checked an earlier reading of this line. Please check it again.',
  differsFromReference: (product: string, strength: string) =>
    `Different from the drug reference for ${product} (${strength}).`,
  printedDiffers: (product: string, strength: string) =>
    `Printed differently from the drug reference for ${product} (${strength}). Kept as printed: check it against the paper.`,
} as const;

export interface OcrWordInfo {
  text: string;
  confidence: number;
  box: { x: number; y: number; width: number; height: number };
}

export interface OcrLineInfo {
  page: number;
  text: string;
  confidence: number;
  words: OcrWordInfo[];
}

export interface EvidenceInput {
  profileId: ID;
  documentId: ID;
  source: 'pdf_text' | 'ocr' | 'cloud';
  parsed: ParsedDocument;
  /** OCR lines with word confidence and boxes; empty for text PDFs and the cloud. */
  ocrLines: OcrLineInfo[];
  patientNameRead: string | null;
  patientMatch: PatientMatch;
  /** Pages of a PDF that had no text and were read as images. */
  ocrPages?: readonly number[];
  today?: ISODate;
}

export interface EvidenceContext {
  now: ISODateTime;
  newId(): ID;
}

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9?]+/g, ' ').trim();

/** The OCR line a parsed line came from, if any. */
function ocrLineFor(lines: OcrLineInfo[], page: number, sourceText: string): OcrLineInfo | null {
  const wanted = normalize(sourceText);
  return lines.find((l) => l.page === page && normalize(l.text) === wanted)
    ?? lines.find((l) => l.page === page && normalize(l.text).includes(wanted))
    ?? null;
}

/** Confidence and region of the words that make up `raw` on an OCR line. */
function locate(line: OcrLineInfo | null, raw: string | null): { confidence: number | null; region: FieldEvidence['region'] } {
  if (!line) return { confidence: null, region: null };
  const parts = raw ? normalize(raw).split(' ').filter(Boolean) : [];
  const words = parts.length ? line.words.filter((w) => parts.some((p) => normalize(w.text) === p || normalize(w.text).includes(p))) : [];
  if (words.length === 0) return { confidence: line.confidence, region: null };
  const x = Math.min(...words.map((w) => w.box.x));
  const y = Math.min(...words.map((w) => w.box.y));
  const right = Math.max(...words.map((w) => w.box.x + w.box.width));
  const bottom = Math.max(...words.map((w) => w.box.y + w.box.height));
  return { confidence: Math.min(...words.map((w) => w.confidence)), region: { x, y, width: right - x, height: bottom - y } };
}

const unitText = (raw: string | null) => raw?.match(/(mcg|µg|μg|ug|mg|gm|g|ml|i\.u\.?|iu)\s*$/i)?.[1] ?? null;

/** True when a manufacturer-level reference entry disagrees with the printed strengths. */
function referenceMismatch(line: ParsedLine): string | null {
  const entry = line.reference;
  const printed = line.ingredients.filter((i) => !i.fromReference);
  // Only a manufacturer-level entry is strong enough to flag what was read.
  if (!entry || entry.evidence !== 'manufacturer' || printed.length === 0 || printed.some((i) => i.strength === null || i.unit === null)) return null;
  const read = printed.map((i) => ({ name: i.name, strength: i.strength!, unit: i.unit! }));
  if (strengthSignature(read) === strengthSignature(entry.ingredients)) return null;
  return REASONS.differsFromReference(entry.productName, describeStrength(entry.ingredients));
}

/** Warnings for the line itself, for a reference that is not manufacturer-level. */
export function softReferenceWarning(line: ParsedLine): string | null {
  const entry = line.reference;
  if (!entry || entry.evidence === 'manufacturer') return null;
  const printed = line.ingredients.filter((i) => !i.fromReference && i.strength !== null && i.unit !== null);
  if (printed.length === 0) return null;
  const read = printed.map((i) => ({ name: i.name, strength: i.strength!, unit: i.unit! }));
  if (strengthSignature(read) === strengthSignature(entry.ingredients)) return null;
  return `What was read is not what the drug reference lists for ${entry.productName}, whose entry is not confirmed by the maker. Please check against the pack.`;
}

export function buildEvidence(input: EvidenceInput, ctx: EvidenceContext): FieldEvidence[] {
  const out: FieldEvidence[] = [];
  const photoPage = (page: number | null) => input.source === 'ocr' || (page !== null && (input.ocrPages ?? []).includes(page));
  const anyPhoto = input.source === 'ocr' || (input.ocrPages ?? []).length > 0;
  const cloud = input.source === 'cloud';

  const push = (
    field: CriticalField,
    lineIndex: number | null,
    ingredientIndex: number | null,
    page: number | null,
    raw: string | null,
    value: string | null,
    reasons: string[],
    located: { confidence: number | null; region: FieldEvidence['region'] },
    alwaysCheckFromPhoto: boolean,
    suggestions?: string[],
  ) => {
    const all = [...reasons];
    const photo = photoPage(page);
    if (cloud) all.push(REASONS.cloud);
    if (photo && located.confidence !== null && located.confidence < CONFIDENCE_THRESHOLD) all.push(REASONS.unclearPhoto);
    if (photo && alwaysCheckFromPhoto && !all.includes(REASONS.unclearPhoto)) all.push(REASONS.fromPhoto);
    const status: FieldStatus = all.length ? 'needs_verification' : 'extracted';
    out.push({
      id: ctx.newId(),
      profileId: input.profileId,
      documentId: input.documentId,
      field,
      lineIndex,
      ingredientIndex,
      page,
      raw,
      value,
      status,
      reasons: [...new Set(all)],
      source: photo ? 'ocr' : input.source,
      confidence: located.confidence,
      region: located.region,
      reviewedAt: null,
      ...(suggestions && suggestions.length > 0 ? { suggestions } : {}),
    });
  };

  /**
   * A line read from handwriting: every field as written, blank when it could not be read, and
   * the name, strength and unit always asked on their own (similar names, a missing decimal
   * point, mg against mcg). The reader's "unsure" can only add a question, never take one away.
   */
  const handwritten = (line: ParsedLine, lineIndex: number) => {
    const h = line.handwriting!;
    const H = HANDWRITING_REASONS;
    const unread = (text: string | null) => (text === null ? [H.couldNotRead] : []);
    const unsure = (flag: boolean, text: string | null) => (flag && text !== null ? [H.unsure] : []);
    const none = { confidence: null, region: null };
    const nameReasons = [...unread(h.name), ...unsure(h.unsure.name, h.name), H.similarNames, ...(h.name !== null && !h.known ? [H.notInList] : [])];
    push('medicine_name', lineIndex, null, 1, h.name, h.name === null ? null : line.productName, nameReasons, none, false, h.suggestions);

    const ingredientIndex = line.ingredients.length > 0 ? 0 : null;
    if (ingredientIndex !== null) {
      const ingredient = line.ingredients[0];
      push('ingredient', lineIndex, 0, 1, ingredient.nameRaw, ingredient.name, unsure(h.unsure.name, h.name), none, false);
    }
    // A strength that is not exactly an amount and a unit keeps its text as written and is blank.
    const strengthReasons = [
      ...unread(h.strengthText),
      ...(h.strengthText !== null && h.strength === null ? [H.couldNotRead] : []),
      ...unsure(h.unsure.strength, h.strengthText),
      H.decimal,
    ];
    push('strength', lineIndex, ingredientIndex, 1, h.strengthText, h.strength === null ? null : String(h.strength.value), [...new Set(strengthReasons)], none, true);
    push('unit', lineIndex, ingredientIndex, 1, h.strengthText, h.strength?.unit ?? null, [...unread(h.strength === null ? null : h.strengthText), H.mgMcg], none, true);

    const doseReasons = [...unread(h.dosePattern), ...unsure(h.unsure.dosePattern, h.dosePattern), ...(line.scheduleUnclear ? [REASONS.schedule] : [])];
    push('frequency', lineIndex, null, 1, h.dosePattern, line.dosesPerDay === null ? null : String(line.dosesPerDay), doseReasons, none, true);
    const instructionRaw = [h.dosePattern, h.duration].filter(Boolean).join(', ') || null;
    push('instruction', lineIndex, null, 1, instructionRaw, line.instruction || null,
      [...unread(instructionRaw), ...unsure(h.unsure.dosePattern || h.unsure.duration, instructionRaw)], none, false);
  };

  input.parsed.lines.forEach((line, lineIndex) => {
    if (line.handwriting) {
      handwritten(line, lineIndex);
      return;
    }
    const ocr = photoPage(line.page) ? ocrLineFor(input.ocrLines, line.page, line.sourceText) : null;
    const mismatch = referenceMismatch(line);
    push('medicine_name', lineIndex, null, line.page, line.productName, line.productName, [], locate(ocr, line.productName), false);

    line.ingredients.forEach((ingredient: ParsedIngredient, ingredientIndex) => {
      const ref = ingredient.fromReference ? [REASONS.fromReference] : [];
      const nameReasons = [...ref, ...(ingredient.name ? [] : [REASONS.missingIngredient])];
      push('ingredient', lineIndex, ingredientIndex, line.page, ingredient.nameRaw, ingredient.name || null, nameReasons, locate(ocr, ingredient.nameRaw), false);

      // A strength printed on the line is not "taken from the reference", even when the name is.
      const strengthRef = ingredient.fromReference && !ingredient.strengthPrinted && !line.referenceDiffers ? [REASONS.fromReference] : [];
      const differs = line.referenceDiffers && line.reference
        ? [REASONS.printedDiffers(line.reference.productName, describeStrength(line.reference.ingredients))] : [];
      const strengthReasons: string[] = [...strengthRef, ...differs];
      if (ingredient.strengthRaw?.includes('?')) strengthReasons.push(REASONS.unclearDigit);
      if (ingredient.strength === null && ingredient.strengthRaw === null) strengthReasons.push(REASONS.missingStrength);
      if (ingredient.unit === null && ingredient.strengthRaw !== null) strengthReasons.push(REASONS.missingUnit);
      if (mismatch) strengthReasons.push(mismatch);
      const strengthValue = ingredient.strength === null ? null : String(ingredient.strength);
      push('strength', lineIndex, ingredientIndex, line.page, ingredient.strengthRaw, strengthValue, strengthReasons, locate(ocr, ingredient.strengthRaw), true);

      const unitReasons = [...strengthRef, ...differs, ...(ingredient.unit === null && !differs.length ? [REASONS.missingUnit] : [])];
      push('unit', lineIndex, ingredientIndex, line.page, unitText(ingredient.strengthRaw), ingredient.unit, unitReasons, locate(ocr, ingredient.strengthRaw), true);
    });

    // No ingredient is claimed for a name the reference does not know; the amount printed after it
    // is still a value to check.
    if (line.ingredients.length === 0 && line.printedStrength) {
      const { raw, value, unit } = line.printedStrength;
      push('strength', lineIndex, null, line.page, raw, value === null ? null : String(value), raw.includes('?') ? [REASONS.unclearDigit] : [], locate(ocr, raw), true);
      push('unit', lineIndex, null, line.page, unitText(raw), unit, [], locate(ocr, raw), true);
    }

    if (line.dosesPerDay !== null || line.doseRaw !== null) {
      const value = line.dosesPerDay === null ? null : String(line.dosesPerDay);
      const reasons = line.doseUnread ? [REASONS.doseUnread] : line.scheduleUnclear ? [REASONS.schedule] : [];
      push('frequency', lineIndex, null, line.page, line.doseRaw, value, reasons, locate(ocr, line.doseRaw), true);
    }
    if (line.instruction) {
      push('instruction', lineIndex, null, line.page, line.doseRaw ?? line.instruction, line.instruction, [], locate(ocr, line.doseRaw), false);
    }
  });

  const parsed = input.parsed;
  if (parsed.clinicalDate || parsed.dateUnclear) {
    const future = parsed.clinicalDate !== null && input.today !== undefined && parsed.clinicalDate > input.today;
    const reasons = parsed.dateUnclear ? [REASONS.notARealDate] : future ? [REASONS.futureDate] : [];
    const ocr = anyPhoto ? input.ocrLines.find((l) => parsed.dateRaw !== null && normalize(l.text).includes(normalize(parsed.dateRaw))) ?? null : null;
    push('document_date', null, null, ocr?.page ?? null, parsed.dateRaw, parsed.clinicalDate, reasons, locate(ocr, parsed.dateRaw), false);
  }
  if (input.patientNameRead) {
    const reasons = input.patientMatch === 'mismatch' ? [REASONS.otherPatient] : input.patientMatch === 'uncertain' ? [REASONS.partialName] : [];
    const ocr = anyPhoto ? input.ocrLines.find((l) => normalize(l.text).includes(normalize(input.patientNameRead!))) ?? null : null;
    push('patient_name', null, null, ocr?.page ?? null, input.patientNameRead, input.patientNameRead, reasons, locate(ocr, input.patientNameRead), false);
  }
  return out;
}

const HUMAN: ReadonlySet<FieldStatus> = new Set(['user_confirmed', 'user_corrected', 'unknown']);
const keyOf = (e: Pick<FieldEvidence, 'field' | 'lineIndex' | 'ingredientIndex'>) => `${e.field}|${e.lineIndex}|${e.ingredientIndex}`;
const sameText = (a: string | null | undefined, b: string | null | undefined) => normalize(a ?? '') === normalize(b ?? '');

/**
 * Evidence after a re-read. A decision about the document (its date, the patient) is kept. A
 * decision about a medicine line is kept only when the fresh reading has the same printed name on
 * that line and the same printed text for that value: a position alone never carries a correction
 * to what may be another medicine. A decision that cannot be placed is not applied, and the value
 * asks to be checked again.
 */
export function mergeEvidence(existing: readonly FieldEvidence[], fresh: readonly FieldEvidence[]): FieldEvidence[] {
  const nameOf = (rows: readonly FieldEvidence[], lineIndex: number) => rows.find((e) => e.field === 'medicine_name' && e.lineIndex === lineIndex);
  const human = existing.filter((e) => HUMAN.has(e.status));
  const freshByKey = new Map(fresh.map((e) => [keyOf(e), e]));
  const kept = human.filter((e) => {
    if (e.lineIndex === null) return true;
    const freshName = nameOf(fresh, e.lineIndex);
    // Nothing was read on that line this time: there is nothing the decision could be moved to.
    if (!freshName) return true;
    const oldName = nameOf(existing, e.lineIndex);
    const match = freshByKey.get(keyOf(e));
    return match !== undefined && (oldName === undefined || sameText(oldName.raw, freshName.raw)) && sameText(e.raw, match.raw);
  });
  const decided = new Set(kept.map(keyOf));
  const lost = new Set(human.filter((e) => !kept.includes(e)).map(keyOf));
  return [
    ...kept,
    ...fresh.filter((e) => !decided.has(keyOf(e))).map((e): FieldEvidence =>
      (lost.has(keyOf(e)) ? { ...e, status: 'needs_verification', reasons: [...new Set([...e.reasons, REASONS.readAgain])] } : e)),
  ];
}

/** Every value of the line was reviewed by the user. */
export const lineVerified = lineReviewed;

/** The lines as the parser read them. An unreadable strength is 0 here; its evidence says so. */
export function toExtractedLines(parsed: ParsedDocument): ExtractedLine[] {
  return parsed.lines.map((line, lineIndex) => {
    const warnings = [...line.warnings];
    const soft = softReferenceWarning(line);
    if (soft) warnings.push(soft);
    return {
      lineIndex,
      productName: line.productName,
      ingredients: line.ingredients
        .filter((i) => i.name)
        .map((i) => ({ name: i.name, strength: i.strength ?? 0, unit: (i.unit ?? 'mg') as DoseUnit })),
      form: line.form,
      dosesPerDay: line.dosesPerDay,
      instruction: line.instruction,
      schedule: line.schedule ?? proposeSchedule(line.instruction, line.dosesPerDay),
      warnings,
    };
  });
}

/** The lines with the user's corrections applied, so the line form shows what was decided. */
export function applyEvidence(lines: readonly ExtractedLine[], evidence: readonly FieldEvidence[]): ExtractedLine[] {
  return lines.map((line) => {
    const mine = evidence.filter((e) => e.lineIndex === line.lineIndex && e.value !== null);
    const value = (field: CriticalField, ingredientIndex: number | null = null) =>
      mine.find((e) => e.field === field && e.ingredientIndex === ingredientIndex && (e.status === 'user_corrected' || e.status === 'user_confirmed'))?.value ?? null;

    let productName = value('medicine_name') ?? line.productName;
    const ingredients = line.ingredients.map((ingredient, index) => {
      const strengthValue = value('strength', index);
      const unitValue = value('unit', index);
      const nameValue = value('ingredient', index);
      const strength = strengthValue !== null && Number(strengthValue) > 0 ? Number(strengthValue) : ingredient.strength;
      const unit = unitValue !== null && (DOSE_UNITS as readonly string[]).includes(unitValue) ? (unitValue as DoseUnit) : ingredient.unit;
      // A corrected strength replaces the unclear text in the product name: 'Aspirin 7? mg' → 'Aspirin 75 mg'.
      const raw = evidence.find((e) => e.lineIndex === line.lineIndex && e.field === 'strength' && e.ingredientIndex === index)?.raw;
      if (strengthValue !== null && raw && productName.includes(raw)) productName = productName.replace(raw, `${strength} ${unit}`);
      return { name: nameValue ?? ingredient.name, strength, unit };
    })
      // An ingredient the user left unknown is not claimed: the medicine keeps its printed name.
      .filter((_, index) => !evidence.some((e) => e.lineIndex === line.lineIndex && e.field === 'ingredient' && e.ingredientIndex === index && e.status === 'unknown'));
    if (line.ingredients.length === 0) {
      const amount = value('strength');
      const raw = evidence.find((e) => e.lineIndex === line.lineIndex && e.field === 'strength' && e.ingredientIndex === null)?.raw;
      const unit = value('unit') ?? evidence.find((e) => e.lineIndex === line.lineIndex && e.field === 'unit' && e.ingredientIndex === null)?.value;
      if (amount !== null && unit && raw && productName.includes(raw)) productName = productName.replace(raw, `${amount} ${unit}`);
    }
    const frequency = value('frequency');
    return {
      ...line,
      productName,
      ingredients,
      dosesPerDay: frequency !== null && Number(frequency) > 0 ? Number(frequency) : line.dosesPerDay,
      instruction: value('instruction') ?? line.instruction,
    };
  });
}
