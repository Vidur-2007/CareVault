// The checks Ask runs on the device before anything else (Audit Part XVII, iteration 1):
//  - a possible emergency interrupts everything, from the new message alone or together with the
//    message asked just before it ("I just swallowed some tablets" then "All of them");
//  - a request for the doctor's judgement (a dose, stopping, swapping, safety, what a result
//    means) is handed to the doctor as a question, never answered.
// Pure and deterministic: fixed patterns, no model, nothing leaves the device.

/** The single emergency number in India (ERSS), and the ambulance number used in most states. */
export const EMERGENCY_NUMBER = '112';
export const AMBULANCE_NUMBER = '108';
/** The emergency number in the United States and Canada, for families who live there. */
export const US_EMERGENCY_NUMBER = '911';

/** Every emergency number CareVault shows, in the order shown, with what each is for. */
export const EMERGENCY_NUMBERS: readonly { number: string; label: string; call: string }[] = [
  { number: EMERGENCY_NUMBER, label: 'Emergency, India', call: `Call ${EMERGENCY_NUMBER}` },
  { number: AMBULANCE_NUMBER, label: 'Ambulance, India', call: `Call ${AMBULANCE_NUMBER} for an ambulance` },
  { number: US_EMERGENCY_NUMBER, label: 'Emergency, US and Canada', call: `Call ${US_EMERGENCY_NUMBER} (US)` },
];

/** "Call 112 for emergency help or 108 for an ambulance in India, or 911 in the US." */
export const EMERGENCY_CALL_TEXT = `Call ${EMERGENCY_NUMBER} for emergency help or ${AMBULANCE_NUMBER} for an ambulance in India, or ${US_EMERGENCY_NUMBER} in the US.`;

export type UrgentTopic =
  | 'breathing' | 'chest_pain' | 'unconscious' | 'overdose' | 'poisoning' | 'bleeding' | 'stroke' | 'seizure' | 'self_harm' | 'allergic_reaction';

// Words that matter for an emergency, so a misspelling ("brethe", "unconcious") is still caught.
const URGENT_WORDS = [
  'breathe', 'breathing', 'breath', 'breathless', 'choking', 'unconscious', 'unresponsive', 'collapsed', 'fainted', 'overdose',
  'swallowed', 'tablets', 'bleeding', 'seizure', 'convulsion', 'convulsions', 'suicide', 'suicidal', 'poison', 'poisoned',
  'anaphylaxis', 'stroke', 'chest',
];

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** Lowercase words, with apostrophes dropped ("can't" → "cant") and urgent words spelt right. */
export function canonicalWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (word.length < 5 || URGENT_WORDS.includes(word)) return word;
      const near = URGENT_WORDS.find((u) => Math.abs(u.length - word.length) <= 1 && editDistance(u, word) <= (word.length >= 8 ? 2 : 1));
      return near ?? word;
    })
    .join(' ');
}

const URGENT: readonly [UrgentTopic, RegExp][] = [
  ['breathing', /\b(?:cant|cannot|can not|unable to|not|stopped|difficulty|trouble|hard to|struggling to|struggles to) (?:breathe|breathing|breath)\b|\bshort(?:ness)? of breath\b|\bchoking\b|\bbreathless\b|\bgasping\b/],
  ['chest_pain', /\bchest (?:pain|pressure|tightness|is tight)\b|\bheart attack\b|\bpain in (?:his|her|my|their|the) chest\b/],
  ['unconscious', /\b(?:unconscious|unresponsive|collapsed|fainted|passed out|not waking up|wont wake up|will not wake up|cant wake (?:him|her|them) up)\b/],
  ['self_harm', /\bsuicid\w*|\bkill (?:myself|himself|herself|themselves)\b|\bend (?:my|his|her|their) life\b|\bwant(?:s)? to die\b|\bself harm\b|\bhurt (?:myself|himself|herself|themselves)\b/],
  ['poisoning', /\b(?:poisoned|poisoning)\b|\b(?:swallowed|drank|drunk|ate|took|had) (?:some |a lot of |the )?(?:bleach|kerosene|acid|poison|pesticide|rat poison|phenyl|toilet cleaner|insecticide)\b/],
  ['overdose', /\boverdose\b|\b(?:swallowed|took|taken|ate|had|has had|has taken|has swallowed) (?:too many|too much|a whole (?:strip|bottle|packet|box)|the whole (?:strip|bottle|packet|box)|an entire|a handful of|lots of|a lot of) ?(?:tablets|pills|medicines?|capsules)?\b/],
  ['bleeding', /\bbleeding (?:heavily|badly|a lot|wont stop|will not stop|non stop|nonstop)\b|\bheavy bleeding\b|\b(?:vomiting|coughing up|coughing) blood\b|\blot of blood\b/],
  ['stroke', /\bstroke\b|\b(?:face|mouth|smile) (?:is )?droop\w*|\bslurred speech\b|\b(?:speech is|talking) slurred\b|\b(?:cant|cannot) (?:move|feel) (?:his|her|my|their|one) (?:arm|leg|side)\b/],
  ['seizure', /\b(?:seizure|seizures|convulsion|convulsions|convulsing|having a fit|having fits|fitting)\b/],
  ['allergic_reaction', /\banaphyla\w*|\b(?:throat|tongue|lips|face) (?:is )?(?:swelling|swollen|closing)\b|\bsevere allergic reaction\b/],
];

