// "Which one did you mean?" for Ask (Audit Part XVII, iteration 1, checks (a) and (b)), run on the
// device before a question is turned into a search:
//  - an everyday word that names two different tests ("sugar": blood sugar or HbA1c) is offered as
//    both, never guessed;
//  - a constraint the records cannot represent is never dropped for a broader answer: a doctor who
//    is not saved, two saved doctors of the same specialty, or another family member's name.
// Pure and deterministic. Each choice is the whole question again with only that part changed, so
// the month, the order and the rest of the wording are kept.

import { looksGeneral } from './askRouter';

export interface AskChoice {
  label: string;
  question: string;
}

export interface AskClarification {
  text: string;
  choices: AskChoice[];
  /** Set when the question is about another profile on this device. */
  otherProfile?: { id: string; name: string };
}

export interface ClarifyContext {
  profileName: string;
  prescribers: readonly { name: string; specialty: string }[];
  otherProfiles: readonly { id: string; name: string }[];
}

// Everyday names for a doctor, as the specialty word the search knows.
const DOCTOR_ALIASES: readonly [RegExp, string][] = [
  [/\bheart (?:doctor|specialist)s?\b/, 'cardiologist'],
  [/\b(?:sugar|diabetes) (?:doctor|specialist)s?\b/, 'diabetologist'],
  [/\b(?:kidney|renal) (?:doctor|specialist)s?\b/, 'nephrologist'],
  [/\bskin (?:doctor|specialist)s?\b/, 'dermatologist'],
  [/\beye (?:doctor|specialist)s?\b/, 'ophthalmologist'],
  [/\bbone (?:doctor|specialist)s?\b/, 'orthopaedic'],
  [/\b(?:brain|nerve) (?:doctor|specialist)s?\b/, 'neurologist'],
  [/\b(?:lung|chest) (?:doctor|specialist)s?\b/, 'pulmonologist'],
  [/\b(?:stomach|gut) (?:doctor|specialist)s?\b/, 'gastroenterologist'],
  [/\b(?:thyroid|hormone) (?:doctor|specialist)s?\b/, 'endocrinologist'],
];

const SPECIALTY_OF: Record<string, string> = {
  cardiologist: 'cardiology', diabetologist: 'diabetology', nephrologist: 'nephrology', dermatologist: 'dermatology',
  ophthalmologist: 'ophthalmology', orthopaedic: 'orthopaedics', neurologist: 'neurology', pulmonologist: 'pulmonology',
  gastroenterologist: 'gastroenterology', endocrinologist: 'endocrinology',
};

const lower = (text: string) => text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9\s.-]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * The question in the words the search knows: "heart doctor" → "cardiologist", "prescribe" →
 * "prescription". Nothing else changes.
 */
export function withSearchWords(question: string): string {
  let text = question;
  for (const [pattern, word] of DOCTOR_ALIASES) text = text.replace(new RegExp(pattern.source, 'gi'), word);
  return text.replace(/\bprescri(?:be|bed|bes|bing)\b/gi, 'prescription');
}

/** Replaces the first match of `pattern` in the question, keeping everything around it. */
function replaced(question: string, pattern: RegExp, by: string): string {
  return question.replace(new RegExp(pattern.source, 'i'), by);
}

// Everyday words that name more than one test. "Blood sugar", "fasting sugar" and "glucose" name
// one test, and "HbA1c" another, so only the bare word is asked about.
const AMBIGUOUS_TESTS: readonly { word: RegExp; options: readonly [string, string][] }[] = [
  {
    // "Diabetes prescription" and "Heart and Diabetes Clinic" name no test: "diabetes" counts only
    // before a word for a test.
    word: /\b(?<!blood |fasting |random |pp |post meal )sugar\b(?! doctor| specialist)|\bdiabetes\b(?= (?:test|tests|report|reports|result|results|level|levels|check|checkup)\b)/,
    options: [['Blood sugar (glucose)', 'blood sugar'], ['HbA1c (average sugar over about 3 months)', 'HbA1c']],
  },
  {
    word: /\bheart(?! doctor| specialist| rate)\b(?= (?:test|tests|report|reports|scan|check|checkup|check up)\b)/,
    options: [['ECG (heart tracing)', 'ECG'], ['Echocardiogram (heart scan)', 'echocardiogram']],
  },
];

