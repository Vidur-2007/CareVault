// Rules about checking what was read, shared by the core, the mock and the screens (like labs.ts
// and today.ts). Pure. Recorded in docs/contract-requests-core.md, request 4.
import { ServiceError } from './types';
import type {
  CriticalField, DocumentRecord, DoseUnit, FieldDecision, FieldEvidence, FieldStatus, ID, ISODate, ISODateTime, PatientMatch, Prescriber, PrescriptionLine, UnresolvedLine,
} from './types';

export const DOSE_UNITS: readonly DoseUnit[] = ['mcg', 'mg', 'g', 'ml', 'IU'];
export const MAX_NAME = 120;

const REVIEWED: ReadonlySet<FieldStatus> = new Set(['user_confirmed', 'user_corrected']);

/**
 * The user has dealt with this value. An ingredient may be left unknown: the medicine then keeps
 * its printed name, its ingredient stays unknown, and only the values that are printed are checked.
 */
export const isReviewed = (e: Pick<FieldEvidence, 'field' | 'status'>) =>
  REVIEWED.has(e.status) || (e.field === 'ingredient' && e.status === 'unknown');

/** The value is flagged, or was left unknown. */
export const isOpen = (e: Pick<FieldEvidence, 'field' | 'status'>) =>
  e.status === 'needs_verification' || (e.status === 'unknown' && e.field !== 'ingredient');

/** The line has evidence and all of it was reviewed by the user. */
export function lineReviewed(evidence: readonly FieldEvidence[], lineIndex: number): boolean {
  const mine = evidence.filter((e) => e.lineIndex === lineIndex);
  return mine.length > 0 && mine.every(isReviewed);
}

/** Reasons that only ask for a comparison with the original: the value itself was read clearly. */
export const COMPARE_REASONS = {
  fromPhoto: 'Read from a photo. Please compare it with the original.',
  cloud: 'Read by the cloud reader. Please compare it with the original.',
} as const;

/**
 * Reasons on a value read from handwriting (the handwriting reader, CLOUD_READING=modal). The last
 * three are always given on a handwritten name, strength and unit, so each is asked on its own.
 */
export const HANDWRITING_REASONS = {
  couldNotRead: 'Could not read.',
  unsure: 'The reader was not sure of this. Compare it with the photo letter by letter.',
  notInList: 'This name is not in this device’s medicine list. Check it with the pharmacist or the prescriber.',
  similarNames: 'Handwritten medicine names can look alike. Check every letter against the photo.',
  decimal: 'Check the decimal point: 0.5 and 5, or 2.5 and 25, are easy to mix up in handwriting.',
  mgMcg: 'Check mg against mcg: one is a thousand times the other.',
} as const;

/**
 * The value needs an answer of its own: nothing could be read, or something about it is doubtful.
 * The others are answered together, by comparing the whole line with the paper.
 */
export const needsOwnAnswer = (e: Pick<FieldEvidence, 'status' | 'value' | 'reasons'>) =>
  e.status === 'needs_verification' && (e.value === null || e.reasons.length === 0 || e.reasons.some((r) => !(Object.values(COMPARE_REASONS) as string[]).includes(r)));

// ---------- whose record ----------

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'master', 'smt', 'shri', 'sri', 'kum', 'dr', 'baby']);

function tokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z\s.]/g, ' ')
    .split(/[\s.]+/)
    .filter((t) => t && !TITLES.has(t));
}

/**
 * How far two names agree, ignoring case, titles ("Mr", "Smt"), punctuation and word order.
 * - 'match': at least two words agree in full and no word of the shorter name is left over:
 *   "Iyer Ramesh" and "Ramesh Venkat Iyer" for "Ramesh Iyer".
 * - 'uncertain': what agrees could belong to a relative too: a surname, a title and a surname,
 *   an initial and a surname, a given name alone. The user is asked, whoever else is on the device.
 * - 'mismatch': a word disagrees.
 */
export function compareNames(a: string, b: string): 'match' | 'uncertain' | 'mismatch' {
  const [short, long] = [tokens(a), tokens(b)].sort((x, y) => x.length - y.length);
  if (short.length === 0) return 'uncertain';
  const free = [...long];
  let full = 0;
  const rest: string[] = [];
  for (const word of short) {
    const exact = free.indexOf(word);
    if (exact < 0) rest.push(word);
    else {
      free.splice(exact, 1);
      if (word.length > 1) full += 1;
    }
  }
  for (const word of rest) {
    const initial = free.findIndex((other) => (word.length === 1 ? other[0] === word : other.length === 1 && word[0] === other));
    if (initial < 0) return 'mismatch';
    free.splice(initial, 1);
  }
  return full >= 2 ? 'match' : 'uncertain';
}

export function matchPatient(nameRead: string | null, profileName: string): PatientMatch {
  if (!nameRead) return 'not_found';
  return compareNames(capitalIRead(nameRead, profileName), profileName);
}

