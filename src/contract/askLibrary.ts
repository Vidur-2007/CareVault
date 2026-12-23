// Ask: general questions about common tests ("What is HbA1c?"), answered from a small library
// bundled with the app. Deterministic and offline: nothing is looked up, sent or logged, and a
// general question never reads the person's records. Each card says what a test is, in plain
// words written for CareVault from a named public source. No card says what a result means for
// someone, gives a target, or says anything about starting, stopping or changing a medicine; and
// each card passes the same answer check as a model's answer before it is shown (answerCheck.ts).
import { checkAnswer } from './answerCheck';
import type { AskAnswer, LibraryCard } from './types';

export interface LibraryTopic extends LibraryCard {
  /** Words people use for it, lowercase. The first is the one offered when a word is misspelt. */
  aliases: readonly string[];
  /** After this date the card is not shown until it is checked again. */
  checkBy: string;
}

const MEDLINEPLUS = 'MedlinePlus, U.S. National Library of Medicine';
const WRITTEN = '2026-12-21';
const CHECK_BY = '2027-12-21';
const card = (t: Omit<LibraryTopic, 'writtenOn' | 'checkBy' | 'reviewed'>): LibraryTopic => ({ ...t, writtenOn: WRITTEN, checkBy: CHECK_BY, reviewed: false });