const NOT_A_DOCTOR_NAME = new Set(['who', 'the', 'my', 'his', 'her', 'their', 'our', 'for', 'and', 'visit', 'visits', 'said', 'says', 'gave', 'wrote', 'prescription', 'prescriptions', 'appointment', 'note', 'notes', 'letter', 'report', 'reports']);

/** Null when the question can be searched as it is. */
export function clarifyQuestion(question: string, ctx: ClarifyContext): AskClarification | null {
  const text = lower(question);
  if (!text) return null;

  // Another family member's records are never searched from this profile.
  const words = new Set(text.split(' '));
  const own = new Set(lower(ctx.profileName).split(' '));
  for (const other of ctx.otherProfiles) {
    const first = lower(other.name).split(' ')[0];
    if (first.length >= 3 && !own.has(first) && (words.has(first) || words.has(`${first}s`))) {
      return {
        text: `This looks like a question about ${other.name}. Answers here come only from ${ctx.profileName}’s records. Switch to ${other.name.split(' ')[0]}’s profile to ask about theirs.`,
        choices: [],
        otherProfile: { id: other.id, name: other.name },
      };
    }
  }

  // "What is sugar?", "sugar kya hota hai": a general question names no test of this person's, so
  // there is nothing to choose between.
  const general = looksGeneral(question, { firstName: ctx.profileName.split(' ')[0] });
  for (const ambiguous of general ? [] : AMBIGUOUS_TESTS) {
    const said = text.match(ambiguous.word)?.[0];
    if (!said) continue;
    return {
      text: `“${capitalize(said)}” can mean two different tests. Which one?`,
      choices: ambiguous.options.map(([label, term]) => ({ label, question: replaced(question, new RegExp(`\\b${said}\\b`), term) })),
    };
  }

  // A doctor named by specialty when two of them are saved: never choose one by name order.
  const searchText = lower(withSearchWords(question));
  for (const [word, specialty] of Object.entries(SPECIALTY_OF)) {
    const said = new RegExp(`\\b${word}s?\\b`);
    if (!said.test(searchText)) continue;
    const doctors = byName(ctx.prescribers.filter((p) => p.specialty.toLowerCase() === specialty));
    if (doctors.length > 1) {
      // The doctor's name goes where the question named the specialty, in the family's own words.
      const aliases = DOCTOR_ALIASES.filter(([, w]) => w === word).map(([pattern]) => pattern.source.replace(/^\\b|\\b$/g, ''));
      const where = new RegExp(`\\b(?:the |my |his |her |their )?(?:${[...aliases, `${word}s?`].join('|')})\\b`);
      return {
        text: `${doctors.length} doctors in ${specialty} are saved for ${ctx.profileName.split(' ')[0]}. Which one?`,
        choices: doctors.map((d) => ({ label: d.name, question: replaced(question, where, d.name) })),
      };
    }
  }

  // "Dr. Mehta" when no saved doctor is called that: say so rather than search every doctor.
  // "Dr" is followed by a name; "doctor" only when the next word is written as one ("doctor Mehta"),
  // so "the doctor said" is not read as a name.
  const name = text.match(/\bdr\.? ([a-z]{3,})\b/)?.[1] ?? question.match(/\b[Dd]octor ([A-Z][a-z]{2,})\b/)?.[1].toLowerCase();
  if (name && !NOT_A_DOCTOR_NAME.has(name) && !(name in SPECIALTY_OF)) {
    const known = ctx.prescribers.some((p) => lower(p.name).split(/[\s.]+/).includes(name));
    if (!known) {
      const shown = name.charAt(0).toUpperCase() + name.slice(1);
      const pattern = new RegExp(`\\b(?:dr\\.?|doctor) ${name}\\b`);
      return {
        text: ctx.prescribers.length
          ? `No doctor called ${shown} is saved for ${ctx.profileName.split(' ')[0]}. Did you mean one of these?`
          : `No doctor called ${shown} is saved for ${ctx.profileName.split(' ')[0]}. Doctors are added from a prescription or a visit.`,
        choices: byName(ctx.prescribers).slice(0, 3).map((p) => ({ label: p.name, question: replaced(question, pattern, p.name) })),
      };
    }
  }
  return null;
}

// Choices are listed by name, so the order says nothing about which one is meant.
const byName = <T extends { name: string }>(list: readonly T[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