/**
 * In many fonts OCR reads a capital I as a lowercase l: "Ramesh lyer" for "Ramesh Iyer". A printed
 * name never starts with a lowercase letter, so a word read as "l…" is taken as "I…" only when that
 * gives a word of the profile's name exactly. Nothing else is loosened.
 */
function capitalIRead(nameRead: string, profileName: string): string {
  const own = new Set(tokens(profileName));
  return nameRead.replace(/(^|[^A-Za-z])l([a-z]+)/g, (whole, before: string, rest: string) => (own.has(`i${rest}`) ? `${before}I${rest}` : whole));
}

export const isOwnerQuestion = (match: PatientMatch) => match === 'mismatch' || match === 'uncertain';

/**
 * The name on the record does not settle whose it is and nobody has answered. Such a record stays
 * on the intake list and out of search, visits, the passport and shares.
 */
export function isOwnerPending(doc: Pick<DocumentRecord, 'id' | 'patientMatch'>, evidence: readonly Pick<FieldEvidence, 'documentId' | 'field' | 'status'>[]): boolean {
  if (!isOwnerQuestion(doc.patientMatch)) return false;
  return !evidence.some((e) => e.documentId === doc.id && e.field === 'patient_name' && REVIEWED.has(e.status));
}

// ---------- corrections ----------

/** A real calendar date in YYYY-MM-DD form. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const bad = (message: string) => new ServiceError('unknown', message);
const FRACTIONS: Record<string, string> = { '½': '0.5', '1/2': '0.5', '1½': '1.5', '1 1/2': '1.5', '¼': '0.25', '1/4': '0.25' };

/** The value to store for a correction, or a ServiceError that says what to type instead. */
export function checkedValue(field: CriticalField, typed: string | undefined, today: ISODate): string {
  const value = (typed ?? '').trim().replace(/\s+/g, ' ');
  if (!value) throw bad('Please type the correct value.');
  switch (field) {
    case 'strength':
    case 'frequency': {
      const plain = field === 'frequency' ? FRACTIONS[value] ?? value : value;
      const n = Number(plain);
      const wrong = field === 'strength' ? 'Type the strength as a number above zero, without the unit, like 75.' : 'Type how many a day as a number above zero, like 2.';
      if (!/^\d+(?:\.\d+)?$/.test(plain) || !Number.isFinite(n) || n <= 0) throw bad(wrong);
      if (field === 'frequency' && n > 24) throw bad('That is more than 24 a day. Please check the number.');
      return String(n);
    }
    case 'unit': {
      const unit = DOSE_UNITS.find((u) => u.toLowerCase() === value.toLowerCase());
      if (!unit) throw bad(`Choose one of these units: ${DOSE_UNITS.join(', ')}.`);
      return unit;
    }
    case 'document_date':
      if (!isIsoDate(value)) throw bad('Please enter a real date.');
      if (value > today) throw bad('The date on the document cannot be in the future.');
      return value;
    default:
      if (!/\p{L}/u.test(value)) throw bad('Please type the name in words.');
      if (value.length > MAX_NAME) throw bad(`Please use ${MAX_NAME} characters or fewer.`);
      return value;
  }
}

/**
 * Applies the user's decisions, all or none: the first one that is not valid is refused before
 * anything changes. A value that could not be read cannot be confirmed, except a schedule kept in
 * its own words ("alternate days"), where the wording is what is confirmed.
 */
export function decideFields(evidence: readonly FieldEvidence[], decisions: readonly FieldDecision[], now: ISODateTime, today: ISODate): FieldEvidence[] {
  const updated = new Map(evidence.map((e) => [e.id, e]));
  for (const decision of decisions) {
    const current = updated.get(decision.evidenceId);
    if (!current) throw new ServiceError('not_found', 'This value is not part of this record.');
    if (decision.action === 'correct') {
      updated.set(current.id, { ...current, value: checkedValue(current.field, decision.value, today), status: 'user_corrected', reviewedAt: now });
    } else if (decision.action === 'confirm') {
      if (current.value === null && !(current.field === 'frequency' && current.raw)) {
        throw bad('This value could not be read. Type it from the paper, or keep it as unknown.');
      }
      if (current.value !== null && current.field !== 'patient_name') checkedValue(current.field, current.value, today);
      updated.set(current.id, { ...current, status: 'user_confirmed', reviewedAt: now });
    } else {
      updated.set(current.id, { ...current, value: null, status: 'unknown', reviewedAt: now });
    }
  }
  return evidence.map((e) => updated.get(e.id)!);
}

// ---------- lines that are not settled, on the passport ----------

export const NAME_UNREADABLE = 'One medicine name is unreadable';
export const COMPOSITION_UNKNOWN = 'Ingredient not known: overlap could not be checked';
export const overlapUncheckedFlag = (productName: string) =>
  `Overlap could not be checked for ${productName}: its active ingredient is not known. Please verify it with a pharmacist or prescriber.`;

/** 'Aspirin 7? mg' → 'Aspirin': an amount that could not be read is never shown as if it were one. */
export const withoutUnclearAmount = (name: string) =>
  name.replace(/\s*\S*\?\S*(?:\s*(?:mcg|µg|mg|gm|g|ml|iu)\b)?/gi, ' ').replace(/\s+/g, ' ').trim();