export const LIBRARY: readonly LibraryTopic[] = [
  card({
    id: 'hba1c',
    title: 'HbA1c',
    aliases: ['hba1c', 'hb a1c', 'a1c', 'glycated haemoglobin', 'glycated hemoglobin', 'glycosylated haemoglobin', 'glycosylated hemoglobin'],
    summary: [
      'HbA1c is a blood test that shows the average level of sugar (glucose) in the blood over roughly the past two to three months.',
      'It measures how much of the haemoglobin in red blood cells has glucose attached. It is usually reported as a percentage, sometimes also in mmol/mol.',
      'It is different from a blood glucose test, which shows the level at the moment the sample is taken.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/hemoglobin-a1c-hba1c-test/' }],
  }),
  card({
    id: 'lipid_profile',
    title: 'Lipid profile',
    aliases: ['lipid profile', 'lipid panel', 'lipid test', 'cholesterol test', 'cholesterol', 'ldl', 'ldl cholesterol', 'hdl', 'hdl cholesterol', 'triglycerides', 'triglyceride', 'vldl'],
    summary: [
      'A lipid profile is a blood test that measures fats (lipids) in the blood.',
      'It usually reports total cholesterol, LDL cholesterol, HDL cholesterol and triglycerides, and sometimes VLDL and ratios between them. LDL is often called “bad” cholesterol and HDL “good” cholesterol.',
      'Some labs ask for fasting before the sample is taken. The report usually says whether it was a fasting sample.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/cholesterol-levels/' }],
  }),
  card({
    id: 'tsh',
    title: 'TSH (thyroid stimulating hormone)',
    aliases: ['tsh', 'thyroid stimulating hormone', 'thyroid profile', 'thyroid function test', 'thyroid test', 'free t4', 'ft4', 't3', 't4'],
    summary: [
      'TSH stands for thyroid stimulating hormone. It is made by the pituitary gland at the base of the brain and tells the thyroid gland how much thyroid hormone to make.',
      'A TSH blood test is often the first test of how the thyroid is working. It may be done with free T4 and T3, the thyroid hormones themselves.',
      'It is usually reported in μIU/mL or mIU/L.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/tsh-thyroid-stimulating-hormone-test/' }],
  }),
  card({
    id: 'blood_pressure',
    title: 'Blood pressure',
    aliases: ['blood pressure', 'bp', 'systolic', 'diastolic', 'blood pressure reading'],
    summary: [
      'Blood pressure is the force of blood pushing against the walls of the arteries as the heart pumps.',
      'It is written as two numbers in mmHg, one over the other. The first (systolic) is the pressure while the heart beats. The second (diastolic) is the pressure between beats.',
      'A reading can change through the day, with activity, stress, posture and the way it is measured.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/ency/article/007490.htm' }],
  }),
  card({
    id: 'blood_glucose',
    title: 'Blood glucose (blood sugar) test',
    aliases: ['blood glucose', 'blood sugar', 'glucose', 'glucose test', 'fasting blood sugar', 'fasting glucose', 'fbs', 'ppbs', 'post prandial', 'postprandial', 'random blood sugar', 'rbs'],
    summary: [
      'A blood glucose test measures the amount of sugar (glucose) in the blood at the time the sample is taken.',
      'A fasting test is taken after not eating for about 8 hours. A post-meal (post-prandial) test is taken about 2 hours after a meal. A random test can be taken at any time. In India it is usually reported in mg/dL.',
      'It is different from HbA1c, which shows an average over about three months.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/blood-glucose-test/' }],
  }),
  card({
    id: 'cbc',
    title: 'Complete blood count (CBC)',
    aliases: ['cbc', 'complete blood count', 'complete blood picture', 'haemogram', 'hemogram', 'haemoglobin', 'hemoglobin', 'hb', 'platelets', 'platelet count', 'wbc', 'rbc'],
    summary: [
      'A complete blood count (CBC) counts the cells in the blood: red blood cells, which carry oxygen; white blood cells, which help fight infection; and platelets, which help blood clot.',
      'It also reports haemoglobin, the protein in red blood cells that carries oxygen, and often haematocrit and the size of the red cells.',
    ],
    sources: [
      { name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/' },
      { name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/hemoglobin-test/' },
    ],
  }),
  card({
    id: 'kidney_function',
    title: 'Creatinine and kidney function tests',
    aliases: ['creatinine', 'serum creatinine', 'kidney function test', 'kidney function', 'kft', 'rft', 'renal function test', 'renal function', 'egfr', 'gfr', 'urea', 'blood urea', 'bun'],
    summary: [
      'Creatinine is a waste product made by the muscles and removed from the blood by the kidneys. A creatinine blood test, often with urea, is part of a kidney function test.',
      'Labs often use creatinine with age and sex to calculate the eGFR (estimated glomerular filtration rate), an estimate of how well the kidneys filter the blood, reported in mL/min/1.73 m².',
    ],
    sources: [
      { name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/creatinine-test/' },
      { name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/estimated-glomerular-filtration-rate-egfr-and-gfr-tests/' },
    ],
  }),
  card({
    id: 'liver_function',
    title: 'Liver function tests (LFT)',
    aliases: ['liver function test', 'liver function tests', 'liver function', 'lft', 'sgpt', 'sgot', 'alt', 'ast', 'bilirubin', 'alkaline phosphatase', 'albumin'],
    summary: [
      'Liver function tests are a group of blood tests that measure enzymes, proteins and other substances made or handled by the liver.',
      'They commonly include ALT (also called SGPT), AST (also called SGOT), alkaline phosphatase, bilirubin and albumin.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/liver-function-tests/' }],
  }),
  card({
    id: 'urine_routine',
    title: 'Urine routine examination',
    aliases: ['urine routine', 'urine routine examination', 'urine examination', 'urinalysis', 'urine analysis', 'urine test', 'urine r m'],
    summary: [
      'A urine routine examination (urinalysis) checks a urine sample in three ways.',
      'It looks at the colour and clarity, uses a dipstick to test for substances such as sugar, protein and blood, and looks under a microscope for cells, crystals and other particles.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/ency/article/003579.htm' }],
  }),
  card({
    id: 'ecg',
    title: 'ECG (electrocardiogram)',
    aliases: ['ecg', 'ekg', 'electrocardiogram'],
    summary: [
      'An electrocardiogram (ECG or EKG) records the electrical activity of the heart through small sticky pads placed on the chest, arms and legs.',
      'It takes a few minutes and is painless. It shows the heart rate and rhythm, and the pattern of the heart’s electrical signals as waves.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/lab-tests/electrocardiogram/' }],
  }),
  card({
    id: 'echo',
    title: 'Echocardiogram (echo)',
    aliases: ['echocardiogram', 'echo', '2d echo', 'echo test'],
    summary: [
      'An echocardiogram (echo, or 2D echo) uses ultrasound to make moving pictures of the heart.',
      'It shows the size and shape of the heart, how its chambers and valves are working, and how well it pumps. A probe is moved over the chest. It uses sound waves, not radiation.',
    ],
    sources: [{ name: MEDLINEPLUS, url: 'https://medlineplus.gov/ency/article/003869.htm' }],
  }),
];

