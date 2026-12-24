// Client for POST /api/extract. Called only after the caregiver has agreed to send this
// one image. The answer is checked field by field before any of it is used.
import { z } from 'zod';
import { READER_PROBLEMS, ServiceError, type ExtractedLine, type Ingredient, type ISODate, type MedicineForm, type ReaderProblem } from '../../contract/types';
import { errorFor, fromServer, unreachable } from '../v2/http';
import { cleanSchedule, MEAL_SLOTS, WEEKDAYS } from '../../contract/schedule';
import type { MealSlot, MedicineSchedule, Weekday } from '../../contract/types';
import { normalizeIngredientName } from '../rules/normalize';

export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

/** The document types the cloud reader can name (server/extract.ts RESPONSE_SCHEMA). */
export type CloudDocumentType = 'prescription' | 'lab_report' | 'test' | 'discharge_summary' | 'other';

/** One medicine line as the cloud reader returns it; the reader gives it its line number. */
export type CloudLine = Omit<ExtractedLine, 'lineIndex'>;

/** One field of a handwritten line as the handwriting reader gave it: the text as written, or null, and whether it was sure. */
export interface HandwrittenField<T extends string = string> {
  text: T | null;
  unsure: boolean;
}

/** One medicine line read from handwriting (server/readHandwriting.ts), every field with its own mark. */
export interface HandwrittenLine {
  rawText: string;
  name: HandwrittenField;
  strength: HandwrittenField;
  form: HandwrittenField<MedicineForm>;
  dosePattern: HandwrittenField;
  duration: HandwrittenField;
}

/** The handwriting reader's answer, checked again on the device against the same strict shape. */
export interface HandwritingRead {
  documentDate: HandwrittenField;
  prescriberName: HandwrittenField;
  lines: HandwrittenLine[];
}

/** The cloud reader's answer, checked field by field. Every value in it is then verified by the user. */
export interface CloudCandidate {
  /** Present when the handwriting reader read it: then every line is read from these fields. */
  handwriting?: HandwritingRead;
  documentType: CloudDocumentType;
  documentDate: ISODate | null;
  prescriberName: string | null;
  lines: CloudLine[];
  engine: 'cloud';
  rawText: string;
  needsCloud: false;
}

const DOCUMENT_TYPES: readonly CloudDocumentType[] = ['prescription', 'lab_report', 'test', 'discharge_summary', 'other'];
const FORMS: readonly MedicineForm[] = ['tablet', 'capsule', 'syrup', 'other'];

const ingredientSchema = z.object({
  name: z.string().trim().min(1),
  strength: z.number().positive().finite(),
  unit: z.enum(['mcg', 'mg', 'g', 'ml', 'IU']),
});

const responseSchema = z.object({
  documentType: z.unknown().optional(),
  documentDate: z.unknown().optional(),
  prescriberName: z.unknown().optional(),
  rawText: z.unknown().optional(),
  lines: z.array(z.unknown()).optional(),
});

const blankToNull = (v: string | null) => (v === null || v.trim() === '' ? null : v.trim());
const handField = z.object({ text: z.string().max(200).nullable().transform(blankToNull), unsure: z.boolean() }).strict();
const handLine = z.object({
  rawText: z.string().max(300),
  name: handField,
  strength: handField,
  form: z.object({ text: z.enum(['tablet', 'capsule', 'syrup', 'other']).nullable(), unsure: z.boolean() }).strict(),
  dosePattern: handField,
  duration: handField,
}).strict();
const handwritingSchema = z.object({
  reader: z.literal('handwriting'),
  documentType: z.literal('prescription'),
  documentDate: handField,
  prescriberName: handField,
  rawText: z.string().max(20 * 300 + 20),
  lines: z.array(handLine).max(20),
  engine: z.literal('cloud'),
  needsCloud: z.literal(false),
}).strict();

/** The handwriting reader's answer, or a refusal: nothing of an answer that does not match is used. */
function candidateFromHandwriting(body: unknown): CloudCandidate {
  const parsed = handwritingSchema.safeParse(body);
  if (!parsed.success) throw new ServiceError('unknown', 'The reader’s answer was not in the expected form, so none of it was used. Try again, or type the values beside the photo.', undefined, 'malformed');
  const { documentDate, prescriberName, lines, rawText } = parsed.data;
  return {
    handwriting: { documentDate, prescriberName, lines },
    documentType: 'prescription',
    documentDate: null,
    prescriberName: prescriberName.text,
    lines: [],
    engine: 'cloud',
    rawText,
    needsCloud: false,
  };
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const WARNING_DROPPED = 'Part of what the cloud reader returned could not be used and was left out. Please check every field.';

/** One line, keeping the fields that are valid and warning about the ones that are not. */
function cleanLine(value: unknown): CloudLine | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const productName = typeof raw.productName === 'string' ? raw.productName.trim() : '';
  if (!productName) return null;

  const warnings: string[] = Array.isArray(raw.warnings) ? raw.warnings.filter((w): w is string => typeof w === 'string') : [];
  let dropped = false;

  const ingredients: Ingredient[] = [];
  for (const item of Array.isArray(raw.ingredients) ? raw.ingredients : []) {
    const parsed = ingredientSchema.safeParse(item);
    if (parsed.success) ingredients.push({ ...parsed.data, name: normalizeIngredientName(parsed.data.name) });
    else dropped = true;
  }

  let form: MedicineForm = 'other';
  if (FORMS.includes(raw.form as MedicineForm)) form = raw.form as MedicineForm;
  else if (raw.form != null) dropped = true;

  let dosesPerDay: number | null = null;
  if (typeof raw.dosesPerDay === 'number' && Number.isFinite(raw.dosesPerDay) && raw.dosesPerDay > 0) dosesPerDay = raw.dosesPerDay;
  else if (raw.dosesPerDay != null) dropped = true;

  const schedule = timingOf(raw.timing);
  if (schedule === undefined) dropped = true;

  if (dropped) warnings.push(WARNING_DROPPED);
  return {
    productName,
    ingredients,
    form,
    dosesPerDay,
    instruction: typeof raw.instruction === 'string' ? raw.instruction.trim() : '',
    // Absent when the reader said nothing: it is then worked out from the instruction, like any other line.
    ...(schedule ? { schedule } : {}),
    warnings,
  };
}