/** What is still open on one saved line, as the passport says it. Null when the line is checked. */
export function openLine(line: Pick<PrescriptionLine, 'lineIndex' | 'productName' | 'verified'>, evidence: readonly FieldEvidence[]): Pick<UnresolvedLine, 'label' | 'reason'> & { flagged: boolean } | null {
  if (line.verified) return null;
  const mine = evidence.filter((e) => e.lineIndex === line.lineIndex);
  const open = (field: CriticalField) => mine.find((e) => e.field === field && isOpen(e));
  const name = open('medicine_name');
  const label = withoutUnclearAmount(line.productName);
  if ((name && name.value === null) || !/\p{L}{2}/u.test(label)) return { label: NAME_UNREADABLE, reason: 'see the original', flagged: true };
  const unclear = (e: FieldEvidence | undefined) => e !== undefined && (e.value === null || (e.raw ?? '').includes('?'));
  const strength = open('strength') ?? open('unit');
  const reasons = [
    name ? 'name not checked' : null,
    strength ? (unclear(strength) ? 'strength unclear' : 'strength not checked') : null,
    open('frequency') ? (unclear(open('frequency')) ? 'how often is unclear' : 'how often not checked') : null,
  ].filter((r): r is string => r !== null);
  if (reasons.length) return { label, reason: reasons.join(', '), flagged: true };
  return { label, reason: 'not checked against the paper', flagged: mine.some(isOpen) };
}

export const NOT_REPORTED = 'on the prescription, use not reported yet';

interface SettledRow { lineIndex: number; kind: string; decided: boolean }

/**
 * The lines of saved prescriptions whose use is not settled. A line is settled when its review was
 * answered, or when it is the same as the reported medicine and nothing on it is flagged. A checked
 * line that was never answered is listed for the latest prescription of each doctor only: an older
 * one has been followed by another.
 */
export function unresolvedLines(input: {
  documents: readonly DocumentRecord[];
  lines: readonly PrescriptionLine[];
  evidence: readonly FieldEvidence[];
  /** The review rows about lines, by document; a document without a review has none. */
  rows: ReadonlyMap<ID, readonly SettledRow[]>;
}): UnresolvedLine[] {
  const dateOf = (d: DocumentRecord) => d.clinicalDate ?? d.addedAt.slice(0, 10);
  const docs = input.documents.filter((d) => !d.ownerPending && input.lines.some((l) => l.documentId === d.id)).sort((a, b) => dateOf(b).localeCompare(dateOf(a)) || a.id.localeCompare(b.id));
  const latest = new Map<Prescriber['id'] | null, ID>();
  for (const d of docs) if (!latest.has(d.prescriberId)) latest.set(d.prescriberId, d.id);
  const out: UnresolvedLine[] = [];
  for (const d of docs) {
    const evidence = input.evidence.filter((e) => e.documentId === d.id);
    const rows = input.rows.get(d.id) ?? [];
    for (const line of input.lines.filter((l) => l.documentId === d.id).sort((a, b) => a.lineIndex - b.lineIndex)) {
      const row = rows.find((r) => r.lineIndex === line.lineIndex);
      if (row?.decided) continue;
      const open = openLine(line, evidence);
      const about = { documentId: d.id, documentTitle: d.title, documentDate: d.clinicalDate };
      if (open?.flagged || (open && row && row.kind !== 'same')) out.push({ label: open.label, reason: open.reason, ...about });
      else if (!open && row && row.kind !== 'same' && latest.get(d.prescriberId) === d.id) out.push({ label: line.productName, reason: NOT_REPORTED, ...about });
    }
  }
  return out;
}

// ---------- limits ----------

export const LIMITS = { name: 60, contact: 100, title: 120, text: 300, fileBytes: 25 * 1024 * 1024 } as const;

/**
 * The largest file a restore opens. A backup holds every original (each up to fileBytes, with no
 * limit on how many), so no smaller fixed size fits every real backup. But making a backup and
 * restoring one both hold its whole contents as one string, nearly all of it the originals written
 * as plain ASCII, and no browser allows a string of 2^31 characters (Chrome stops near 2^29,
 * Firefox near 2^30, Safari just below 2^31). A larger file cannot have been made by CareVault and
 * could not be restored, so it is refused before it is read, and cannot exhaust the tab's memory.
 */
export const MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024;
export const BACKUP_TOO_LARGE = 'This file is over 2 GB, larger than any CareVault backup can be. Please choose the .cvbackup file you saved.';

export function assertLength(value: string, max: number, what: string): void {
  if (value.length > max) throw bad(`${what} is too long. Please use ${max} characters or fewer.`);
}

export function assertBirthYear(year: number | null, today: ISODate): void {
  const now = Number(today.slice(0, 4));
  if (year !== null && !(Number.isInteger(year) && year >= 1900 && year <= now)) throw bad(`Please enter a year of birth between 1900 and ${now}.`);
}