export interface LibraryContext {
  today: string;
  /** The person's first name: a question naming them is about them, not general. */
  firstName?: string;
  /** Medicines in this person's records: a question about one is about their records. */
  medicineNames?: readonly string[];
  library?: readonly LibraryTopic[];
}

const normalize = (text: string) => text.toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A general question: "What is …", "What does … stand for", "Explain …", "Tell me about …".
const GENERAL = /^(?:what is|what s|whats|what are|what does|what do|what is meant by|explain|tell me about|define|meaning of|information about|info on)\b\s*(.*)$/;
const GENERAL_TAIL = /\b(?:stand for|stands for|mean|means|measure|measures|show|shows|check|checks|test for|tell|do|does)\s*$/;
const FILLER = /\b(?:a|an|the|test|tests|blood test|term|word|called|is|are|please)\b/g;
// About this person: their results, their reports, a pronoun.
const PERSONAL = /\b(?:my|his|her|their|our|me|him|he|she|they|i|we|dad|mom|mum|father|mother|son|daughter|wife|husband|last|latest|recent|previous|current|result|results|report|reports|record|records|value|values|level|levels|reading|readings|was|were|prescriptions?|medicines?|medications?|tablets?|doctor|doctors|visit|visits|saved|say|says|said)\b/;
// The general part of a mixed question: "… and what the test measures", "what is a lipid panel".
const GENERAL_PART = /\band what\b|\bwhat (?:the|this|that) (?:test|tests|it)\b|\bwhat (?:is|are|does) (?:a|an|the)\b|\bwhat (?:it|the test) (?:is|measures|means)\b/;

/** Cards for the topics the text names, at most two, in the library's order. */
function topicsIn(text: string, library: readonly LibraryTopic[]): LibraryTopic[] {
  return library.filter((t) => t.aliases.some((a) => new RegExp(`\\b${escape(a)}\\b`).test(text))).slice(0, 2);
}

/** How a test name is usually written: 'hba1c' → 'HbA1c', 'tsh' → 'TSH', 'creatinine' as it is. */
const WRITTEN_AS: Record<string, string> = { hba1c: 'HbA1c', egfr: 'eGFR', gfr: 'GFR', a1c: 'A1c', ft4: 'FT4' };
const writtenAs = (alias: string) => WRITTEN_AS[alias] ?? (alias.length <= 4 && !alias.includes(' ') ? alias.toUpperCase() : alias);

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row[j];
      row[j] = next;
    }
  }
  return row[b.length];
}

/**
 * A misspelt test name ("HbA1x"): up to three topics it may be, each with the whole question
 * again and only that word changed. Only test names are offered, never a medicine.
 */
function misspelt(question: string, library: readonly LibraryTopic[]): { word: string; choices: { label: string; question: string }[] } | null {
  for (const word of normalize(question).split(' ')) {
    // Short names ('alt', 'tsh') are too close to ordinary words ('last', 'this') to guess at.
    if (word.length < 5) continue;
    const near = library
      .map((t) => {
        const scored = t.aliases.filter((a) => !a.includes(' ') && a.length >= 5).map((a) => ({ a, d: editDistance(a, word) })).sort((x, y) => x.d - y.d);
        return { t, ...scored[0] };
      })
      .filter(({ d }) => d > 0 && d <= (word.length >= 7 ? 2 : 1))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    if (near.length === 0) continue;
    const original = new RegExp(`\\b${escape(word)}\\b`, 'i');
    return {
      word: original.exec(question)?.[0] ?? word,
      choices: near.map(({ t, a }) => ({ label: t.title, question: question.replace(original, writtenAs(a)) })),
    };
  }
  return null;
}

const empty = { query: null, documents: [], questions: [], medicines: [] };

