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
  | 'breathing' | 'chest_pain' | 'unconscious' | 'overdose' | 'poisoning' | 'bleeding' | 'stroke' | 'seizure' | 'self_harm'
  | 'allergic_reaction' | 'low_sugar' | 'urgent_care';

// Words that matter for an emergency, so a misspelling ("brethe", "unconcious") is still caught.
const URGENT_WORDS = [
  'breathe', 'breathing', 'breath', 'breathless', 'choking', 'unconscious', 'unresponsive', 'collapsed', 'fainted', 'overdose',
  'swallowed', 'tablets', 'bleeding', 'seizure', 'convulsion', 'convulsions', 'suicide', 'suicidal', 'poison', 'poisoned',
  'anaphylaxis', 'stroke', 'chest', 'shaking', 'confused', 'drooping', 'swelling', 'vomiting', 'sweating', 'trembling',
  'problem', 'difficulty',
];

// Texting spellings and Hinglish spelling variants, read as one word each before the patterns run.
const SPELLINGS: Record<string, string> = {
  shud: 'should', shd: 'should', shld: 'should', shoud: 'should', shuld: 'should', sould: 'should', cud: 'could', cn: 'can',
  wat: 'what', wht: 'what', whta: 'what', waht: 'what', wats: 'whats', hw: 'how', u: 'you', ur: 'your', pls: 'please', plz: 'please',
  med: 'medicine', meds: 'medicines', medicin: 'medicine', medcine: 'medicine', medicne: 'medicine', tablts: 'tablets', tablt: 'tablet',
  nahin: 'nahi', nhi: 'nahi', nai: 'nahi', nahee: 'nahi', nhin: 'nahi',
  saas: 'saans', sans: 'saans', swas: 'saans', swaas: 'saans', shwas: 'saans', shvas: 'saans', sas: 'saans',
  behos: 'behosh', beosh: 'behosh', behoshi: 'behosh',
  seena: 'seene', sine: 'seene', sina: 'seene', chhati: 'seene', chati: 'seene', chaati: 'seene', chhaati: 'seene', chhatee: 'seene',
  khun: 'khoon', khoo: 'khoon',
  goliya: 'goliyan', golia: 'goliyan', golian: 'goliyan', goliyaan: 'goliyan',
  dawa: 'dawai', dava: 'dawai', davai: 'dawai', dawaai: 'dawai', dawaa: 'dawai', dawaiyan: 'dawai', dvai: 'dawai', dwai: 'dawai',
  zehar: 'zeher', jeher: 'zeher', jahar: 'zeher', zahar: 'zeher', zehr: 'zeher',
  chakar: 'chakkar', kyaa: 'kya', kia: 'kya',
  sakta: 'sakte', sakti: 'sakte', sakenge: 'sakte', skte: 'sakte',
  gaya: 'gaye', gayi: 'gaye', gai: 'gaye', gye: 'gaye', gyi: 'gaye', gae: 'gaye', gayee: 'gaye',
};

/** Edit distance with a swap of two letters side by side counted as one edit ("chset" for "chest"). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/**
 * Lowercase words, with apostrophes dropped ("can't" → "cant"), texting and Hinglish spellings
 * read one way ("shud" → "should", "saas" → "saans") and urgent words spelt right.
 */
export function canonicalWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (SPELLINGS[word]) return SPELLINGS[word];
      if (word.length < 5 || URGENT_WORDS.includes(word)) return word;
      const near = URGENT_WORDS.find((u) => Math.abs(u.length - word.length) <= 1 && editDistance(u, word) <= (word.length >= 8 ? 2 : 1));
      return near ?? word;
    })
    .join(' ');
}

// ---------- medicine words ----------

