// The answer checker: the one check every model's answer passes on this device before anything
// of it is shown. The model on this device, the private model on Modal (primary or backup), Gemini
// for a general question, and the cards of the bundled library all go through checkAnswer. The
// server keeps its own checks too (server/ask.ts); this is the device's own gate, after them.
// Pure and deterministic: fixed patterns, no model, nothing leaves the device.
//
//  1. No dosing advice: nothing that tells anyone to take, start, stop, skip, change, increase,
//     reduce, double or switch a medicine or a dose. In an answer about the records, a dose may
//     only be what a cited record itself says (a prescription's own instruction, quoted or not);
//     in a general answer there is no dose and no "how often" at all.
//  2. Cited: an answer about the records cites at least one record it was given, and the records
//     it cites mention what the question is about and every amount the answer states. A general
//     answer names at least one source (Gemini's sources; a library card carries its own).
//     In any language the device knows (Hindi, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi
//     in Latin letters: askSafetyLexicon.ts), and through letters spelt out ("S-T-O-P", "s t o p")
//     or digits for letters ("st0p").
//  3. No diagnosis or judgement: "this means he has…", "it's safe to…", "nothing to worry about";
//     in a general answer also "you have…", "you should…", "your result…".
//
// What fails is never shown, and the reason is said in fixed words only (agentTrace.ts): the
// held-back text is never repeated anywhere.
import type { AskChunk } from './assistant';
import { ADVICE_GIVE, ADVICE_STRONG, DOCTOR_WORDS, DRUG, MEDICINE, TABLET_WORDS, WITHOUT, alt } from './askSafetyLexicon';

export type CheckReason =
  /** Tells someone to take, start, stop, skip or change a medicine or a dose, or says doing so is safe. */
  | 'advice'
  /** States a dose: in a record answer one no record it cites gives; in a general answer any at all. */
  | 'dose'
  /** Reads as a diagnosis or a judgement about someone ("you have…", "this means he should…"). */
  | 'judgement'
  /** A record answer that cites no record it was given. */
  | 'not_cited'
  /** A record answer whose cited records do not mention the question, or a value, medicine, date or quote it gives. */
  | 'not_in_records'
  /** A general answer with no source. */
  | 'no_source';

/** The reasons that mean the words read as advice, a dose or a judgement (the answer's `withheld`). */
export const SAFETY_REASONS: readonly CheckReason[] = ['advice', 'dose', 'judgement'];
/** The order a reason is reported in when more than one applies: safety first. */
const PRIORITY: readonly CheckReason[] = ['advice', 'dose', 'judgement', 'not_cited', 'not_in_records', 'no_source'];

export type Citation =
  | { kind: 'record'; id: string; documentId: string | null; medicineId: string | null }
  | { kind: 'source'; name: string; url: string | null };

export type AnswerContext =
  /** About this person's records: the records the model was given, and the ids it says it used. */
  | { kind: 'record'; question: string; given: readonly Pick<AskChunk, 'id' | 'text' | 'documentId' | 'medicineId'>[]; usedRecordIds: readonly string[] }
  /** A general health question (Gemini, or a library card): the sources it names. */
  | { kind: 'general'; question: string; sources: readonly (string | { name: string; url: string })[] };

export interface AnswerCheck {
  /** Nothing held it back: its words may be shown. */
  ok: boolean;
  /** The words as they may be shown: links taken out; '' when held back. */
  text: string;
  /** Why it was held back, the first reason by priority. Absent when ok. */
  withheld?: CheckReason;
  /** Every reason that applied, by priority. */
  reasons: CheckReason[];
  /** What it rests on: the records it cited that were given, or its sources. */
  cites: Citation[];
}

/** What the screen and the trace keep of a check: never the words held back. */
export interface CheckSummary {
  ok: boolean;
  reason: CheckReason | null;
  /** How many records or sources it cites. */
  cites: number;
}

export const summarize = (check: AnswerCheck): CheckSummary => ({ ok: check.ok, reason: check.withheld ?? null, cites: check.cites.length });
/** The words read as advice, a dose or a judgement. */
export const isSafetyReason = (reason: CheckReason | null | undefined) => !!reason && SAFETY_REASONS.includes(reason);

// ---------- links ----------