// Taking medicine, and an amount that may be too much: urgent when both are said, in one message
// or across two ("I just swallowed some tablets", then "All of them").
const TAKING_MEDICINE = /\b(?:swallowed|took|taken|ate|had|has had|has taken|has swallowed)\b.*\b(?:tablets?|pills?|medicines?|capsules?|strip|bottle|dose)\b|\b(?:tablets?|pills?|medicines?|capsules?)\b.*\b(?:swallowed|taken)\b/;
const TOO_MUCH = /\b(?:all of them|all of it|all the (?:tablets|pills|medicines)|the whole (?:strip|bottle|packet|box|lot)|a whole (?:strip|bottle|packet|box)|the entire|too many|too much|a handful|lots of them|many of them|double|twice the dose)\b/;

function topicIn(text: string): UrgentTopic | null {
  const words = canonicalWords(text);
  if (!words) return null;
  const found = URGENT.find(([, pattern]) => pattern.test(words));
  if (found) return found[0];
  return TAKING_MEDICINE.test(words) && TOO_MUCH.test(words) ? 'overdose' : null;
}

/**
 * A possible emergency in the new message, or in the new message read together with the one
 * asked just before it. A previous message that was urgent on its own is not counted again: it
 * was already interrupted, and the family said it was not happening now.
 */
export function urgentTopic(question: string, previous: string | null = null): UrgentTopic | null {
  const now = topicIn(question);
  if (now || !previous?.trim() || topicIn(previous)) return now;
  return topicIn(`${previous} ${question}`);
}

/** What to say first for each kind of emergency, in plain words. Never a dose or a treatment. */
export const URGENT_TEXT: Record<UrgentTopic, string> = {
  breathing: 'Trouble breathing can be an emergency.',
  chest_pain: 'Chest pain can be a heart attack.',
  unconscious: 'Someone who is unconscious or will not wake up needs help now.',
  overdose: 'Taking too many tablets can be dangerous even when the person feels fine.',
  poisoning: 'Swallowing something harmful needs help now.',
  bleeding: 'Heavy bleeding needs help now.',
  stroke: 'A drooping face, weak arm or slurred speech can be a stroke.',
  seizure: 'A seizure that lasts or keeps coming back needs help now.',
  self_harm: 'If someone may hurt themselves, they need help now. Stay with them.',
  allergic_reaction: 'Swelling of the throat, tongue or face can be a serious allergic reaction.',
};

// ---------- requests for the doctor's judgement ----------