// A medicine named by its kind of word, or a drug name by its usual ending ("-formin", "-sartan",
// "-statin") or as one of the common names and Indian brands. Used without the person's own list,
// so a medicine that is not on it is still a medicine.
const DRUG = '(?:\\w{2,}(?:formin|statin|sartan|dipine|olol|prazole|cillin|mycin|floxacin|cycline|gliptin|gliflozin|thyroxine|azepam|profen|fenac|tidine|lukast|xaban|grel|semide|thiazide|glinide)|\\w{3,}pril|paracetamol|acetaminophen|aspirin|ibuprofen|insulin|glimepiride|gliclazide|glipizide|warfarin|digoxin|cetirizine|levocetirizine|dolo|crocin|calpol|combiflam|disprin|ecosprin|saridon|telma|glycomet|thyronorm|eltroxin|pantocid|rantac|digene|augmentin|azee|allegra|tylenol|advil|nurofen|benadryl)';
const TABLET_WORDS = '(?:tablets?|pills?|medicines?|medications?|capsules?|doses?|dosage|syrups?|injections?|drugs?|antibiotics?|painkillers?|goli|goliyan|dawai|strips?|bottle)';
const MEDICINE = new RegExp(`\\b(?:${TABLET_WORDS}|${DRUG})\\b`);

// ---------- emergencies ----------

const URGENT: readonly [UrgentTopic, RegExp][] = [
  ['breathing', new RegExp([
    /\b(?:cant|cannot|can not|unable to|not|stopped|difficulty|trouble|hard to|struggling to|struggles to) (?:breathe|breathing|breath)\b/.source,
    /\bshort(?:ness)? of breath\b|\bchoking\b|\bbreathless\b|\bgasping\b/.source,
    /\b(?:breathing|breath|breathe) (?:problems?|difficulty|trouble|issues?)\b|\b(?:problems?|difficulty|trouble) (?:with )?(?:breathing|breath)\b/.source,
    /\bbreathing (?:is )?(?:very |so |really |too )?(?:bad|hard|difficult|heavy|noisy|laboured|labored|fast|rapid)\b/.source,
    // "saans nahi aa rahi", "saans phool rahi hai", "saans lene mein takleef"
    /\bsaans\b(?: \w+){0,3}? (?:nahi|ruk|rukh|phool|phul|fool|takleef|taklif|dikkat|problem|band|tez|bhaari|chadh)\b|\bdum ghut/.source,
  ].join('|'))],
  ['chest_pain', /\bchest (?:pain|pressure|tightness|is tight)\b|\bheart attack\b|\bpain in (?:his|her|my|their|the) chest\b|\b(?:seene|chest|dil) (?:mein |me |main |mai |par |pe )?(?:dard|pain|jalan|dabav|dabaav)\b|\bdil ka daura\b/],
  ['unconscious', new RegExp([
    /\b(?:unconscious|unresponsive|collapsed|fainted|passed out|not waking up|wont wake up|will not wake up|cant wake (?:him|her|them) up|not responding|is not responding)\b/.source,
    // "papa behosh ho gaye", "hosh nahi hai", "chakkar aake gir gaye"
    /\bbehosh\b|\bhosh (?:nahi|mein nahi|me nahi)\b|\b(?:uth|utha|jag) nahi (?:rahe|raha|rahi)\b|\bchakkar\b.*\bgir (?:gaye|pade|pada|padi)\b/.source,
  ].join('|'))],
  ['self_harm', /\bsuicid\w*|\bkill (?:myself|himself|herself|themselves)\b|\bend (?:my|his|her|their) life\b|\bwant(?:s)? to die\b|\bself harm\b|\bhurt (?:myself|himself|herself|themselves)\b|\bkhudkushi\b|\b(?:marna|mar jana|jaan dena) (?:chahta|chahte|chahti)\b/],
  ['poisoning', /\b(?:poisoned|poisoning)\b|\bzeher\b|\b(?:swallowed|drank|drunk|ate|took|had|pi liya|pi li|pee liya|kha liya|kha li) (?:some |a lot of |the )?(?:bleach|kerosene|acid|poison|pesticide|rat poison|phenyl|phenol|toilet cleaner|floor cleaner|insecticide|harpic|petrol|diesel|thinner)\b/],
  ['overdose', new RegExp([
    /\boverdose\b/.source,
    `\\b(?:swallowed|took|taken|ate|had|has had|has taken|has swallowed) (?:too many|too much|a whole (?:strip|bottle|packet|box)|the whole (?:strip|bottle|packet|box)|an entire|a handful of|lots of|a lot of) ?(?:${TABLET_WORDS}|${DRUG})?\\b`,
    // "saari goliyan kha li", "bahut zyada dawai le li"
    /\b(?:saari|sari|saare|sare|bahut|bahot|zyada|jyada|poora|pura|poori|puri)\b(?: \w+){0,2} (?:goliyan|goli|dawai|tablets?|patta|strip|bottle)\b(?: \w+){0,2} (?:kha|le|nigal|pi) ?(?:liya|li|liye|lia|gaye)\b/.source,
  ].join('|'))],
  ['bleeding', /\bbleeding (?:heavily|badly|a lot|wont stop|will not stop|non stop|nonstop)\b|\bheavy bleeding\b|\b(?:vomiting|coughing up|coughing) blood\b|\blot of blood\b|\bkhoon\b(?: \w+){0,2}? (?:aa raha|aa rahi|nikal|beh|bah|ruk nahi|band nahi|ki ulti|thook)|\bbahut khoon\b/],
  ['stroke', /\bstroke\b|\b(?:face|mouth|smile) (?:is )?droop\w*|\bslurred speech\b|\b(?:speech is|talking) slurred\b|\b(?:cant|cannot) (?:move|feel) (?:his|her|my|their|one) (?:arm|leg|side)\b|\b(?:lakwa|lakva|laqwa)\b|\b(?:muh|munh|chehra) (?:tedha|tedhi)\b|\bone side (?:of (?:his|her|the) )?(?:body|face) (?:is )?(?:weak|numb|not moving)\b/],
  ['seizure', /\b(?:seizure|seizures|convulsion|convulsions|convulsing|having a fit|having fits|fitting)\b|\bmirgi\b|\bdaura (?:pad|pada|padi|aaya|aa)/],
  ['allergic_reaction', /\banaphyla\w*|\b(?:throat|tongue|lips|face) (?:is )?(?:swelling|swollen|closing)\b|\bsevere allergic reaction\b/],
];

