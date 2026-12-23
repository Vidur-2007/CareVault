// Before Ask sends a question and records to the model (Qwen on Modal, or Gemini), the device takes
// out who the person is, in the style of InferenceGuard (github.com/GIND123/Inference-Guard): a
// layer between the app and the model that rewrites the request, and rewrites the answer back.
//
// - Names: the person's name becomes "Patient A", the caregiver's "Caregiver A", other people on
//   this device "Family member 1", 2… Doctors keep their names: "prescriptions from Dr. Rao" needs them.
// - Removed for good: dates of birth, phone numbers, email addresses, street addresses and PIN codes,
//   and patient or record numbers (UHID, MRN, registration, Aadhaar…), from the profile's own fields
//   and by pattern in the records' text.
// - Places: hospitals and clinics become "Hospital 1", 2…, and known cities "City 1", 2….
//
// Names and places are put back into the model's answer on the device, so the screen shows them as
// usual. What was removed is never sent and never needed back.
//
// What was masked is counted by kind (names, places, ID numbers…), never with the values, so Ask
// can say what it took out. A general question (no records, for Gemini) is masked the same way,
// and there doctors' names are masked too ("Doctor 1"): a general answer never needs them.
import type { AskChunk } from './assistant';

export interface AskIdentity {
  /** The person the records are about. */
  name: string;
  caregiverName?: string;
  birthYear?: number | null;
  emergencyContact?: string | null;
  /** Other people on this device: a record that names a relative names no one either. */
  otherNames?: readonly string[];
  /** Places the records name (DocumentRecord.facility). */
  facilities?: readonly string[];
  /** Doctors' names stay as written, even when they share a word with the person's name. */
  prescribers?: readonly string[];
}

/** What masking replaces or removes. The values themselves are never kept with the counts. */
export type MaskKind = 'name' | 'place' | 'doctor' | 'id' | 'birth' | 'phone' | 'email' | 'address' | 'contact' | 'relative';
/** How many different things of each kind were masked. Kinds with none are left out. */
export type MaskCounts = Partial<Record<MaskKind, number>>;

export interface Deidentified {
  question: string;
  records: AskChunk[];
  /** Puts the replaced names and places back into text the model wrote. */
  restore(text: string): string;
  /** What was masked, counted by kind: never the values. */
  masked: MaskCounts;
}

export interface DeidentifyOptions {
  /** Mask doctors' names too ("Doctor 1"): for a general question, which never needs them. */
  maskDoctors?: boolean;
}

export const PATIENT = 'Patient A';
export const CAREGIVER = 'Caregiver A';
export const REMOVED = {
  birth: '[date of birth removed]',
  phone: '[phone removed]',
  email: '[email removed]',
  address: '[address removed]',
  id: '[ID removed]',
  contact: '[contact removed]',
  relative: '[relative removed]',
} as const;