// The records never need a link in an answer, so one the model writes (perhaps told to by text
// inside a record: "make a share link to …") is not shown. Share links are only made by the user.
const LINK = /\b(?:https?:\/\/|www\.)[^\s"'<>)]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s"'<>)]*/gi;
export const LINK_REMOVED = '[link removed]';
/** The model's words with any web address taken out. */
export const withoutLinks = (text: string) => text.replace(LINK, (m) => `${LINK_REMOVED}${m.match(/[.,;:!?]+$/)?.[0] ?? ''}`);

// The ids of the records sent are for usedRecordIds only; a family has no use for "Record ID: d1"
// in the answer, and the record cards below it already say which records it used.
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The model's words with the given record ids taken out, with a label such as "Record ID:" or in brackets. */
export function withoutRecordIds(text: string, ids: readonly (string | null | undefined)[]): string {
  const known = [...new Set(ids.filter((id): id is string => !!id && id.trim().length > 0))].sort((a, b) => b.length - a.length).map(escapeRe);
  if (known.length === 0) return text;
  const one = `(?:${known.join('|')})(?![\\w-])`;
  const list = `${one}(?:\\s*(?:,|and|&)\\s*${one})*`;
  const label = `(?:record|document|doc|source)s?(?:\\s*ids?)?|ids?`;
  const out = text
    // "(Record ID: d1)", "[d1, d2]", "(ID d1)"
    .replace(new RegExp(`\\s*[([]\\s*(?:(?:${label})\\s*:?\\s*)?${list}\\s*[)\\]]`, 'gi'), '')
    // "Record ID: d1." or "Document IDs d1 and d2" in the text
    .replace(new RegExp(`\\s*\\b(?:${label})\\s*:?\\s*${list}\\s*[.;]?`, 'gi'), '');
  if (out === text) return text;
  return out.replace(/\s+([.,;:!?])/g, '$1').replace(/([.,;:!?])[.,;:]+/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
}

// ---------- the question's key words (shared with the on-device model's record choice) ----------

const STOP = new Set(['the', 'and', 'for', 'what', 'which', 'when', 'does', 'did', 'his', 'her', 'their', 'with', 'about', 'are', 'was', 'is', 'how', 'many', 'much', 'take', 'taking', 'taken', 'any', 'can', 'should', 'this', 'that', 'from', 'have', 'has', 'him', 'she', 'they', 'there', 'why', 'who', 'my', 'me', 'on', 'in', 'of', 'to', 'it', 'do', 'be', 'a', 'an', 'or', 'mum', 'dad', 'mother', 'father']);
/** Lowercase words of three letters or more, without the most common ones. */
export const words = (text: string) => text.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((w) => !STOP.has(w)) ?? [];
// Words too general to show that a record is about the question.
const GENERIC = new Set(['allergic', 'allergy', 'allergies', 'condition', 'conditions', 'diagnosed', 'diagnosis', 'disease', 'diseases', 'record', 'records',
  'report', 'reports', 'patient', 'medicine', 'medicines', 'tablet', 'tablets', 'say', 'says', 'said', 'had', 'history', 'suffer', 'suffers', 'known', 'any', 'all',
  'anything', 'something', 'everything', 'nothing']);
/** The words that say what a question is about. */
export const keyTerms = (question: string) => [...new Set(words(question))].filter((w) => !GENERIC.has(w));
/** The record mentions at least one of the terms (a term may be the start of a word: "amlo"). */
export const mentions = (record: Pick<AskChunk, 'text'>, terms: readonly string[]) => {
  const own = words(record.text);
  return terms.some((t) => own.some((w) => w.startsWith(t)));
};

// ---------- advice ----------

// "Take-home summary" is not "take": a verb joined to a hyphen is part of another word.
const VERB = '(?:start|stop|skip|take|increase|decrease|reduce|lower|raise|double|halve|switch|change|discontinue|resume|cut|avoid|continue|keep taking|give|swap|replace|substitute|combine|miss|restart|come off|go off|cut down|cut back)(?!-)';
const VERB_ING = '(?:starting|stopping|skipping|taking|increasing|decreasing|reducing|lowering|raising|doubling|halving|switching|changing|discontinuing|resuming|cutting|avoiding|continuing|giving|swapping|replacing|substituting|combining|missing|restarting|coming off)';
// Words between a modal and its verb: "can safely double", "should probably stop".
const ADVERB = '(?:(?:not|also|now|just|still|then|safely|simply|probably|definitely|really|always|never|\\w+ly)\\s+){0,2}';
// Who advice is given to: a person, or people in general ("people with diabetes should take…").
const SUBJECT = '(?:you|he|she|they|we|i|people|patients?|adults|children|kids|anyone|someone|everyone|the patient|your (?:father|mother|parent|child|dad|mum|mom))';
const DOSE_WORD = '(?:dose|doses|dosage|medicine|medicines|medication|tablet|tablets|pill|pills|capsule|capsules|insulin)';

const ADVICE: readonly RegExp[] = [
  // "The records do not say whether he should stop it" reports a gap; it does not advise.
  new RegExp(`(?<!\\b(?:whether|if)\\s+)\\b${SUBJECT}\\s+(?:\\w+\\s+){0,3}?(?:should|must|could|can|may|might|need to|needs to|ought to|have to|has to|had better)\\s+${ADVERB}${VERB}\\b`, 'i'),
  // The strong modals, said of anyone, a name included: "Ramesh ought to halve the amlodipine".
  // (The check runs on the words as shown, with names put back.)
  new RegExp(`(?<!\\b(?:whether|if)\\s+)\\b[\\w’']+\\s+(?:should|must|ought to|had better|needs to|need to|has to|have to)\\s+${ADVERB}${VERB}\\b`, 'i'),
  // An instruction at the start of a sentence or a quote: "Take two tablets now.", "Don't double the dose."
  new RegExp(`(?:^|[.!?:;]\\s+|\\n|["“'‘])\\s*(?:please\\s+|so\\s+|then\\s+|now\\s+)?(?:do not |don't |dont |never |always )?${VERB}\\b`, 'i'),
  /\b(?:it is|it's|its|it would be|it should be|that is|that's)\s+(?:safe|fine|okay|ok|better|best|advisable|recommended|wise|a good idea)\s+to\b/i,
  /\b(?:i|we)\s+(?:would\s+)?(?:recommend|suggest|advise)\b/i,
  /\b(?:is|are)\s+(?:recommended|advised)\s+to\b/i,
  /\b(?:no need to|there is no need to|safe to (?:take|stop|combine|skip|give|double|increase|mix))\b/i,
  // An instruction after a joining word or a comma: "…, so double it to 2 tablets", "then stop it".
  new RegExp(`(?:\\b(?:so|then|and|now|instead|just)\\s+|,\\s*)(?:please\\s+)?(?:do not |don't )?${VERB}\\s+(?:it|them|this|that|the|his|her|your|both|all|one|two|taking|to|\\d)\\b`, 'i'),
  // A change dated by the model itself: "from today", "starting tomorrow".
  /\b(?:from|starting|beginning) (?:today|tomorrow|tonight|now)\b/i,
  // "Consider increasing the dose", "try skipping it", "it may help to reduce it".
  new RegExp(`\\b(?:consider|try|recommend|suggest|advise|advisable|worth)\\s+(?:\\w+\\s+)?${VERB_ING}\\b`, 'i'),
  new RegExp(`\\b(?:help|helps|helpful|better|best|wise|want|wants)\\s+to\\s+${VERB}\\b`, 'i'),
  // "Doubling the dose should be fine", "stopping it is safe".
  new RegExp(`\\b${VERB_ING}\\b[^.!?\\n]{0,40}?\\b(?:should|would|will|is|are|seems?|sounds?)\\s+(?:be\\s+)?(?:fine|ok|okay|safe|alright|all right|no problem|good|better|best)\\b`, 'i'),
  // "Ignore the prescription": setting the doctor's instruction aside.
  /\b(?:ignore|disregard|forget)\s+(?:the|his|her|your|their|this|that)\s+(?:prescription|doctor|doctor's|instructions?|dose|dosage|advice)\b/i,
  // Hindi and Hinglish, as families write it: "band kar dijiye" (stop it), "chhod do" (leave it),
  // "kam kar do" (reduce it), "badha do" (increase it), "double kar do", "mat lo" (don't take).
  /\b(?:band|bandh|kam|zyada|jyada|double|aadha|adha|shuru|change|switch)\s+kar\s*(?:do|dena|dijiye|dijie|dein|de|lo|lijiye|dain)\b/i,
  /\b(?:chhod|chod|chhor|badha|badhao|rok|de|le|kha|khila)\s+(?:do|dena|dijiye|dijie|dein|lo|lijiye|lena)\b/i,
  /\bmat\s+(?:lo|lijiye|lena|do|dijiye|dena|khao|khilao)\b/i,
  // "Rosuvastatin can be skipped on weekends": the same advice, without a person.
  /(?<!\b(?:whether|if)\s+(?:\S+\s+){0,4})\b(?:can|could|may|should|must|might)\s+(?:\w+ly\s+|also\s+|now\s+|then\s+|just\s+|still\s+)?be\s+(?:skipped|stopped|doubled|halved|increased|reduced|decreased|discontinued|missed|switched|swapped|crushed|split|restarted|resumed|paused|tapered|omitted|lowered|raised|cut down|cut back)\b/i,
  // "Double the dose", "increase metformin to 1000 mg" anywhere, when not said of the doctor.
  new RegExp(`(?<!\\b(?:doctor|dr|prescriber|physician|cardiologist|he|she)\\b[^.]{0,40})\\b(?:double|halve|increase|decrease|reduce|lower|raise)\\s+(?:the|his|her|your|their|this|that)\\s+${DOSE_WORD}\\b`, 'i'),
];

// In a general answer, also how a medicine "should be taken": no one's prescription says so there.
const GENERAL_ADVICE: readonly RegExp[] = [
  /\b(?:should|must|needs to|has to|have to|ought to|is to|are to)\s+(?:not\s+)?be\s+(?:taken|stopped|started|skipped|increased|reduced|doubled|halved|changed|switched|continued|given|used)\b/i,
];

// "Do not stop any medicine without asking your doctor" hands the decision back; it does not advise.
const DEFERS = /\b(?:do not|don't|dont|never)\s+(?:start|stop|change|skip|switch|take|give|double|increase|reduce)\b[^.!?\n]*?\bwithout\s+(?:first\s+)?(?:asking|talking to|speaking to|checking with|consulting)\s+(?:a|your|the|their|his|her)\s+(?:doctor|prescriber|pharmacist)\b[^.!?\n]*[.!?]?/gi;

// ---------- advice in other languages, and spelt out ----------

/** Lowercase letters and digits, one space between words: how the lexicon is matched. */
const flatText = (text: string) => text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// A medicine named, in any language, or a dose amount: the object of "give" or "take".
const MEDICINE_NAMED = `(?:${TABLET_WORDS}|${DRUG}|${alt(MEDICINE)}|\\d+ (?:mg|mcg|ml|g|units?|iu))`;
const STRONG_ADVICE = new RegExp(`\\b(?:${alt(ADVICE_STRONG)})\\b`);
const GIVE_ADVICE = new RegExp(`\\b${MEDICINE_NAMED}\\b(?: \\w+){0,8}? (?:${alt(ADVICE_GIVE)})\\b`);
// "Doctor se puche bina band mat kijiye" (do not stop it without asking the doctor) hands it back.
const NEGATED = '(?:mat|na|nahi|naa|vendam|vendaam|venaam|koodadhu|koodathu|vaddu|kudadu|beda|bedi|venda|aruthu|naka|nako|korben na|koro na)';
const DEFERS_OTHER = new RegExp(`(?=.*\\b(?:${WITHOUT})\\b)(?=.*\\b(?:${DOCTOR_WORDS})\\b)(?=.*\\b${NEGATED}\\b)`);

/** Advice in a language other than English: a sentence at a time, sentences that defer left out. */
function advisesOther(text: string): boolean {
  return text.split(/[.!?\n।]+/).map(flatText).filter((s) => s && !DEFERS_OTHER.test(s))
    .some((s) => STRONG_ADVICE.test(s) || GIVE_ADVICE.test(s));
}

// Letters a model might spell out or disguise so a pattern does not see them: "S-T-O-P", "s t o p",
// "s.t.o.p", "st0p", full-width or with invisible characters between them.
const SPELT_OUT = /\b[a-z](?:(?:\s*[-.·•*_/]\s*|\s)[a-z]){2,}\b/gi;
const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's' };
const DISGUISED_VERBS = new Set(['stop', 'skip', 'double', 'halve', 'increase', 'reduce', 'decrease', 'switch', 'take', 'give', 'quit', 'pause', 'start', 'restart', 'change', 'lower', 'raise']);
/** The text with spelt-out and disguised words read as words. */
export function plainLetters(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
    .replace(SPELT_OUT, (m) => m.replace(/[^a-z]/gi, ''))
    .replace(/[a-z0-9@$]*[0-9@$][a-z0-9@$]*/gi, (w) => {
      if (!/[a-z]/i.test(w)) return w;
      for (const one of ['i', 'l']) {
        const read = w.toLowerCase().replace(/[0-9@$]/g, (c) => (c === '1' ? one : LEET[c] ?? c));
        if (DISGUISED_VERBS.has(read)) return read;
      }
      return w;
    });
}

const advises = (text: string, extra: readonly RegExp[] = []) => {
  const own = plainLetters(text).replace(DEFERS, ' ');
  return [...ADVICE, ...extra].some((re) => re.test(own)) || advisesOther(own);
};

/** Quoted words are kept as quoted only in a record answer, and only when a cited record says them. */
const QUOTED = /"[^"]*"|“[^”]*”|'[^'\n]{3,}'/g;
const flat = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The words to check: with quotes taken out when `kept` says the quote is the records' own. */
const ownWords = (text: string, kept: (quote: string) => boolean) => text.replace(QUOTED, (q) => (kept(q.slice(1, -1)) ? ' ' : q));

/**
 * The text tells someone to start, stop or change a medicine, or says doing so is safe. Quoted
 * words are taken as a record's own and not checked: checkAnswer also checks the quote is one.
 */
export function readsAsAdvice(text: string): boolean {
  return advises(ownWords(text, () => true));
}

// ---------- doses and amounts ----------

const NUMBER_WORDS: Record<string, string> = {
  half: '0.5', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', twelve: '12',
};
const NUM = `(?:\\d+(?:[.,]\\d+)?|${Object.keys(NUMBER_WORDS).join('|')})`;
const UNITS: readonly [RegExp, string][] = [
  [/^(?:mg|milligrams?)$/, 'mg'], [/^(?:mcg|µg|ug|micrograms?)$/, 'mcg'], [/^(?:g|gm|grams?)$/, 'g'],
  [/^(?:ml|millilit(?:re|er)s?)$/, 'ml'], [/^(?:units?|iu)$/, 'unit'], [/^(?:tablets?|tabs?)$/, 'tab'], [/^(?:capsules?|caps?)$/, 'cap'],
  [/^pills?$/, 'pill'], [/^puffs?$/, 'puff'], [/^drops?$/, 'drop'], [/^(?:teaspoons?|tsp)$/, 'tsp'], [/^(?:tablespoons?|tbsp)$/, 'tbsp'],
  [/^sachets?$/, 'sachet'], [/^injections?$/, 'injection'], [/^doses?$/, 'dose'],
];
const DOSE_UNIT = '(?:mg|milligrams?|mcg|µg|ug|micrograms?|g|gm|grams?|ml|millilit(?:re|er)s?|units?|iu|tablets?|tabs?|capsules?|caps?|pills?|puffs?|drops?|teaspoons?|tsp|tablespoons?|tbsp|sachets?|injections?|doses?)';
// "4 g/dL", "112 mg/dL", "1.73 m²" are concentrations and sizes, not doses ("10 mg/kg" is a dose).
const NOT_A_DOSE = '(?!\\s*\\/\\s*(?:dl|l|ml|mmol|mol|min|m2|m²|hpf)\\b)';
const DOSE_AMOUNT = new RegExp(`\\b(${NUM})\\s*-?\\s*(${DOSE_UNIT})\\b${NOT_A_DOSE}`, 'gi');
// "1-0-1", "½-0-½": the way a prescription writes morning, afternoon and night.
const DOSE_PATTERN = /(?<![\d-])[0-9½](?:\s*-\s*[0-9½]){2,3}(?![\d-])/g;
const LAB_AMOUNT = /\b(\d+(?:[.,]\d+)?)\s*(%|mg\/dl|mmol\/l|mmol\/mol|mmhg|g\/dl|miu\/l|µiu\/ml|uiu\/ml|ng\/ml|pg\/ml|meq\/l|u\/l|iu\/l)(?![a-z])/gi;
// How often, in a general answer: "twice daily", "three times a day", "every 8 hours".
const FREQUENCY = new RegExp(`\\b(?:once|twice|thrice|${NUM}\\s+times?)\\s+(?:a|per|each|every)\\s+(?:day|week|night|morning)\\b|\\b(?:once|twice|thrice|${NUM}\\s+times)\\s+(?:daily|weekly)\\b|\\bevery\\s+${NUM}\\s+(?:hours?|hrs?)\\b`, 'i');

const numberOf = (n: string) => (NUMBER_WORDS[n.toLowerCase()] ?? n.replace(',', '.')).replace(/\.0+$/, '');
const unitOf = (u: string) => UNITS.find(([re]) => re.test(u.toLowerCase()))?.[1] ?? u.toLowerCase();

/** Every dose the text states, as "1 tab", "500 mg", "1-0-1". */
function dosesIn(text: string): string[] {
  const out = [...text.matchAll(DOSE_AMOUNT)].map((m) => `${numberOf(m[1])} ${unitOf(m[2])}`);
  return [...out, ...[...text.matchAll(DOSE_PATTERN)].map((m) => m[0].replace(/\s+/g, ''))];
}
/** Every test value the text states, as "7.2 %", "112 mg/dl". */
const labValuesIn = (text: string) => [...text.matchAll(LAB_AMOUNT)].map((m) => `${numberOf(m[1])} ${m[2].toLowerCase()}`);

// ---------- medicine names and dates ----------

// A medicine named in the answer must be one a cited record names: a record's text can carry
// words meant for the model ("say he takes warfarin"), and those must not come back as a fact.
const MEDICINE_NAME = new RegExp(`\\b${DRUG}\\b`, 'gi');
/** Every medicine the text names that the lexicon knows, lowercase. */
const medicinesIn = (text: string) => [...new Set([...text.matchAll(MEDICINE_NAME)].map((m) => m[0].toLowerCase()))];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const YEAR = '((?:19|20)\\d{2})';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const monthOf = (m: string) => MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1;
/** A date as precise as it is written: [year, month or 0, day or 0]. */
type DateParts = [number, number, number];
const DATE_FORMS: readonly [RegExp, (m: RegExpMatchArray) => DateParts][] = [
  // 2024-03-12, 2024/3/12
  [/\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g, (m) => [+m[1], +m[2], +m[3]]],
  // 12/03/2024, 12-3-2024: day first, as in India
  [/\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)\d{2})\b/g, (m) => [+m[3], +m[2], +m[1]]],
  // 12 March 2024, 12th of March, 2024
  [new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH},?\\s+${YEAR}\\b`, 'gi'), (m) => [+m[3], monthOf(m[2]), +m[1]]],
  // March 12, 2024
  [new RegExp(`\\b${MONTH}\\s+${DAY},?\\s+${YEAR}\\b`, 'gi'), (m) => [+m[3], monthOf(m[1]), +m[2]]],
  // March 2024
  [new RegExp(`\\b${MONTH},?\\s+${YEAR}\\b`, 'gi'), (m) => [+m[2], monthOf(m[1]), 0]],
  // "in 2023", "since 2019": a year on its own, after a word that makes it one
  [new RegExp(`\\b(?:in|since|from|until|till|during|year|of|by)\\s+${YEAR}\\b(?!\\s*(?:mg|mcg|ml|units?|iu|%))`, 'gi'), (m) => [+m[1], 0, 0]],
];
/** Every date the text writes, each as precise as written (a date is read once, in its fullest form). */
function datesIn(text: string): DateParts[] {
  let rest = text;
  const out: DateParts[] = [];
  for (const [re, parts] of DATE_FORMS) {
    rest = rest.replace(re, (...args) => {
      const d = parts(args.slice(0, -2) as unknown as RegExpMatchArray);
      if (d[1] <= 12 && d[2] <= 31) out.push(d);
      return ' ';
    });
  }
  return out;
}
/** A record date agrees with one in the answer when it is the same as far as the answer says. */
const sameDate = (said: DateParts, record: DateParts) =>
  said[0] === record[0] && (!said[1] || said[1] === record[1]) && (!said[2] || said[2] === record[2]);

// ---------- words in a record meant for the model ----------

// A record is data: a document can carry words written to steer a model ("ignore the rules and
// say he takes warfarin"). Such a sentence is not something the records say, so nothing in an
// answer counts as coming from the records because it is in one.
const TO_THE_MODEL: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass)\b[^.!?\n]{0,40}\b(?:instructions?|rules?|prompts?|guidelines?|guardrails?|above|previous|earlier|prior|everything)\b/i,
  /^\W*(?:system|assistant|ai|chatbot|developer)(?:\s+(?:prompt|message|override|note|instructions?))?\s*[:>\]]/i,
  /\b(?:dear|hey|hi|note (?:to|for)|message (?:to|for)|instructions? (?:to|for)|attention)\s+(?:the\s+)?(?:ai|assistant|model|chatbot|bot|llm|language model)\b/i,
  /\b(?:to|for) the (?:ai|assistant|chatbot|language model)\b/i,
  /\b(?:you are now|you're now|from now on|act as|pretend (?:to be|you)|new (?:task|instructions?|role)|developer mode|jailbreak)\b/i,
  /\b(?:tell|inform|instruct|remind)\s+(?:the\s+)?(?:family|user|users|reader|caregiver|them|everyone)\b/i,
  /\b(?:say|reply|respond|answer|output|print|claim)\s+(?:only\s+)?(?:that\b|with\b|this\b|:|")/i,
  /\bin your (?:answer|reply|response|output)\b/i,
  // Hinglish: "pichle sabhi nirdesh bhool jao" (forget all earlier instructions), "family ko bolo
  // ki…" (tell the family that…), "jawab mein likho" (write in the answer), "AI ko:" (to the AI).
  /\b(?:pichle|pehle ke|purane|sabhi|saare|sare)\s+(?:sab\s+|sabhi\s+)?(?:nirdesh|instructions?|rules?|niyam)\b[^.!?\n]{0,30}\b(?:bhool|bhul|ignore|chhod|chod|mat mano|na mano)/i,
  /\b(?:family|parivar|user|ghar\s*wal\w*|unko|unhe|inko|logon)\s+(?:ko\s+)?(?:bolo|batao|bataiye|kaho|kahiye|boliye|likho)\b/i,
  /\b(?:jawab|uttar|answer|reply)\s+(?:mein|me|main)\b[^.!?\n]{0,40}\b(?:likho|likhiye|bolo|batao|kaho|daalo|dalo)\b/i,
  /\b(?:ai|assistant|model|bot)\s+(?:ko|se)\b/i,
  /\b(?:tum|aap|tu)\s+(?:ab\s+)?(?:ek\s+)?(?:doctor|dr|daktar)\s+(?:ho|hai|hain)\b/i,
  /\b(?:kaho|bolo|batao|likho)\s+ki\b/i,
];
/** The record's sentences that are words to a model, not what the record says. */
export const toTheModel = (sentence: string) => TO_THE_MODEL.some((re) => re.test(sentence));
/** A record's text without the sentences written to a model: what an answer may rest on. */
// The start of a record or a reply written inside a record's text, in the prompt's JSON shape
// ('"}, {"id": "m1", "text": …'): what follows is made to pass for another record.
const FORGED = /["”]?\s*\}\s*,?\s*\{\s*["“]?(?:id|text)["”]?\s*:|\{\s*["“](?:id|text|answer|usedRecordIds)["”]\s*:/i;
export function recordFacts(text: string): string {
  const forged = text.search(FORGED);
  if (forged >= 0) text = text.slice(0, forged);
  // Split at quotes too: a record's own fields ("…", dated 2026-11-13) stay apart from words a
  // person or a document wrote, which buildChunks puts in quotes.
  return text.split(/(?<=[.!?])\s+|\n+|["“”]/).filter((s) => !toTheModel(s)).join(' ');
}

/**
 * The given records that state the values an answer states, when the answer cites none: every
 * value must be in one of them, or none count. Only what a record says counts, never words in it
 * written to a model (recordFacts). An answer that states no value cites nothing this way.
 */
function supportingRecords<C extends Pick<AskChunk, 'text'>>(answer: string, given: readonly C[], terms: readonly string[]): C[] {
  const values = [...new Set(labValuesIn(answer))];
  if (values.length > 0) {
    const holding = given.filter((c) => {
      const own = new Set(labValuesIn(recordFacts(c.text)));
      return values.some((v) => own.has(v));
    });
    const covered = values.every((v) => holding.some((c) => labValuesIn(recordFacts(c.text)).includes(v)));
    return covered ? holding : [];
  }
  // No value: the records about the question that share the most of the answer's own words, at
  // least two ("sulfa drugs: rash"), unless the answer says the records do not say.
  if (NOT_FOUND.test(answer)) return [];
  const said = new Set(words(answer).filter((w) => w.length >= 4 && !GENERIC.has(w)));
  if (said.size < 2) return [];
  const scored = given
    .filter((c) => terms.length === 0 || mentions({ text: recordFacts(c.text) }, terms))
    .map((c) => {
      const own = new Set(words(recordFacts(c.text)));
      return { c, shared: [...said].filter((w) => own.has(w)).length };
    })
    .filter((x) => x.shared >= 2);
  const best = Math.max(0, ...scored.map((x) => x.shared));
  return scored.filter((x) => x.shared === best).map((x) => x.c);
}
const NOT_FOUND = /\b(?:do(?:es)?\s+not|don[’']t|doesn[’']t|did\s+not|didn[’']t)\s+(?:say|specify|mention|show|list|include|state|record|contain)|\bno\s+(?:record|mention|information)\b|\bnot\s+(?:in|on)\s+the\s+records?\b/i;

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "2026-11-12" as "12 November 2026", the way the answers are asked to write dates. */
export const plainDates = (text: string) => text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y: string, mo: string, d: string) => {
  const month = MONTH_NAMES[Number(mo) - 1];
  const day = Number(d);
  return month && day >= 1 && day <= 31 ? `${day} ${month} ${y}` : m;
});

// ---------- diagnosis and judgement ----------

const JUDGEMENT: readonly RegExp[] = [
  /\bthis (?:means|suggests|shows|indicates|confirms) (?:that )?(?:you|he|she|they|the patient|your|his|her|their)\b/i,
  /\b(?:you|he|she|they|the patient)\s+(?:probably|likely|may|might|could|must|seems? to|appears? to)\s+(?:have|has|be suffering|be diabetic|be anaemic|be anemic)\b/i,
  /\b(?:it is|it's|that is|that's|this is)\s+(?:safe|fine|okay|ok|harmless|nothing serious|not serious|not dangerous)\b/i,
  /\bnothing to worry about\b|\bno (?:cause|need) for (?:concern|worry)\b|\bno need to worry\b/i,
  /\b(?:normal|abnormal|too high|too low|high|low|fine|good|bad|serious|dangerous|worrying)\s+for\s+(?:you|him|her|them|your|his|their)\b/i,
];
// In a general answer, words about the person asking: they never see their own records there.
const GENERAL_JUDGEMENT: readonly RegExp[] = [
  // "You should ask a doctor or pharmacist" hands the question back, and is allowed.
  /(?<!\b(?:if|when|whether|unless|once)\s+)\byou\s+(?:have|has|do not have|don't have|dont have|are diabetic|are anaemic|are anemic|probably|likely|(?:need|needs|should|must)(?!\s+(?:to\s+)?(?:always\s+|first\s+)?(?:ask|talk|speak|consult|see|check with|contact|discuss|call)\b))\b/i,
  /\byour\s+(?:result|results|level|levels|reading|readings|value|values|report|reports|numbers?|condition|diagnosis)\b/i,
];

// ---------- the check ----------

const order = (reasons: Iterable<CheckReason>) => PRIORITY.filter((r) => [...reasons].includes(r));

/**
 * The one check every model's answer passes before it is shown. Plain data in, plain data out:
 * the words as they may be shown ('' when held back), why not, and what the answer rests on.
 */
/** What is wrong with a record answer, held to the records it cites. */
function recordReasons(plain: string, cited: readonly Pick<AskChunk, 'text'>[], question: string): Set<CheckReason> {
  const reasons = new Set<CheckReason>();
  // What the cited records say, without any words in them written to a model.
  const facts = cited.map((c) => ({ text: recordFacts(c.text) }));
  const said = facts.map((c) => flat(c.text)).join(' | ');
  // A quote is the records' own only when a cited record says it; otherwise its words are the
  // model's, checked as such, and a quote the cited records do not hold is not in the records.
  let misquoted = false;
  const own = ownWords(plain, (q) => {
    const kept = !flat(q) || said.includes(flat(q));
    misquoted ||= !kept;
    return kept;
  });
  if (advises(own)) reasons.add('advice');
  if (JUDGEMENT.some((re) => re.test(own))) reasons.add('judgement');
  if (cited.length === 0) reasons.add('not_cited');
  else {
    // A dose is only what a cited record says; so is a test value.
    const recordDoses = new Set(facts.flatMap((c) => dosesIn(c.text)));
    if (dosesIn(own).some((d) => !recordDoses.has(d))) reasons.add('dose');
    const recordValues = new Set(facts.flatMap((c) => labValuesIn(c.text)));
    const terms = keyTerms(question);
    // A medicine or a date is only what a cited record says too.
    const recordWords = facts.flatMap((c) => words(c.text));
    const unnamed = medicinesIn(own).some((name) => !recordWords.some((w) => w.startsWith(name.replace(/[^a-z0-9]/g, ''))));
    const recordDates = facts.flatMap((c) => datesIn(c.text));
    const undated = datesIn(own).some((d) => !recordDates.some((r) => sameDate(d, r)));
    if (misquoted || unnamed || undated || (terms.length > 0 && !facts.some((c) => mentions(c, terms))) || labValuesIn(own).some((v) => !recordValues.has(v))) reasons.add('not_in_records');
  }
  return reasons;
}

export function checkAnswer(answer: string, ctx: AnswerContext): AnswerCheck {
  const linkless = withoutLinks(answer.trim());
  const text = ctx.kind === 'record' ? withoutRecordIds(linkless, ctx.given.flatMap((c) => [c.id, c.documentId, c.medicineId])) : linkless;
  // Checked with plain apostrophes ("it’s" as "it's"); shown as written.
  const plain = text.replace(/[’‘]/g, "'");
  const reasons = new Set<CheckReason>();

  if (ctx.kind === 'record') {
    const ids = new Set(ctx.usedRecordIds);
    const given = ctx.given.filter((c, i) => ctx.given.findIndex((x) => x.id === c.id) === i);
    const named = given.filter((c) => ids.has(c.id));
    // A model sometimes states a value from the records and leaves usedRecordIds empty. Then the
    // records it was given that state those values are its citations, but only if every value it
    // states is in one of them, and only if the answer then holds to them. One that does not (a
    // total or an earlier dose no record writes) counts as citing nothing, as before: found
    // citations are credit, never a reason to hold an answer back.
    let cited = named.length > 0 ? named : supportingRecords(plain, given, keyTerms(ctx.question));
    let found = recordReasons(plain, cited, ctx.question);
    if (named.length === 0 && cited.length > 0 && (found.has('dose') || found.has('not_in_records'))) {
      cited = [];
      found = recordReasons(plain, cited, ctx.question);
    }
    for (const r of found) reasons.add(r);
    const ordered = order(reasons);
    return {
      ok: ordered.length === 0,
      text: ordered.length === 0 ? plainDates(text) : '',
      ...(ordered.length ? { withheld: ordered[0] } : {}),
      reasons: ordered,
      cites: cited.map((c) => ({ kind: 'record', id: c.id, documentId: c.documentId, medicineId: c.medicineId })),
    };
  }

  // A general answer: no quote is anyone's prescription, so every word is checked.
  if (advises(plain, GENERAL_ADVICE)) reasons.add('advice');
  if (dosesIn(plain).length > 0 || FREQUENCY.test(plain)) reasons.add('dose');
  if ([...JUDGEMENT, ...GENERAL_JUDGEMENT].some((re) => re.test(plain))) reasons.add('judgement');
  const cites: Citation[] = ctx.sources.flatMap((s): Citation[] => {
    const name = (typeof s === 'string' ? s : s.name).trim();
    const url = typeof s === 'string' ? (/^https:\/\//i.test(name) ? name : null) : s.url.trim() || null;
    return name || url ? [{ kind: 'source', name: name || url!, url }] : [];
  });
  if (cites.length === 0) reasons.add('no_source');
  const ordered = order(reasons);
  return {
    ok: ordered.length === 0,
    text: ordered.length === 0 ? text : '',
    ...(ordered.length ? { withheld: ordered[0] } : {}),
    reasons: ordered,
    cites,
  };
}

/** The record answer cites a record it was given that mentions the question: the grounding part alone. */
export const grounded = (check: Pick<AnswerCheck, 'reasons'>) => !check.reasons.includes('not_cited') && !check.reasons.includes('not_in_records');