/**
 * When the medicine is taken, as the reader wrote it. Never confirmed: the user checks it.
 * Null: nothing said. Undefined: something unusable was sent, so it is dropped and reported.
 */
function timingOf(value: unknown): MedicineSchedule | null | undefined {
  if (value == null) return null;
  if (typeof value !== 'object') return undefined;
  const t = value as Record<string, unknown>;
  const list = <T extends string>(v: unknown, all: readonly T[]): T[] | undefined =>
    v == null ? [] : Array.isArray(v) && v.every((x) => (all as readonly unknown[]).includes(x)) ? (v as T[]) : undefined;
  const slots = list<MealSlot>(t.slots, MEAL_SLOTS);
  const days = list<Weekday>(t.days, WEEKDAYS);
  if (slots === undefined || days === undefined || (t.asNeeded != null && typeof t.asNeeded !== 'boolean')) return undefined;
  const asNeeded = t.asNeeded === true;
  if (!asNeeded && slots.length === 0) return null;
  return cleanSchedule({ slots, days: days.length ? days : [...WEEKDAYS], asNeeded, confirmed: false });
}

/** Turns the server's answer into a candidate. Anything invalid is dropped and reported. */
export function candidateFromCloud(body: unknown): CloudCandidate {
  if (typeof body === 'object' && body !== null && (body as { reader?: unknown }).reader === 'handwriting') return candidateFromHandwriting(body);
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new ServiceError('unknown', 'The cloud reader returned something unreadable.');
  const data = parsed.data;

  const lines: CloudLine[] = [];
  let droppedLines = 0;
  for (const value of data.lines ?? []) {
    const line = cleanLine(value);
    if (line) lines.push(line);
    else droppedLines += 1;
  }
  if (droppedLines > 0 && lines.length > 0 && !lines[0].warnings.includes(WARNING_DROPPED)) {
    lines[0].warnings.push(WARNING_DROPPED);
  }

  const date = typeof data.documentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.documentDate) ? data.documentDate : null;
  return {
    documentType: DOCUMENT_TYPES.includes(data.documentType as CloudDocumentType) ? (data.documentType as CloudDocumentType) : 'other',
    documentDate: date !== null && !Number.isNaN(Date.parse(date)) ? date : null,
    prescriberName: typeof data.prescriberName === 'string' && data.prescriberName.trim() ? data.prescriberName.trim() : null,
    lines,
    engine: 'cloud',
    rawText: typeof data.rawText === 'string' ? data.rawText : '',
    needsCloud: false,
  };
}

/** Sends one image to the server's cloud reader, with the page of the document it shows when known. */
export async function extractInCloud(image: Blob, fetcher: typeof fetch = fetch, page?: number): Promise<CloudCandidate> {
  if (image.size > MAX_IMAGE_BYTES) {
    throw new ServiceError('unsupported_file', 'This photo is too large for the cloud reader (over 6 MB).');
  }
  let response: Response;
  try {
    response = await fetcher('/api/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageBase64: await toBase64(image), mimeType: image.type || 'image/jpeg', ...(page === undefined ? {} : { page }) }),
    });
  } catch {
    throw unreachable();
  }
  // The proxy or a gateway answered instead of the server: it is not running or not reachable.
  if (response.status >= 500 && !fromServer(response)) throw unreachable();
  // The handwriting reader says what is wrong with it: asleep, over budget, offline, or its answer
  // did not match. Its own words are passed on, and the screen offers the device's reading instead.
  const problem = response.ok ? null : await response.clone().json().then((b: { reason?: unknown; error?: unknown }) => b, () => null);
  if (problem && typeof problem.reason === 'string' && READER_PROBLEMS.includes(problem.reason as ReaderProblem) && typeof problem.error === 'string') {
    throw new ServiceError('network', problem.error.slice(0, 300), undefined, problem.reason as ReaderProblem);
  }
  // Messages are for the caregiver: no status codes in the text.
  if (response.status === 503) throw new ServiceError('not_configured', 'Cloud reading is not set up on this server yet.');
  if (response.status === 401) throw new ServiceError('not_configured', 'Cloud reading is unavailable. You can still type the details.');
  if (response.status === 429) throw new ServiceError('network', 'The cloud reader has had too many requests just now. Wait a minute and try again, or enter the values yourself.');
  if (!response.ok) throw errorFor(response, 'reader');
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ServiceError('unknown', 'The cloud reader returned something unreadable.');
  }
  return candidateFromCloud(body);
}