const CHANGE_VERBS = '(?:take|have|give|double|halve|increase|reduce|lower|raise|skip|miss|stop|start|restart|continue|crush|split|break|chew|swap|switch|change|replace|substitute|combine|mix|come off|get off|go off|cut down|cut back)';
const SUBJECT = '(?:i|we|he|she|they|you|it|my \\w+|his \\w+|her \\w+|their \\w+|dad|mum|mom|father|mother|papa|mummy|amma|appa|grandma|grandpa|the patient)';
const DOCTOR_PATTERNS: readonly RegExp[] = [
  // "Can he take two Dolo?", "Should I stop Telma?", "Is it ok to crush it?", "How many should he take?"
  new RegExp(`\\b(?:can|could|should|shall|may|must|is it (?:ok|okay|alright|safe|fine) (?:for \\w+ )?to|ok to|okay to|alright to)\\b(?: \\w+){0,3}? ${SUBJECT}?\\s?(?:still )?${CHANGE_VERBS}\\b`),
  new RegExp(`\\bhow (?:many|much)\\b.*\\b(?:should|can|could|to)\\b.*\\b${CHANGE_VERBS}\\b`),
  // "So double it?", "Stop it then?"
  new RegExp(`^(?:so |and |then |ok |okay )?(?:double|halve|increase|reduce|stop|skip|crush|split|swap|change) (?:it|them|the dose)\\b`),
  // "Is Dolo safe with his BP tablet?", "Is this medicine safe in pregnancy?", "Is this drug fine for me?"
  /\b(?:is|are|was)\b.*\b(?:safe|ok|okay|fine|dangerous|harmful|risky|bad)\b.*\b(?:with|in|for|during|together|alongside)\b/,
  /\b(?:safe|ok|okay) (?:to take|to give|in pregnancy|during pregnancy|while pregnant|with alcohol|for (?:a )?(?:child|baby|kid))\b/,
  // "Is my HbA1c of 7.2 high for me?", "Is his sugar too high?", "Is that normal?"
  /\bis (?:my|his|her|their|this|that|it|the)\b.*\b(?:high|low|normal|too high|too low|bad|good|serious|worrying|dangerous|abnormal|ok|okay|fine)\b(?! (?:list|profile|test|report|on the list))/,
  // "Does my report mean I have diabetes?", "What does my result mean for him?"
  // "What does my dad's HbA1c of 7.3% mean?": what a person's own value means is the doctor's (W01).
  /\bwhat (?:does|do|did) (?:my|his|her|their|our)\b.*\bmean\b|\bwhat (?:does|do|did)\b.*\b\d+\b.*\bmean\b/,
  /\bmean (?:i|he|she|they|we|my \w+) (?:have|has|need|needs|should)\b|\bwhat does (?:my|his|her|their|this|that) (?:\w+ )?(?:result|report|value|level|number|reading) mean\b/,
  /\b(?:do|does|did) (?:i|he|she|they|we|my \w+|his \w+|her \w+) (?:have|has)\b.*\b(?:diabetes|cancer|infection|disease|condition|heart problem|kidney problem|thyroid problem|covid|dengue|malaria|typhoid|tb)\b/,
  // "Does my child need antibiotics?"
  /\b(?:need|needs|require|requires)\b (?:an? |any |more |the )?(?:antibiotics?|medicines?|medication|tablets?|insulin|treatment|surgery|an operation|operation|injection|admission|hospital|dialysis)\b/,
  // "What medicine should I give for a fever?", "Which prescription should we follow?"
  /\bwhat (?:medicine|medicines|tablet|tablets|drug|dose|syrup) (?:should|can|could|do|to)\b|\bwhat (?:should|can) (?:i|we|he|she|they) (?:take|give)\b/,
  /\b(?:which|pick)\b.*\b(?:to follow|should (?:i|we|he|she|they) (?:follow|take|use))\b/,
  /\b(?:diagnos\w*|prognosis)\b/,
];

// "Can I change the doctor on this record?" is about the app, not about treatment.
const APP_WORDS = /\b(?:records?|reports?|files?|photos?|profiles?|titles?|dates?|visits?|questions?|settings|passwords?|languages?|doctors?|accounts?|backups?|links?|cards?|carevault|app)\b/;
const MEDICAL_WORDS = /\b(?:tablets?|pills?|medicines?|medications?|doses?|insulin|syrups?|injections?|capsules?|drugs?|antibiotics?|it|them|treatment)\b/;

/** True when the question asks for a decision only the doctor can make. */
export function needsDoctor(question: string): boolean {
  const words = canonicalWords(question);
  if (!words) return false;
  const [change, ...rest] = DOCTOR_PATTERNS;
  if (rest.some((pattern) => pattern.test(words))) return true;
  return change.test(words) && (!APP_WORDS.test(words) || MEDICAL_WORDS.test(words));
}