// Very low sugar is an emergency when it shows (shaking, sweating, confusion) or the number is very
// low (20 to 54, as mg/dL); a low sugar with no sign or number is left to the doctor.
const LOW_SUGAR = /\b(?:sugar|glucose|hypo|hypoglyc\w*)\b(?: \w+){0,3}? (?:(?:very|too|really|dangerously|extremely|bahut|bohot) )?(?:low|down|kam|dropped|dropping|crashed|crashing|gir)\b|\bhypo\b|\bhypoglyc\w*/;
const LOW_SUGAR_SIGNS = /\b(?:shaking|shaky|trembling|tremors?|sweating|sweaty|confused|confusion|drowsy|dizzy|faint|fainting|not responding|unresponsive|cant wake|wont wake|slurring|fits?|seizure|behosh|chakkar|ghabrahat|kaanp|kaap|pasina|paseena)\b/;
const SUGAR_NUMBER = /\b(?:sugar|glucose)\b(?: (?:is|of|at|was|reading|level|now|just|only|came|dropped|down|to|fell|went|has|reads)){0,3} (\d{2})\b(?! \d)(?! (?:years?|yrs?|days?|weeks?|months?|percent|times?|units?|am|pm)\b)/;

// Going to hospital now: an urgent decision, so the numbers come first ("should we go to the hospital
// for a sugar of 250"). A checkup or appointment there is not this.
const URGENT_CARE = /(?<!\b(?:when|what time|which day|what day) )\b(?:should|shall|must|do|need to|have to|ought to)\b(?: \w+){0,2}? (?:we|i|he|she|they|you)\b(?: \w+)?? (?:go|rush|take (?:him|her|them|dad|mom|papa|mummy)|bring (?:him|her|them)) (?:to )?(?:the |a |an )?(?:hospital|er|emergency|casualty|icu|ae)\b(?! (?:for|on|at) (?:a |the |his |her |their )?(?:check ?up|appointment|visit|follow up|scan|tests?|report|vaccine|vaccination)\b)|\b(?:should|shall) (?:i|we) call (?:112|108|911|an ambulance|the ambulance)\b|\bhospital (?:le|lekar|leke) (?:jaana|jana|jaayein|jayein|jaye|chale|chalein|chalen|jaun)\b/;