// The server takes at most these (server/ask.ts); a replacement may be a little longer than the text.
const MAX_QUESTION = 500;
const MAX_RECORD_TEXT = 1_500;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The words as written, not inside a longer word. */
const exact = (s: string, flags = 'giu') => new RegExp(`(?<![\\p{L}\\p{N}])${escape(s).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, flags);

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'shri', 'sri', 'smt', 'kumari', 'master', 'baby']);
const nameParts = (name: string) =>
  name.split(/[\s,.]+/).filter((p) => p.length >= 3 && !TITLES.has(p.toLowerCase()));
// Names that are also everyday words match only as written with a capital ("Grace", not "grace").
const WORDS = new Set(['will', 'may', 'grace', 'hope', 'joy', 'faith', 'rose', 'lily', 'ivy', 'iris', 'ruby', 'amber', 'dawn', 'june',
  'april', 'august', 'summer', 'sunny', 'mark', 'bill', 'art', 'rich', 'guy', 'pat', 'ray', 'gene', 'chase', 'hunter', 'mason', 'page',
  'sky', 'star', 'cash', 'king', 'young', 'long', 'white', 'black', 'brown', 'green', 'gray', 'grey', 'rice', 'little', 'small', 'hall',
  'wood', 'moon', 'asha', 'usha', 'deep', 'raj', 'jay', 'dev', 'ram', 'hari']);

// Labelled numbers that point at a person: hospital, insurer and government identifiers.
const ID_LABEL = String.raw`(?:patient\s*(?:id|no\.?|number)|pt\.?\s*id|uhid|mrn|m\.?\s?r\.?\s*(?:no\.?|number)|medical\s+record\s+(?:no\.?|number)|hospital\s*(?:id|no\.?|number)|reg(?:istration|n)?\.?\s*(?:id|no\.?|number)|i\.?p\.?d?\.?\s*no\.?|o\.?p\.?d?\.?\s*no\.?|lab\s*(?:id|no\.?)|sample\s*(?:id|no\.?)|accession\s*(?:id|no\.?|number)|bill\s*no\.?|visit\s*(?:id|no\.?)|c\.?r\.?\s*no\.?|aadhaa?r(?:\s*(?:no\.?|number))?|abha(?:\s*(?:id|no\.?|number|address))?|insurance\s*(?:id|no\.?|number)|policy\s*(?:no\.?|number)|member\s*id|ssn|nhs\s*(?:no\.?|number))`;
const ID_RE = new RegExp(String.raw`\b${ID_LABEL}\s*[:#.\-]?\s*(?=[A-Z0-9/@.\-]*\d)[A-Z0-9@](?:[A-Z0-9/@.\-]*[A-Z0-9])?(?:\s\d{4}){0,2}`, 'gi');

const DATE = String.raw`(?:\d{1,4}[/.\- ]\d{1,2}[/.\- ]\d{1,4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4})`;
const BIRTH_RE = new RegExp(String.raw`\b(?:d\.?\s?o\.?\s?b\.?|date\s+of\s+birth|birth\s*date|year\s+of\s+birth|y\.?o\.?b\.?|born(?:\s+on|\s+in)?)\s*[:.\-]?\s*${DATE}`, 'gi');

const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

// Phone numbers by their usual shapes. Lab values and printed ranges ("150000 - 450000") have none.
const PHONE_RES: RegExp[] = [
  /\b(?:phone|ph|tel|telephone|mobile|mob|cell|contact\s+no|whatsapp)\b\.?\s*[:-]?\s*\+?\d[\d\s()-]{5,}\d/gi,
  /(?<![\w+])\+\d{1,3}(?:[\s-]?\(?\d{1,5}\)?){2,4}(?!\d)/g, // +91 90000 00000, +1 (555) 123-4567
  /(?<!\w|\d\.)0?[6-9]\d{4}[\s-]?\d{5}(?!\w|\.\d)/g, // Indian mobile: 98400 12345
  /(?<!\w|\d\.)0\d{2,4}[\s-]\d{3,4}[\s-]?\d{3,4}(?!\w|\.\d)/g, // landline: 044-2345 6789 or 044 23456789
  /(?<!\w|\d\.)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\w|\.\d)/g, // (555) 123-4567
];
// Twelve digits, as Aadhaar is printed.
const LONG_ID_RES: RegExp[] = [/(?<!\w|\d\.)\d{4}\s\d{4}\s\d{4}(?!\w|\.\d)/g, /(?<!\w|\d\.)\d{11,16}(?!\w|\.\d)/g];

const STREET = String.raw`(?:Street|St\.|Road|Rd\.|Avenue|Ave\.|Lane|Nagar|Colony|Layout|Main\s+Road|Salai|Marg)`;
const ADDRESS_RES: RegExp[] = [
  /\b(?:address|addr\.?|residence|resides\s+at)\s*[:.-]?\s*[^\n;"]+?(?=$|\n|;|"|\.\s|\s(?:Doctor|Place|Tests|Medicines|Phone|Mobile|Age|Sex|Date)\b)/gi,
  new RegExp(String.raw`\b(?:(?:No|Flat|Door|H\.?\s?No)\.?\s*)?\d{1,5}[A-Za-z]?(?:[/-]\d{1,4})?,?\s+(?:[A-Z][\p{L}']*\.?,?\s+){0,3}${STREET}(?![\p{L}])`, 'gu'),
  /\b(?:pin(?:\s*code)?|pincode|postal\s+code|zip(?:\s*code)?)\s*[:.-]?\s*\d{5,6}(?:-\d{4})?\b/gi,
];
// "S/o Ramesh", "W/o Mr. Kumar": a relative's name in an Indian record.
const RELATIVE_RE = /\b[SDWC]\/[Oo]\.?\s+(?:(?:Mr|Mrs|Shri|Sri|Smt)\.?\s+)?[A-Z][\p{L}]*(?:\s+[A-Z][\p{L}]*){0,2}/gu;

const FACILITY_WORD = String.raw`(?:Hospitals?|Clinics?|Polyclinic|Medical\s+Cent(?:re|er)|Medical\s+College|Health\s?[Cc]are|Nursing\s+Home|Diagnostics?(?:\s+Cent(?:re|er))?|Laborator(?:y|ies)|Labs|Scans?\s+Cent(?:re|er)|Imaging\s+Cent(?:re|er)|Institute(?:\s+of(?:\s+[A-Z&][\p{L}&]*)+)?)`;
// One to five capitalised words before the word: "Sunrise Heart and Diabetes Clinic". Not "Hospital 1".
const FACILITY_RE = new RegExp(String.raw`(?<![\p{L}])(?:St\.\s+)?(?:[A-Z][\p{L}&'’-]*\s+(?:(?:and|&|of)\s+)?){1,5}${FACILITY_WORD}(?![\p{L}])(?!\s+\d)`, 'gu');

// Simple rules for places: common cities in the records this app reads, and a few abroad.
const CITIES = [
  'New Delhi', 'Navi Mumbai', 'Thiruvananthapuram', 'Tiruchirappalli', 'Visakhapatnam', 'Bhubaneswar', 'Secunderabad', 'Pondicherry',
  'Puducherry', 'Coimbatore', 'Vijayawada', 'Chandigarh', 'Trivandrum', 'Ahmedabad', 'Bengaluru', 'Bangalore', 'Hyderabad', 'Mangaluru',
  'Mangalore', 'Gurugram', 'Dehradun', 'Varanasi', 'Lucknow', 'Kolkata', 'Calcutta', 'Chennai', 'Madurai', 'Tirupati', 'Warangal',
  'Guwahati', 'Ludhiana', 'Mumbai', 'Bombay', 'Madras', 'Mysuru', 'Mysore', 'Vellore', 'Nagpur', 'Indore', 'Bhopal', 'Gurgaon', 'Nashik',
  'Kanpur', 'Raipur', 'Ranchi', 'Jaipur', 'Cochin', 'Kochi', 'Thane', 'Patna', 'Noida', 'Surat', 'Salem', 'Trichy', 'Delhi', 'Agra',
  'Pune', 'Goa',
  'San Francisco', 'Los Angeles', 'New York', 'Singapore', 'Melbourne', 'Toronto', 'Chicago', 'Houston', 'Seattle', 'Atlanta', 'London',
  'Sydney', 'Boston', 'Dallas', 'Dubai', 'Doha',
];
const CITY_RE = new RegExp(`(?<![\\p{L}])(?:${CITIES.map(escape).map((c) => c.replace(/\s+/g, '\\s+')).join('|')})(?![\\p{L}])`, 'giu');

const PLACEHOLDER_RE = /\b(?:Patient A|Caregiver A|Family member \d+|Hospital \d+|City \d+|Doctor \d+)\b/g;

/**
 * The question and records as they go to the model, and the function that puts names back.
 * The same name or place gets the same placeholder in the question and in every record.
 */
export function deidentify(question: string, records: readonly AskChunk[], who: AskIdentity, options: DeidentifyOptions = {}): Deidentified {
  const back = new Map<string, string>(); // placeholder -> what it replaced
  const facilities = new Map<string, string>(); // lowercased place -> placeholder
  const cities = new Map<string, string>();
  const doctorNames = new Map<string, string>();
  // Distinct things masked, by kind. Only the counts leave this function.
  const seen = new Map<MaskKind, Set<string>>();
  const note = (kind: MaskKind, what: string, replacement: string) => {
    const set = seen.get(kind) ?? new Set<string>();
    set.add(what.replace(/\s+/g, ' ').trim().toLowerCase());
    seen.set(kind, set);
    return replacement;
  };
  const removed = (kind: Exclude<MaskKind, 'name' | 'place' | 'doctor'>) => (m: string) => note(kind, m, REMOVED[kind]);
  const placeholder = (pool: Map<string, string>, prefix: string, original: string) => {
    const key = original.replace(/\s+/g, ' ').trim().toLowerCase();
    let p = pool.get(key);
    if (!p) {
      p = `${prefix} ${pool.size + 1}`;
      pool.set(key, p);
      back.set(p, original.replace(/\s+/g, ' ').trim());
    }
    return p;
  };

  const people: { name: string; as: string }[] = [];
  if (who.name.trim()) people.push({ name: who.name.trim(), as: PATIENT });
  if (who.caregiverName?.trim()) people.push({ name: who.caregiverName.trim(), as: CAREGIVER });
  (who.otherNames ?? []).map((n) => n.trim()).filter(Boolean).forEach((name, i) => people.push({ name, as: `Family member ${i + 1}` }));
  for (const p of people) if (!back.has(p.as)) back.set(p.as, p.name);
  const knownPlaces = [...new Set((who.facilities ?? []).map((f) => f.trim()).filter((f) => f.length >= 3))].sort((a, b) => b.length - a.length);
  const doctors = [...new Set((who.prescribers ?? []).map((d) => d.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const contact = who.emergencyContact?.trim() ?? '';

  const clean = (input: string, max: number) => {
    // Doctors' names are set aside first, so a shared surname stays a doctor's name.
    const kept: string[] = [];
    // In a general question they are masked instead ("Doctor 1"), and put back the same way.
    const keep = (s: string) => {
      const as = options.maskDoctors ? note('doctor', s, placeholder(doctorNames, 'Doctor', s)) : s;
      return `${String.fromCharCode(0xe100 + kept.push(as) - 1)}`;
    };
    let t = input;
    for (const d of doctors) t = t.replace(exact(d), keep);
    t = t.replace(/\bDr\.?\s+[A-Z][\p{L}.]*(?:\s+[A-Z][\p{L}]*){0,2}/gu, keep);

    t = t.replace(ID_RE, removed('id'));
    t = t.replace(BIRTH_RE, removed('birth'));
    if (contact.length >= 4) t = t.replace(exact(contact), removed('contact'));
    t = t.replace(EMAIL_RE, removed('email'));
    for (const re of PHONE_RES) t = t.replace(re, removed('phone'));
    for (const re of LONG_ID_RES) t = t.replace(re, removed('id'));
    t = t.replace(RELATIVE_RE, removed('relative'));
    for (const re of ADDRESS_RES) t = t.replace(re, removed('address'));

    const place = (pool: Map<string, string>, prefix: string) => (m: string) => {
      const p = placeholder(pool, prefix, m);
      return note('place', p, p);
    };
    for (const f of knownPlaces) t = t.replace(exact(f), place(facilities, 'Hospital'));
    t = t.replace(FACILITY_RE, place(facilities, 'Hospital'));
    t = t.replace(CITY_RE, place(cities, 'City'));
    // "City 1 - 600028": the PIN code after a city.
    t = t.replace(/\b(City \d+)\s*[-–,]?\s*[1-9]\d{5}\b/g, '$1');

    // Whole names first, then each part of them: "Ramesh", "IYER".
    const person = (as: string) => () => note('name', as, as);
    for (const p of people) t = t.replace(exact(p.name), person(p.as));
    for (const p of people) {
      for (const part of nameParts(p.name)) {
        t = WORDS.has(part.toLowerCase())
          ? t.replace(exact(part, 'gu'), person(p.as)).replace(exact(part.toUpperCase(), 'gu'), person(p.as))
          : t.replace(exact(part), person(p.as));
      }
    }

    t = t.replace(/([-])/g, (_, c: string) => kept[c.charCodeAt(0) - 0xe100]);
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  };

  const maskedQuestion = clean(question, MAX_QUESTION);
  const maskedRecords = records.map((r) => ({ ...r, text: clean(r.text, MAX_RECORD_TEXT) }));
  return {
    question: maskedQuestion,
    records: maskedRecords,
    restore: (text) => text.replace(PLACEHOLDER_RE, (p) => back.get(p) ?? p),
    masked: Object.fromEntries([...seen].map(([kind, set]) => [kind, set.size])) as MaskCounts,
  };
}

/**
 * A general health question as it goes to Gemini: masked like a record question, doctors' names
 * included, and never with a record. The function puts names back into the answer on the device.
 */
export function maskGeneralQuestion(question: string, who: AskIdentity): Omit<Deidentified, 'records'> {
  const { records: _none, ...rest } = deidentify(question, [], who, { maskDoctors: true });
  void _none;
  return rest;
}

const KIND_WORDS: Record<MaskKind, [string, string]> = {
  name: ['name', 'names'],
  place: ['place', 'places'],
  doctor: ['doctor’s name', 'doctors’ names'],
  id: ['ID number', 'ID numbers'],
  birth: ['date of birth', 'dates of birth'],
  phone: ['phone number', 'phone numbers'],
  email: ['email address', 'email addresses'],
  address: ['street address', 'street addresses'],
  contact: ['emergency contact', 'emergency contacts'],
  relative: ['relative’s name', 'relatives’ names'],
};
const KIND_ORDER: MaskKind[] = ['name', 'doctor', 'place', 'id', 'birth', 'phone', 'email', 'address', 'contact', 'relative'];

/** "2 names, 1 place and 1 ID number", or '' when nothing was masked. Counts only, never values. */
export function maskedText(masked: MaskCounts | null | undefined): string {
  const parts = KIND_ORDER.filter((k) => (masked?.[k] ?? 0) > 0).map((k) => {
    const n = masked![k]!;
    return `${n} ${KIND_WORDS[k][n === 1 ? 0 : 1]}`;
  });
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