/** The card passes the answer check every answer passes: no advice, no dose, no diagnosis, a source. */
export const cardPasses = (card: LibraryCard, question: string) =>
  checkAnswer([card.title, ...card.summary].join('\n'), { kind: 'general', question, sources: card.sources }).ok;

/** The cards that pass the answer check, and how many did not (never shown). */
function checked(cards: readonly LibraryTopic[], question: string): { cards: LibraryTopic[]; held?: number } {
  const pass = cards.filter((c) => cardPasses(c, question));
  return pass.length === cards.length ? { cards: pass } : { cards: pass, held: cards.length - pass.length };
}

/**
 * A general question about a test, answered from the library alone: no record is read. null when
 * the question is about this person, or is not a general question.
 */
export function generalAnswer(question: string, ctx: LibraryContext): AskAnswer | null {
  const library = ctx.library ?? LIBRARY;
  const text = normalize(question);
  const general = GENERAL.exec(text);
  if (!general) return null;
  const personal = PERSONAL.test(text) || (!!ctx.firstName && new RegExp(`\\b${escape(normalize(ctx.firstName))}\\b`).test(text));
  const medicine = (ctx.medicineNames ?? []).some((m) => {
    const name = normalize(m).split(' ')[0];
    return name.length >= 3 && new RegExp(`\\b${escape(name)}\\b`).test(text);
  });
  if (personal || medicine) return null;
  const topic = general[1].replace(GENERAL_TAIL, '').replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  const found = topicsIn(text, library);
  const current = found.filter((t) => t.checkBy >= ctx.today);
  if (current.length > 0) {
    const library = checked(current, question);
    return library.cards.length > 0
      ? { ...empty, understood: true, kind: 'library', interpretedAs: 'General information', text: 'General information, not about anyone’s own results.', library }
      : { ...empty, understood: true, kind: 'library', interpretedAs: 'General information', text: `CareVault’s information about ${current[0].title} did not pass the answer check, so it is not shown. A doctor or pharmacist can help with it.`, library };
  }
  if (found.length > 0) {
    return { ...empty, understood: true, kind: 'library', interpretedAs: 'General information', library: { cards: [] }, text: `CareVault’s information about ${found[0].title} is due to be checked again, so it is not shown.` };
  }
  const typo = misspelt(question, library);
  if (typo) {
    return { ...empty, understood: true, kind: 'clarify', interpretedAs: '', text: `“${typo.word}” is not a test CareVault knows. Did you mean one of these?`, choices: typo.choices };
  }
  if (!topic) return null;
  return {
    ...empty,
    understood: true,
    kind: 'library',
    interpretedAs: 'General information',
    library: { cards: [] },
    text: `CareVault has no information about “${topic}” yet. It can explain common tests such as HbA1c, a lipid profile, TSH or blood pressure.`,
  };
}

/**
 * Adds the library to an answer about this person's records: a mixed question ("my last HbA1c
 * and what the test measures") gets the card in its own section. A question not understood
 * because a test name is misspelt is asked back with the likely names.
 */
export function withLibrary(answer: AskAnswer, question: string, ctx: LibraryContext): AskAnswer {
  const library = ctx.library ?? LIBRARY;
  const text = normalize(question);
  // Not understood, or searched without the test the question names because it is misspelt:
  // asked back rather than answered more broadly than asked.
  if (answer.kind === 'not_understood' || (answer.kind === 'documents' && !answer.query?.testName && !answer.labs)) {
    const typo = misspelt(question, library);
    if (answer.kind === 'documents' && !typo) return withCards(answer, text, library, ctx.today);
    return typo
      ? { ...answer, ...empty, understood: true, kind: 'clarify', interpretedAs: '', text: `“${typo.word}” is not a test CareVault knows. Did you mean one of these?`, choices: typo.choices }
      : answer;
  }
  return answer.kind === 'documents' ? withCards(answer, text, library, ctx.today) : answer;
}

function withCards(answer: AskAnswer, text: string, library: readonly LibraryTopic[], today: string): AskAnswer {
  if (!GENERAL_PART.test(text)) return answer;
  const cards = checked(topicsIn(text, library).filter((t) => t.checkBy >= today), text);
  return cards.cards.length || cards.held ? { ...answer, library: cards } : answer;
}