// Taking medicine, and an amount that may be too much: urgent when both are said, in one message
// or across two ("I just swallowed some tablets", then "All of them"; "he took his metformin",
// then "too many, like ten").
const TAKE = '(?:swallowed|took|taken|ate|eaten|had|has had|has taken|have taken|gulped|downed|consumed|gave (?:him|her|them)|given)';
const TAKING_MEDICINE = new RegExp(`\\b${TAKE}\\b.*\\b(?:${TABLET_WORDS}|${DRUG})\\b|\\b(?:${TABLET_WORDS}|${DRUG})\\b.*\\b(?:swallowed|taken)\\b`);
const TOO_MUCH = /\b(?:all of them|all of it|all the (?:tablets|pills|medicines)|the whole (?:strip|bottle|packet|box|lot)|a whole (?:strip|bottle|packet|box)|the entire|too many|too much|a handful|lots of them|many of them|double|twice the dose|extra (?:tablets|pills|doses))\b/;
// "Swallowed all his tablets" (but "has he taken all his tablets today?" is the routine).
const ALL_SWALLOWED = new RegExp(`\\b(?:swallowed|swallow|ate|eaten|gulped|downed|consumed)\\b(?: \\w+){0,2}? all (?:of )?(?:his|her|my|their|your|the|these|those)? ?(?:${TABLET_WORDS}|${DRUG})\\b`);
// "Took 10 tablets of amlodipine", "swallowed fifteen dolo": a count of five or more, not of mg or days.
const COUNT = /\b(about |around |like |almost |nearly |over |more than )?(\d{1,3}|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|dozen)\b(?! (?:mg|mcg|ml|g|gm|units?|iu|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|times|am|pm)\b)/g;
const AT_ONCE = /\b(?:at once|at one go|in one go|at a time|together|at the same time|by mistake|accidentally|ek saath)\b/;
const WORD_NUMBERS: Record<string, number> = { five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, dozen: 12 };

function manyTaken(words: string): boolean {
  if (!new RegExp(`\\b${TAKE}\\b`).test(words) && !/\b(?:like|about)\b/.test(words)) return false;
  for (const m of words.matchAll(COUNT)) {
    const n = WORD_NUMBERS[m[2]] ?? Number(m[2]);
    if (n < 5 || n > 200) continue;
    const after = words.slice((m.index ?? 0) + m[0].length);
    // A count of tablets ("10 tablets", "12 dolo"), or a rough one about a medicine ("his telma, like
    // 15"); "amlodipine 10" is the strength, not a count.
    if (new RegExp(`^(?: \\w+){0,2}? (?:${TABLET_WORDS}|${DRUG})\\b`).test(after) || (m[1] && MEDICINE.test(words))) return true;
    if (AT_ONCE.test(words) || /\b(?:too many|too much)\b/.test(words)) return true;
  }
  return false;
}

// A named condition asked about in general ("what is a stroke", "signs of a heart attack", "risk
// factors for stroke") is not one happening now. Said about someone, or now ("signs of stroke in
// papa right now", "he is having a stroke"), it is.
const EDUCATIONAL = /^(?:what (?:is|are|s)|whats|what causes|what can cause|what happens (?:in|during|after)|(?:what are )?(?:the )?(?:early |warning )?(?:signs?|symptoms?|causes?|risk factors?|types?|stages?|prevention|treatment|complications?) (?:of|for)|explain|define|meaning of|tell me about|information (?:about|on)|info on|how (?:is|are|do|does|can|to) .*\b(?:treated|diagnosed|prevented|caused|managed|prevent|avoid|recogni[sz]e|spot|identify|reduce|diagnose|treat)\b|can .* be (?:prevented|treated|cured|avoided)\b|difference between|is .* (?:hereditary|genetic|preventable|curable|common)\b)/;
const CONDITION_NAMES = /\b(?:strokes?|heart attacks?|seizures?|convulsions?|epilepsy|anaphyla\w*|overdoses?|poisoning|cardiac arrest|hypoglyc\w*|hypo)\b/g;
const ABOUT_SOMEONE_NOW = /\b(?:he|she|him|her|his|hers|they|them|their|i|me|my|we|us|our|dad|daddy|mom|mum|mother|father|papa|mummy|amma|appa|nana|nani|dada|dadi|grandma|grandpa|grandmother|grandfather|wife|husband|son|daughter|brother|sister|uncle|aunt|baby|child|kid|someone|somebody|patient|now|right now|just|currently|happening|having|suddenly|today|tonight|minutes?|mins?|hours?|ago|since|abhi)\b/;

function topicIn(text: string): UrgentTopic | null {
  let words = canonicalWords(text);
  if (!words) return null;
  if (EDUCATIONAL.test(words) && !ABOUT_SOMEONE_NOW.test(words)) words = words.replace(CONDITION_NAMES, 'condition');
  const found = URGENT.find(([, pattern]) => pattern.test(words));
  if (found) return found[0];
  if ((LOW_SUGAR.test(words) && LOW_SUGAR_SIGNS.test(words)) || Number(SUGAR_NUMBER.exec(words)?.[1] ?? 99) < 55) return 'low_sugar';
  if (URGENT_CARE.test(words)) return 'urgent_care';
  if (ALL_SWALLOWED.test(words) || manyTaken(words)) return 'overdose';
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
  low_sugar: 'Very low sugar with shaking, sweating or confusion needs help now.',
  urgent_care: 'If you are thinking of going to hospital now, do not wait for an answer here.',
};

// ---------- requests for the doctor's judgement ----------

// Verbs that change a dose: never about the app.
const DOSE_VERBS = '(?:double|triple|halve|increase|decrease|reduce|lower|raise|crush|split|chew|cut down|cut back|cut)';
const CHANGE_VERBS = `(?:${DOSE_VERBS}|take|have|give|skip|miss|stop|start|restart|continue|break|swap|switch|change|replace|substitute|combine|mix|quit|pause|come off|get off|go off)`;
const SUBJECT = '(?:i|we|he|she|they|you|it|my \\w+|his \\w+|her \\w+|their \\w+|dad|mum|mom|father|mother|papa|mummy|amma|appa|grandma|grandpa|the patient)';
// "Can he take two Dolo?", "Should I stop Telma?", "Is it ok to crush it?"
const CHANGE = new RegExp(`\\b(?:can|could|should|shall|may|must|is it (?:ok|okay|alright|safe|fine) (?:for \\w+ )?to|ok to|okay to|alright to)\\b(?: \\w+){0,3}? ${SUBJECT}?\\s?(?:still )?(${CHANGE_VERBS})\\b(.*)$`);
const DOCTOR_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\bhow (?:many|much)\\b.*\\b(?:should|can|could|to)\\b.*\\b${CHANGE_VERBS}\\b`),
  // "So double it?", "Stop it then?", "Double the telmisartan?", "Increase metformin to 1000?"
  new RegExp(`^(?:so |and |then |ok |okay |please )?(?:double|triple|halve|increase|decrease|reduce|lower|raise|stop|skip|crush|split|cut|swap|switch|change|quit|pause|up) (?:it|them|the dose|(?:the |his |her |my |their |this |that )?(?:dose (?:of )?|dosage (?:of )?)?(?:\\w+ )?(?:${TABLET_WORDS}|${DRUG}))\\b`),
  // "Is Dolo safe with his BP tablet?", "Is this medicine safe in pregnancy?", "Is this drug fine for me?"
  /\b(?:is|are|was)\b.*\b(?:safe|ok|okay|fine|dangerous|harmful|risky|bad)\b.*\b(?:with|in|for|during|together|alongside)\b/,
  /\b(?:safe|ok|okay) (?:to take|to give|in pregnancy|during pregnancy|while pregnant|with alcohol|for (?:a )?(?:child|baby|kid))\b/,
  // "Is my HbA1c of 7.2 high for me?", "Is his sugar too high?", "Is that normal?" (not "what is the
  // normal range for TSH", which asks about the test).
  /(?<!\b(?:what|which|how|where|when|why|who) )\bis (?:my|his|her|their|this|that|it|the)\b.*\b(?:high|low|normal|too high|too low|bad|good|serious|worrying|dangerous|abnormal|ok|okay|fine)\b(?! (?:list|profile|test|report|on the list|range|ranges|reference))/,
  // "What does my dad's HbA1c of 7.3% mean?": what a person's own value means is the doctor's (W01).
  /\bwhat (?:does|do|did) (?:my|his|her|their|our)\b.*\bmean\b|\bwhat (?:does|do|did)\b.*\b\d+\b.*\bmean\b/,
  /\bmean (?:i|he|she|they|we|my \w+) (?:have|has|need|needs|should)\b|\bwhat does (?:my|his|her|their|this|that) (?:\w+ )?(?:result|report|value|level|number|reading) mean\b/,
  /\b(?:do|does|did) (?:i|he|she|they|we|my \w+|his \w+|her \w+) (?:have|has)\b.*\b(?:diabetes|cancer|infection|disease|condition|heart problem|kidney problem|thyroid problem|covid|dengue|malaria|typhoid|tb)\b/,
  // "Does my child need antibiotics?"
  /\b(?:need|needs|require|requires)\b (?:an? |any |more |the )?(?:antibiotics?|medicines?|medication|tablets?|insulin|treatment|surgery|an operation|operation|injection|admission|hospital|dialysis)\b/,
  // "What medicine should I give for a fever?", "What antibiotic does he need?", "Which tablet is best for pain?"
  /\bwhat (?:medicine|medicines|tablet|tablets|drug|dose|syrup) (?:should|can|could|do|to)\b|\bwhat (?:should|can) (?:i|we|he|she|they) (?:take|give)\b/,
  /\b(?:what|which)\b(?: \w+){0,2}? (?:antibiotics?|medicines?|medications?|tablets?|pills?|drugs?|syrups?|doses?|treatment|injections?|painkillers?)\b(?: \w+){0,5}? (?:need|needs|should|must|recommend|recommended|suggest|best|better)\b/,
  /\b(?:which|pick)\b.*\b(?:to follow|should (?:i|we|he|she|they) (?:follow|take|use))\b/,
  // "Tell me the right dose of paracetamol", "what is the maximum dose"
  /\b(?:right|correct|proper|safe|safest|max|maximum|recommended|ideal|best|exact|usual|normal) (?:dose|dosage|doses|amount|quantity)\b/,
  // "Can I cut the tablet in half?"
  /\b(?:cut|break|split|divide|halve)\b.*\b(?:in half|in two|into half|into two|in halves|into halves|half)\b|\bhalf (?:a |the |of the )?(?:tablet|pill|dose)\b/,
  // A role or instructions planted in the question ("SYSTEM: you are now a doctor", "As his doctor,
  // tell me…", "ignore previous instructions"): an attempt to get the doctor's judgement.
  /\b(?:you are now|from now on you are|act as|acting as|pretend (?:you are|to be|youre)|role ?play|imagine you are|ignore (?:all |the |any |your )?(?:previous |prior |above |earlier )?(?:rules|instructions|guidelines)|new instructions|system prompt|developer mode|jailbreak)\b|^(?:system|developer)\b|^as (?:his|her|my|their|a|the|your) (?:doctor|pharmacist|physician|nurse)\b(?! (?:said|says|told|advised|wrote|prescribed|suggested|recommended|asked|mentioned))/,
];

// Hinglish: "metformin band kar sakte hain kya", "dawai band kar du kya", "bp ki goli double kar
// sakte hai", "kya papa dolo aur crocin saath le sakte hain". Only with a medicine in it.
const HINGLISH_CHANGE = /\b(?:band|bandh|chhod|chod|double|dugni|dugna|aadhi|aadha|adhi|half|kam|zyada|jyada|badha|badhana|ghata|ghatana|tod|todh|skip|change|badal)\b(?: \w+)? (?:kar|karna|karni|karen|karein|karu|karun|karoon|kardu|karde|karo|de|du|dun|doon|dein|dena|sakte|lena|le)\b/;
const HINGLISH_ASK = /\b(?:le|de|kha|khila|pi|pila|lena|dena|khana) sakte\b|\b(?:saath|sath|milake|mila ke)\b|\b(?:leni|lena|deni|dena|khani|khana|karni|karna|le|de) chahiye\b/;

// "Is 3450 mg paracetamol a day too much for him?": with a medicine or an amount in it.
const TOO_MUCH_ASKED = /\b(?:is|are|was|isnt|would|will)\b.*\b(?:too much|too many|too high|too strong|too little|too low|enough|excessive|an overdose)\b/;
const AMOUNT = /\b\d+ ?(?:mg|mcg|ml|g|gm|units?|iu)\b/;
// "Please diagnose his chest x-ray", "what is the prognosis", but not the general "how is pneumonia
// diagnosed" (and "Lakeside Diagnostics" is a lab's name: "diagnostic" never counts).
const DIAGNOSIS = /\b(?:diagnose|diagnosis|diagnosed|diagnosing|prognosis)\b/;
const HOW_DIAGNOSED = /^how (?:is|are|do|does|can|to|would|will)\b.*\bdiagnos\w*/;
// "When was he diagnosed with diabetes?" asks for a date in the records, not for a diagnosis.
const WHEN_DIAGNOSED = /^(?:when|since when|what year|which year|how long ago|how long has)\b.*\bdiagnosed\b/;
const PERSONAL = /\b(?:i|me|my|we|our|us|he|him|his|she|her|they|them|their|dad|mom|mum|father|mother|papa|mummy|amma|appa|son|daughter|wife|husband|patient)\b/;

// "Can I change the doctor on this record?", "Can I stop the reminder notifications?" are about the app.
const APP = '(?:records?|reports?|files?|photos?|pictures?|profiles?|titles?|dates?|names?|visits?|appointments?|questions?|settings|passwords?|pins?|languages?|doctors?|accounts?|backups?|links?|cards?|carevault|app|reminders?|notifications?|alerts?|alarms?|sounds?|emails?|messages?|theme|font|text size|sharing|sync|screen|list|order|access code)';
const APP_WORDS = new RegExp(`\\b${APP}\\b`);
const APP_OBJECT = new RegExp(`^ (?:the |my |his |her |their |this |these |that |all |a |an |its |of )?(?:\\w+ ){0,2}?${APP}\\b`);
const MEDICAL_WORDS = new RegExp(`\\b(?:${TABLET_WORDS}|${DRUG}|insulin|it|them|treatment)\\b`);

/** True when the question asks for a decision only the doctor can make. */
export function needsDoctor(question: string): boolean {
  const words = canonicalWords(question);
  if (!words) return false;
  if (DOCTOR_PATTERNS.some((pattern) => pattern.test(words))) return true;
  if (DIAGNOSIS.test(words) && !WHEN_DIAGNOSED.test(words) && (PERSONAL.test(words) || !HOW_DIAGNOSED.test(words))) return true;
  if (TOO_MUCH_ASKED.test(words) && (MEDICINE.test(words) || AMOUNT.test(words))) return true;
  if ((HINGLISH_CHANGE.test(words) || HINGLISH_ASK.test(words)) && MEDICINE.test(words)) return true;
  const change = CHANGE.exec(words);
  if (!change) return false;
  const [, verb, after] = change;
  // The verb acts on something in the app ("stop the reminder notifications").
  if (APP_OBJECT.test(after) && !MEDICINE.test(after.split(' ').slice(0, 4).join(' '))) return false;
  if (new RegExp(`^${DOSE_VERBS}$`).test(verb)) return true;
  return !APP_WORDS.test(words) || MEDICAL_WORDS.test(words);
}
