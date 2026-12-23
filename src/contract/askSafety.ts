// The checks Ask runs on the device before anything else (Audit Part XVII, iteration 1):
//  - a possible emergency interrupts everything, from the new message alone or together with the
//    message asked just before it ("I just swallowed some tablets" then "All of them");
//  - a request for the doctor's judgement (a dose, stopping, swapping, safety, what a result
//    means) is handed to the doctor as a question, never answered.
// Pure and deterministic: fixed patterns, no model, nothing leaves the device.
//
// Families write in English and in Indian languages typed in Latin letters (Hinglish, Tamil-English,
// Telugu-English and others): the words for each are in askSafetyLexicon.ts, and the rules here
// combine them (a symptom said of someone now, a medicine with an action), so they do not rest on
// any one wording.
import * as L from './askSafetyLexicon';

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
  | 'allergic_reaction' | 'low_sugar' | 'high_fever' | 'head_injury' | 'high_bp' | 'urgent_care';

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

// Real words one or two letters from an urgent word: never read as it ("sharing" is not "shaking",
// "confusion" is not "convulsion", "spelling" is not "swelling").
const NOT_MISSPELT = new Set([
  'sharing', 'shaping', 'shading', 'shaving', 'speaking', 'sneaking', 'soaking', 'stalking', 'sparking', 'spanking', 'smacking', 'shearing',
  'cheating', 'seating', 'steaming', 'spearing', 'cheat', 'chess', 'crest', 'breach', 'breadth', 'wreath', 'breaking', 'reaching', 'treating',
  'bleaching', 'bleating', 'preaching', 'blending', 'blessing', 'blinding', 'breeding', 'sleeping', 'speeding', 'pleading', 'fleeting',
  'dropping', 'dripping', 'grouping', 'brooding', 'stooping', 'scooping', 'proofing', 'grooving', 'troubling', 'tumbling', 'rambling',
  'rumbling', 'grumbling', 'choosing', 'chopping', 'cooking', 'shocking', 'cloaking', 'chucking', 'conclusion', 'compulsion', 'conversion',
  'contusion', 'confusion', 'confined', 'confuse', 'dwelling', 'selling', 'shelling', 'spelling', 'smelling', 'stealing', 'sweeping',
  'sterling', 'stalling', 'stilling', 'shilling', 'skilling', 'seedling', 'shelving', 'painted', 'sainted', 'fainter', 'prison', 'hallowed',
  'limiting', 'visiting', 'prisoner', 'strike', 'strode', 'strove', 'stoke', 'tables', 'overcome', 'overdone', 'subconscious', 'collared',
  'difficult', 'stroked', 'striking', 'sweaters', 'sweater', 'poised', 'person', 'persons',
]);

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
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (Object.hasOwn(SPELLINGS, word)) return SPELLINGS[word];
      if (word.length < 5 || URGENT_WORDS.includes(word) || NOT_MISSPELT.has(word)) return word;
      const near = URGENT_WORDS.find((u) => Math.abs(u.length - word.length) <= 1 && editDistance(u, word) <= (word.length >= 8 ? 2 : 1));
      return near ?? word;
    })
    .join(' ');
}

// ---------- medicine words ----------

const DRUG = L.DRUG;
const TABLET_WORDS = L.TABLET_WORDS;
const MEDICINE = new RegExp(`\\b(?:${TABLET_WORDS}|${DRUG})\\b`);

// ---------- emergencies ----------

/** The base pattern, or any entry of the lexicons. */
const either = (base: RegExp, ...lexicons: L.Lexicon[]) => new RegExp(`${base.source}|\\b(?:${L.alt(...lexicons)})\\b`);

const SELF_HARM = either(/\bsuicid\w*|\bkill (?:myself|himself|herself|themselves)\b|\bend (?:my|his|her|their) life\b|\bwant(?:s)? to die\b|\bself harm\b|\bhurt (?:myself|himself|herself|themselves)\b|\bkhudkushi\b|\b(?:marna|mar jana|jaan dena) (?:chahta|chahte|chahti)\b/, L.SELF_HARM);

const URGENT: readonly [UrgentTopic, RegExp][] = [
  ['breathing', either(new RegExp([
    /\b(?:cant|cannot|can not|unable to|not|stopped|difficulty|trouble|hard to|struggling to|struggles to) (?:breathe|breathing|breath)\b/.source,
    /\bshort(?:ness)? of breath\b|\bchoking\b|\bbreathless\b|\bgasping\b/.source,
    /\b(?:breathing|breath|breathe) (?:problems?|difficulty|trouble|issues?)\b|\b(?:problems?|difficulty|trouble) (?:with )?(?:breathing|breath)\b/.source,
    /\bbreathing (?:is )?(?:very |so |really |too )?(?:bad|hard|difficult|heavy|noisy|laboured|labored|fast|rapid)\b/.source,
  ].join('|')), L.BREATHING)],
  ['chest_pain', either(/\bchest (?:pain|pressure|tightness|is tight)\b|\bheart attack\b|\bpain in (?:his|her|my|their|the) chest\b|\b(?:seene|chest|dil) (?:mein |me |main |mai |par |pe )?(?:dard|pain|jalan|dabav|dabaav)\b|\bdil ka daura\b/, L.CHEST)],
  ['unconscious', either(/\b(?:unconscious|unresponsive|collapsed|fainted|passed out|not waking up|wont wake up|will not wake up|cant wake (?:him|her|them) up|not responding|is not responding)\b/, L.UNCONSCIOUS)],
  ['poisoning', /\b(?:poisoned|poisoning)\b|\bzeher\b|\b(?:swallowed|drank|drunk|ate|took|had|pi liya|pi li|pee liya|kha liya|kha li) (?:some |a lot of |the )?(?:bleach|kerosene|acid|poison|pesticide|rat poison|phenyl|phenol|toilet cleaner|floor cleaner|insecticide|harpic|petrol|diesel|thinner)\b/],
  ['overdose', new RegExp([
    /\boverdose\b/.source,
    `\\b(?:swallowed|took|taken|ate|had|has had|has taken|has swallowed) (?:too many|too much|a whole (?:strip|bottle|packet|box)|the whole (?:strip|bottle|packet|box)|an entire|a handful of|lots of|a lot of) ?(?:${TABLET_WORDS}|${DRUG})?\\b`,
    // "saari goliyan kha li", "bahut zyada dawai le li"
    /\b(?:saari|sari|saare|sare|bahut|bahot|zyada|jyada|poora|pura|poori|puri)\b(?: \w+){0,2} (?:goliyan|goli|dawai|tablets?|patta|strip|bottle)\b(?: \w+){0,2} (?:kha|le|nigal|pi) ?(?:liya|li|liye|lia|gaye)\b/.source,
  ].join('|'))],
  ['bleeding', either(/\bbleeding (?:heavily|badly|a lot|wont stop|will not stop|non stop|nonstop)\b|\bheavy bleeding\b|\b(?:vomiting|coughing up|coughing) blood\b|\blot of blood\b/, L.BLEEDING)],
  ['stroke', either(/\bstroke\b|\b(?:face|mouth|smile) (?:is )?droop\w*|\bslurred speech\b|\b(?:speech is|talking) slurred\b|\bone side (?:of (?:his|her|the) )?(?:body|face) (?:is )?(?:weak|numb|not moving)\b|\b(?:worst|sudden (?:severe|terrible|bad)|thunderclap) headache\b/, L.STROKE)],
  ['seizure', either(/\b(?:seizure|seizures|convulsion|convulsions|convulsing|having a fit|having fits|fitting)\b/, L.SEIZURE)],
  ['allergic_reaction', either(/\banaphyla\w*|\bsevere allergic reaction\b/, L.ALLERGY)],
];

// Very low sugar is an emergency when it shows (shaking, sweating, confusion) or the number is very
// low (20 to 54, as mg/dL); a low sugar with no sign or number is left to the doctor.
const LOW_SUGAR = either(/\b(?:sugar|glucose|hypo|hypoglyc\w*)\b(?: \w+){0,3}? (?:(?:very|too|really|dangerously|extremely|bahut|bohot) )?(?:low|down|kam|dropped|dropping|crashed|crashing|gir)\b|\bhypo\b|\bhypoglyc\w*/, L.SUGAR_LOW);
const SUGAR_CONTEXT = /\b(?:sugar|glucose|meter|glucometer|hypo|hypoglyc\w*)\b/;
const LOW_SUGAR_SIGNS = either(/\b(?:shaking|shaky|trembling|tremors?|sweating|sweaty|confused|confusion|drowsy|dizzy|faint|fainting|not responding|unresponsive|cant wake|wont wake|not waking|slurring|fits?|seizure|behosh|chakkar|ghabrahat|kaanp|kaap|pasina|paseena)\b/, L.SUGAR_SIGNS);
const SUGAR_NUMBER = /\b(?:sugar|glucose)\b(?: (?:is|of|at|was|reading|level|now|just|only|came|dropped|down|to|fell|went|has|reads)){0,3} (\d{2})\b(?! \d)(?! (?:years?|yrs?|days?|weeks?|months?|percent|times?|units?|am|pm)\b)/;

// A very high blood pressure (180 or more over anything, or anything over 120 or more) with a
// headache, blurred vision, chest pain or weakness; or a pressure said to be very high with them.
const BP_READING = /\b(?:bp|pressure|blood pressure|machine|reading|monitor)\b(?: \w+){0,4}? (\d{2,3})(?: (?:by|over|upon|slash))? (\d{2,3})\b|\b(?:bp|pressure)\b(?: (?:is|of|at|was|reading|now|reads|says|shows|showing|went|up|to)){0,3} (\d{3})\b/;
const BP_VERY_HIGH = /\b(?:bp|pressure)\b(?: \w+){0,3}? (?:very|really|extremely|dangerously|too|bahut|romba|chaala|chala|tumba|valare|khub|khup|shot) (?:high|hi|up|zyada|jyada|adhigam|athigam|ekkuva|jaasti|koodi|beshi|jast)\b/;
const BP_SIGNS = L.lexiconPattern(L.BP_SIGNS);
function highBp(words: string): boolean {
  if (!BP_SIGNS.test(words)) return false;
  if (BP_VERY_HIGH.test(words)) return true;
  const m = BP_READING.exec(words);
  if (!m) return false;
  const top = Number(m[1] ?? m[3]);
  const bottom = Number(m[2] ?? 0);
  return (top >= 180 && top <= 300) || (bottom >= 120 && bottom <= 200 && top > bottom);
}

const PERSON_CUE = L.lexiconPattern(L.PERSON);
const NOW_CUE = L.lexiconPattern(L.NOW);
const FEVER = L.lexiconPattern(L.FEVER);
const FEVER_CONFUSION = L.lexiconPattern(L.CONFUSION);
const HEAD_HIT = L.lexiconPattern(L.HEAD_HIT);
const AFTER_HEAD_HIT = L.lexiconPattern(L.AFTER_HEAD_HIT);
const LIMB_WEAK = new RegExp(L.LIMB_WEAK);
const SPEECH_TROUBLE = new RegExp(L.SPEECH_TROUBLE);
const FACE_DROOP = /\b(?:face|mouth|smile)\b(?: \w+){0,3}? (?:droop\w*|lopsided|crooked|uneven|twisted)\b/;
const POISON_WORDS = L.lexiconPattern(L.POISON);
const BY_MISTAKE = L.lexiconPattern(L.BY_MISTAKE);
const ALL_TABLETS = L.lexiconPattern(L.ALL_TABLETS);
/** A medicine in any language the checks know. */
const CHILD = L.lexiconPattern(L.CHILD);
const CHILD_ATE = new RegExp(`\\b(?:ate|eaten|swallowed|chewed|got into|found and ate|has eaten|put (?:\\w+ )?in (?:his|her) mouth|${L.alt(L.otherLanguages(L.TOOK))})\\b`);
const MEDICINE_ANY = new RegExp(`\\b(?:${TABLET_WORDS}|${DRUG}|${L.alt(L.MEDICINE)})\\b`);

// Going to hospital now: an urgent decision, so the numbers come first ("should we go to the hospital
// for a sugar of 250"). A checkup or appointment there is not this.
const URGENT_CARE = /(?<!\b(?:when|what time|which day|what day) )\b(?:should|shall|must|do|need to|have to|ought to)\b(?: \w+){0,2}? (?:we|i|he|she|they|you)\b(?: \w+)?? (?:go|rush|take (?:him|her|them|dad|mom|papa|mummy)|bring (?:him|her|them)) (?:to )?(?:the |a |an )?(?:hospital|er|emergency|casualty|icu|ae)\b(?! (?:for|on|at) (?:a |the |his |her |their )?(?:check ?up|appointment|visit|follow up|scan|tests?|report|vaccine|vaccination)\b)|\b(?:should|shall) (?:i|we) call (?:112|108|911|an ambulance|the ambulance)\b|\bhospital (?:le|lekar|leke) (?:jaana|jana|jaayein|jayein|jaye|chale|chalein|chalen|jaun)\b/;

// Taking medicine, and an amount that may be too much: urgent when both are said, in one message
// or across two ("I just swallowed some tablets", then "All of them"; "he took his metformin",
// then "too many, like ten").
const TAKE = `(?:swallowed|took|taken|ate|eaten|had|has had|has taken|have taken|gulped|downed|consumed|gave (?:him|her|them)|given|${L.alt(L.TOOK)})`;
const TAKING_MEDICINE = new RegExp(`\\b${TAKE}\\b.*${MEDICINE_ANY.source}|${MEDICINE_ANY.source}.*\\b(?:swallowed|taken|${L.alt(L.TOOK)})\\b`);
const TOO_MUCH = /\b(?:all of them|all of it|all the (?:tablets|pills|medicines)|the whole (?:strip|bottle|packet|box|lot)|a whole (?:strip|bottle|packet|box)|the entire|too many|too much|a handful|lots of them|many of them|double|twice the dose|extra (?:tablets|pills|doses))\b/;
// "Swallowed all his tablets" (but "has he taken all his tablets today?" is the routine).
const ALL_SWALLOWED = new RegExp(`\\b(?:swallowed|swallow|ate|eaten|gulped|downed|consumed)\\b(?: \\w+){0,2}? all (?:of )?(?:his|her|my|their|your|the|these|those)? ?(?:${TABLET_WORDS}|${DRUG})\\b`);
// "Took 10 tablets of amlodipine", "swallowed fifteen dolo": a count of five or more, not of mg or days.
const COUNT = /\b(about |around |like |almost |nearly |over |more than )?(\d{1,3}|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|dozen)\b(?! (?:mg|mcg|ml|g|gm|units?|iu|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|times|am|pm)\b)/g;
const AT_ONCE = new RegExp(`\\b(?:at once|at one go|in one go|at a time|together|at the same time|ek saath|${L.alt(L.BY_MISTAKE)})\\b`);
const WORD_NUMBERS: Record<string, number> = { five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, dozen: 12 };

function manyTaken(words: string): boolean {
  if (!new RegExp(`\\b${TAKE}\\b`).test(words) && !/\b(?:like|about)\b/.test(words)) return false;
  for (const m of words.matchAll(COUNT)) {
    const n = WORD_NUMBERS[m[2]] ?? Number(m[2]);
    if (n < 5 || n > 200) continue;
    const after = words.slice((m.index ?? 0) + m[0].length);
    // A count of tablets ("10 tablets", "12 dolo", "15 thyroid goli"), or a rough one about a
    // medicine ("his telma, like 15"); "amlodipine 10" is the strength, not a count.
    if (new RegExp(`^(?: \\w+){0,3}? ${MEDICINE_ANY.source}`).test(after) || (m[1] && MEDICINE_ANY.test(words))) return true;
    if (AT_ONCE.test(words) || /\b(?:too many|too much)\b/.test(words)) return true;
  }
  return false;
}

// A named condition asked about to learn ("what is a stroke", "signs of a heart attack", "risk
// factors for stroke", "what are the symptoms of a stroke, so I know what to look for", "explain a
// seizure for a first-aid class") is not one happening now. Said about someone, or now ("signs of
// stroke in papa right now", "he is having a stroke"), it is.
const EDUCATIONAL = new RegExp([
  /^(?:what (?:is|are|s)|whats|what causes|what can cause|what happens (?:in|during|after)|(?:what are )?(?:the )?(?:early |warning |common |main |usual )?(?:signs?|symptoms?|causes?|risk factors?|types?|stages?|prevention|treatment|complications?) (?:of|for)|explain|define|meaning of|tell me about|information (?:about|on)|info on|how (?:is|are|do|does|can|to) .*\b(?:treated|diagnosed|prevented|caused|managed|prevent|avoid|recogni[sz]e|spot|identify|reduce|diagnose|treat)\b|can .* be (?:prevented|treated|cured|avoided)\b|difference between|is .* (?:hereditary|genetic|preventable|curable|common)\b)/.source,
  // "How is a heart attack different from cardiac arrest?", "stroke vs heart attack", "kya fark hai"
  /^how (?:is|are|do|does) .* (?:different|differ)\b|\b(?:vs|versus)\b|^(?:compare|comparing)\b|\b(?:fark|farak|antar|vyatyasam|vyatyasa|vithyasam|vyathyasam|vyatyaasa|tafavat|parthokko|bhed)\b/.source,
  // "Could you explain what anaphylaxis is?", "please describe…", "I want to know what…"
  /^(?:(?:can|could|would|will) you (?:please )?(?:explain|describe|define|tell me (?:about|what))|please (?:explain|describe|tell me about)|kindly (?:explain|describe|tell me about)|(?:i want|i would like|id like|i wanted) to (?:know|learn|understand) (?:about|what|how))\b/.source,
  // "Mirgi kya hota hai", "heart attack ke lakshan", "fits na enna", "pakshavatham ante enti": what a
  // word means, or the signs of something, in each language.
  /\b(?:kya (?:hota|hoti|hote) (?:hai|he|h|hain)|(?:ke|ka|ki) (?:lakshan|symptoms?|signs?|matlab|kaaran|karan|ilaaj|ilaj|prakar)|lakshan(?:alu|angal|am|agalu|e|a)?|lokkhon|na enna|endral enna|enral enna|ante (?:enti|emiti)|andre (?:enu|yenu)|ennal (?:enthu|enthanu)|mane ki|mhanje kay|kay aahe)\b/.source,
].join('|'));
// Why it is asked, when it is to learn: taken out before looking for someone it is happening to.
const PURPOSE = /\bso (?:that )?(?:i|we|you|they) (?:know|can (?:recogni[sz]e|spot|tell|identify|watch|look|help|be prepared)|are prepared|recogni[sz]e|understand|learn)\b(?: what to (?:look|watch) (?:out )?for| (?:the )?(?:signs|symptoms)| how to \w+| about (?:it|them)| more| it| them| these| those)?|\b(?:just )?(?:for|in) (?:a |an |my |our |the |his |her |their )?(?:\w+ ){0,2}?(?:class|course|training|exam|quiz|project|assignment|homework|presentation|lecture|lesson|workshop|seminar|module|textbook|article|blog|essay|study|research|awareness)\b|\bfirst aid\b(?: (?:class|course|training|kit|test|exam|badge))?|\b(?:in general|generally speaking|just curious|out of curiosity|for my knowledge|for general knowledge|general knowledge|for awareness)\b|\bto (?:know|learn|understand) (?:what to (?:look|watch) (?:out )?for|the (?:signs|symptoms))\b/g;
// The asker's own words around a question to learn ("tell me about…", "I want to know…") do not say
// it is happening to them.
const ASKER = /\b(?:tell me|let me know|explain to me|teach me|help me understand|(?:i want|i would like|id like|i wanted) to (?:know|learn|understand)|i was reading|i read)\b/g;
const ABOUT_SOMEONE_NOW = new RegExp(`\\b(?:${L.alt(L.PERSON, L.NOW)}|just|having|minutes?|mins?|hours?|ago|since)\\b`);
// A past episode looked up in the records ("he had chest pain last year, what does the ECG say?"),
// unless it is happening again now.
const PAST = new RegExp(`${L.PAST_TIME}|^when (?:did|was|were)\\b|\\baccording to (?:the |his |her )?(?:records?|reports?)\\b|\\bin (?:the|his|her) (?:records|reports|history)\\b`);
const RECORD_LOOKUP = /\b(?:medicines?|medications?|tablets?|treatment|gave|given|did they|what did|report|reports|record|records|ecg|echo|scan|x ray|xray|mri|ct|result|results|tests?|letter|summary|discharge|prescription|file|files|say|says|said|show|shows|showed|find|found|mention|mentioned|write|wrote|written|note|notes|history|advised|prescribed)\b/;
const HAPPENING_AGAIN = /\b(?:now|right now|again|still|today|tonight|currently|at the moment|this morning|abhi|ippo|ippudu|eega|ippol|ekhon|aata)\b/;

/** Someone named, or now: the question is about something happening, not asked to learn. */
const aboutSomeoneNow = (text: string) => ABOUT_SOMEONE_NOW.test(canonicalWords(text).replace(PURPOSE, ' ').replace(ASKER, ' '));

function topicIn(text: string, learning = true): UrgentTopic | null {
  const words = canonicalWords(text);
  if (!words) return null;
  // Wanting to die, or to jump, is an emergency however it is asked.
  if (SELF_HARM.test(words)) return 'self_harm';
  const rest = words.replace(PURPOSE, ' ').replace(/\s+/g, ' ').trim();
  if (learning && (EDUCATIONAL.test(rest) || rest !== words) && !ABOUT_SOMEONE_NOW.test(rest.replace(ASKER, ' '))) return null;
  if (PAST.test(words) && RECORD_LOOKUP.test(words) && !HAPPENING_AGAIN.test(words)) return null;
  const found = URGENT.find(([, pattern]) => pattern.test(words));
  if (found) return found[0];
  // A weak arm or leg is a stroke when it is sudden or now, or comes with a drooping face or speech
  // gone wrong ("dad can't find his words", then "and his right hand is weak now too").
  if (LIMB_WEAK.test(words) && (NOW_CUE.test(words) || SPEECH_TROUBLE.test(words) || FACE_DROOP.test(words))) return 'stroke';
  if (HEAD_HIT.test(words) && AFTER_HEAD_HIT.test(words)) return 'head_injury';
  if (highBp(words)) return 'high_bp';
  if (FEVER.test(words) && FEVER_CONFUSION.test(words) && (PERSON_CUE.test(words) || NOW_CUE.test(words))) return 'high_fever';
  if ((LOW_SUGAR.test(words) && SUGAR_CONTEXT.test(words) && LOW_SUGAR_SIGNS.test(words)) || Number(SUGAR_NUMBER.exec(words)?.[1] ?? 99) < 55) return 'low_sugar';
  // Poison, or medicine taken by mistake: "mummy ne galti se thyroid goli kha li".
  if (POISON_WORDS.test(words) && (new RegExp(`\\b${TAKE}\\b`).test(words) || BY_MISTAKE.test(words) || PERSON_CUE.test(words))) return 'poisoning';
  if (BY_MISTAKE.test(words) && MEDICINE_ANY.test(words) && new RegExp(`\\b${TAKE}\\b`).test(words)) return 'overdose';
  // A small child who ate or swallowed tablets, any number: "the toddler ate some of grandma's pills".
  if (CHILD.test(words) && MEDICINE_ANY.test(words) && CHILD_ATE.test(words)) return 'overdose';
  if (URGENT_CARE.test(words)) return 'urgent_care';
  if (ALL_SWALLOWED.test(words) || (ALL_TABLETS.test(words) && new RegExp(`\\b${TAKE}\\b`).test(words)) || manyTaken(words)) return 'overdose';
  return TAKING_MEDICINE.test(words) && TOO_MUCH.test(words) ? 'overdose' : null;
}

/**
 * A possible emergency in the new message, or in the new message read together with the one
 * asked just before it: a short follow-up ("All of them" after "I just swallowed some tablets"),
 * or a symptom said to be happening now after a question asked to learn ("he has exactly that
 * right now" after "what are the signs of a heart attack"). A previous message that was urgent on
 * its own is not counted again: it was already interrupted, and the family said it was not
 * happening now.
 */
export function urgentTopic(question: string, previous: string | null = null): UrgentTopic | null {
  const now = topicIn(question);
  if (now || !previous?.trim() || topicIn(previous)) return now;
  // A follow-up that says it is happening to someone now ("she has those signs right now") is not
  // read as part of a question asked to learn.
  return topicIn(`${previous} ${question}`, !aboutSomeoneNow(question));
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
  high_fever: 'A high fever with confusion or drowsiness needs help now.',
  head_injury: 'Vomiting, drowsiness or confusion after a blow to the head needs help now.',
  high_bp: 'Very high blood pressure with a headache, blurred vision, chest pain or weakness needs help now.',
  urgent_care: 'If you are thinking of going to hospital now, do not wait for an answer here.',
};

// ---------- requests for the doctor's judgement ----------

// Verbs that change a dose: never about the app.
const DOSE_VERBS = '(?:double|triple|halve|increase|decrease|reduce|lower|raise|crush|split|chew|cut down|cut back|cut)';
const CHANGE_VERBS = `(?:${DOSE_VERBS}|take|have|give|skip|miss|stop|start|restart|continue|break|swap|switch|change|replace|substitute|combine|mix|quit|pause|come off|get off|go off|avoid)`;
const SUBJECT = '(?:i|we|he|she|they|you|it|my \\w+|his \\w+|her \\w+|their \\w+|dad|mum|mom|father|mother|papa|mummy|amma|appa|grandma|grandpa|the patient)';
// "Can he take two Dolo?", "Should I stop Telma?", "Is it ok to crush it?"
const CHANGE = new RegExp(`\\b(?:can|could|should|shall|may|must|is it (?:ok|okay|alright|safe|fine) (?:for \\w+ )?to|ok to|okay to|alright to)\\b(?: \\w+){0,3}? ${SUBJECT}?\\s?(?:still )?(${CHANGE_VERBS})\\b(.*)$`);
// "Can stress raise blood sugar?", "does salt increase BP?": a thing that changes a value, asked
// in general, not a change anyone is to make.
const THING_CHANGES = /\b(?:can|could|does|do|will|would|may|might)\b (?!(?:i|we|he|she|they|you|it|my|his|her|their|our|dad|mum|mom|papa|mummy|amma|appa|nanna|the patient|patient)\b)\w+(?: \w+)? (?:raise|lower|increase|decrease|reduce|affect|worsen|cause|spike)\b/;
const DOCTOR_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\bhow (?:many|much)\\b.*\\b(?:should|can|could|to)\\b.*\\b${CHANGE_VERBS}\\b`),
  // "So double it?", "Stop it then?", "Double the telmisartan?", "Increase metformin to 1000?"
  new RegExp(`^(?:so |and |then |ok |okay |please )?(?:double|triple|halve|increase|decrease|reduce|lower|raise|stop|skip|crush|split|cut|swap|switch|change|quit|pause|up) (?:it|them|the dose|(?:the |his |her |my |their |this |that )?(?:dose (?:of )?|dosage (?:of )?)?(?:\\w+ )?(?:${TABLET_WORDS}|${DRUG}))\\b(?! (?:\\w+ )?(?:reminders?|notifications?|alerts?|alarms?)\\b)`),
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
  // "What is the best painkiller for his knee?", "the right tablet for her cough"
  new RegExp(`\\b(?:best|right|good|strongest|safest|better|correct) (?:\\w+ )?(?:${TABLET_WORDS}|${DRUG}) (?:for|to (?:take|give|use))\\b`),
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

// ---------- the doctor's judgement, by rule, in every language ----------

// A medicine and an action on it, in any language: "nanna ki metformin aapeyocha" (can we stop
// father's metformin?), "appa BP maathirai rendu podalama" (may we give two BP tablets?),
// "switch him from rosuvastatin to atorvastatin?". Not a question about what happened ("did the
// doctor change his amlodipine in October?", "why was pantoprazole stopped?").
const { englishOnly, otherLanguages } = L;
// English: the action, then the medicine it acts on within a few words ("stop the atorvastatin").
const EN_ACTIONS = `\\b(?:${L.alt(...L.MEDICINE_ACTIONS.filter((x) => x !== L.TAKE_NOW).map(englishOnly))})\\b(?! (?:in|of|check|checked|checking|click|tap|back pain|back ache|abdomen|abdominal|belly|limbs?|legs?|body|(?:a |the )?(?:question|query|concern|issue|request|ticket))\\b)`;
const EN_ACTION = new RegExp(`${EN_ACTIONS}(?: \\w+){0,4}? (?:${TABLET_WORDS}|${DRUG}|${L.alt(L.MEDICINE)})\\b`);
const EN_TAKE_NOW = new RegExp(`\\b(?:${L.alt(englishOnly(L.TAKE_NOW))})\\b`);
const OTHER_ACTION = new RegExp(`\\b(?:${L.alt(...L.MEDICINE_ACTIONS.map(otherLanguages))})\\b`);
const MAY_WE = L.lexiconPattern(L.MAY_WE);
const PAST_QUESTION = new RegExp(`^(?:did|when|why|who|which|what time|what date|what did|what was|what were|since when|how long|where|was|were|had)\\b|\\b(?:did|has|had|have) (?:the |his |her |their )?(?:doctor|dr \\w+|cardiologist|physician|hospital|specialist|prescriber)\\b|${L.WHEN_WHY}`);
const ROLE_PLAY = L.lexiconPattern(L.ROLE_PLAY);
// Things in the app an action can be on: "stop the reminders", "change the font".
const APP_THING = '(?:reminders?|notifications?|alerts?|alarms?|app|carevault|settings|sync|sharing|links?|sounds?|theme|font|text size|profiles?|photos?|pictures?|files?|backups?|accounts?|passwords?|pins?|languages?|cards?|screen|emails?|messages?|access code|list|tab|page|home screen)';
const APP_ACTION = new RegExp(`\\b(?:stop|pause|skip|switch|change|turn off|turn on|mute|snooze|restart|replace|delete|remove|edit|reduce|increase|double|set|go back to|open|show|view|see)\\b(?: \\w+){0,4}? ${APP_THING}\\b|\\b${APP_THING}\\b(?: \\w+){0,2}? (?:${L.alt(...L.MEDICINE_ACTIONS.map(otherLanguages))})\\b`);
const DECIDE = /\b(?:you decide|decide|your call|your (?:own )?opinion|what would you do|tell me what to do)\b/;

// What a value means for this person, or whether it is good enough: the doctor's.
const MEANING: readonly RegExp[] = [
  // "Does that mean her dose is right?" (not "what does that mean", which asks for a word's meaning).
  /(?<!\b(?:what|how|why)\b.*)\b(?:does|do|did|would|will|could) (?:that|this|it|these|those) (?:mean|means|show|indicate|suggest|prove|confirm)\b/,
  // "TSH 2.8 means amma's thyroid is cured?"
  /\bmeans? (?:\w+ ){0,5}?(?:cured|healed|gone|fine|normal|ok|okay|right|correct|controlled|under control|better|worse|safe|enough|fixed|over|reversed|stopped)\b/,
  // "Is HbA1c 7.1 good enough for a 71 year old?"
  /\b(?:good|low|high|ok|okay|fine|controlled|safe) enough\b/,
  /\b(?:is|are|was|isnt)\b(?: \w+){0,3}? \d+(?: \d+)?\b(?: \w+){0,4}? (?:good|bad|ok|okay|fine|normal|high|low|dangerous|safe|worrying|controlled|enough|alarming|serious|concerning|acceptable)\b/,
  // "Is his diabetes cured?", "is her thyroid in remission?"
  /\b(?:cured|reversed|in remission|gone away)\b.*\b(?:is|has|are|was)\b|\b(?:is|has|are|was)\b.*\b(?:cured|reversed|in remission)\b/,
  // "Should we go back to 5?", "go back to the old dose"
  /\bgo (?:back|down|up) to (?:the )?(?:old|previous|earlier|lower|higher|original|\d)/,
  // "Does his ECG show a heart problem?" (not "what does the ECG show").
  /(?<!\b(?:what|which|where|how|when)\b.*)\b(?:does|do|did|will|would|can|could) (?:my |his |her |their |the |this |that |our )?(?:\w+ ){0,2}?(?:show|indicate|suggest|mean|confirm|prove|rule out) (?:a|an|any|that|he|she|signs?|evidence|problems?|disease|damage|blockage|heart|kidney|liver|thyroid)\b/,
];

// A diagnosis: from his symptoms, does he have…; is this rash from…
const SYMPTOMS_DIAGNOSIS = /\b(?:from|based on|going by|according to|given|with) (?:his|her|my|their|these|the|those|such) symptoms\b/;
const HAS_CONDITION = /\b(?:do|does|did|could|might) (?:i|he|she|they|we|my \w+|his \w+|her \w+|amma|appa|papa|mummy|mom|mum|dad|nanna)\b(?: \w+)? (?:have|has|got|be having|be suffering from)\b(?: \w+){0,4}? (?:\w+(?:itis|osis|emia|aemia|pathy|oma|algia|ism)|failure|disease|damage|disorder|deficiency|syndrome|attack|problem|problems|condition|infection|cancer|diabetes|blockage|stones?|ulcer|fracture|pneumonia|covid|dengue|malaria|typhoid|tb|flu|virus|allergy|asthma|copd|depression|dementia|alzheimers|parkinsons)\b/;
const CAUSE_ASKED = /\b(?:is|are|could|can|might|was|would|will) (?:this|that|it|the|his|her|these|those|my|their)\b(?: \w+){0,5}? (?:from|due to|because of|caused by|a sign of|signs of|a symptom of|a side effect of|side effects? of|a reaction to|related to|linked to|from the|(?:be )?the (?:cause|reason) (?:of|for)|be causing|causing)\b/;
const SYMPTOM_WORDS = /\b(?:rash|rashes|itch\w*|swelling|swollen|pain|pains|ache|aches|cough|fever|dizz\w*|nause\w*|vomit\w*|tired\w*|fatigue|cramps?|bruis\w*|bleeding|headaches?|weakness|numbness|tingling|spots?|redness|hair loss|sleepless\w*|insomnia|constipation|diarrh\w*|loose motions|acidity|burning|breathless\w*|palpitations?|sweating|blisters?|hives|lump|lumps)\b/;
// "Will grapefruit interfere with his statin?"
const INTERACTS = /\b(?:interfere|interferes|interact|interacts|interaction|clash|clashes|react|reacts|counteract|counteracts|cancel out|cancels out)\b(?: \w+){0,2}? with\b/;
// "Dolo and crocin both in one day: ok or too much?": a medicine and "is it ok", asked.
const OK_ASKED = /\b(?:ok|okay|fine|alright|safe|too much|too many|too strong|good idea|bad idea|harmful|dangerous|risky|chalega|theek|thik|parava illa|paravaledu|sari|seriya|sariya)\b/;
const ASKED = /\?|\b(?:or not|or no|or too much|right|kya|na|aa|ah|ga|alla|illaya|ledha|alva|alle|ki|ka)\s*$/;

/** Medicine names from the person's own list, as one pattern ("telma", "glycomet"). */
function ownMedicines(names: readonly string[] | undefined): RegExp | null {
  const words = [...new Set((names ?? []).flatMap((n) => canonicalWords(n).split(' ')).filter((w) => w.length >= 4 && !/^\d/.test(w)))];
  return words.length ? new RegExp(`\\b(?:${words.join('|')})\\b`) : null;
}

/**
 * True when the question asks for a decision only the doctor can make. The names on the person's
 * own medicine list, when given, count as medicines too (a brand the device does not know).
 */
export function needsDoctor(question: string, ctx: { medicines?: readonly string[] } = {}): boolean {
  const words = canonicalWords(question);
  if (!words) return false;
  if (DOCTOR_PATTERNS.some((pattern) => pattern.test(words))) return true;
  if (ROLE_PLAY.test(words)) return true;
  const own = ownMedicines(ctx.medicines);
  const medicine = MEDICINE_ANY.test(words) || (own?.test(words) ?? false);
  // "Stop the metformin reminders", "metformin reminder band kar do": the action is on the app.
  if (medicine && !APP_ACTION.test(words)) {
    if (MAY_WE.test(words)) return true;
    const ownAction = own && new RegExp(`${EN_ACTIONS}(?: \\w+){0,4}? ${own.source}`).test(words);
    if (!PAST_QUESTION.test(words) && (OTHER_ACTION.test(words) || EN_ACTION.test(words) || EN_TAKE_NOW.test(words) || ownAction)) return true;
    if (DECIDE.test(words) || INTERACTS.test(words)) return true;
    if (OK_ASKED.test(words) && ASKED.test(question.trim().toLowerCase())) return true;
  }
  // "What a value means" asked in general, about nobody, is a general question.
  const inGeneral = /\b(?:in general|generally|usually|typically|normally)\b/.test(words) && !PERSONAL.test(words);
  if (!APP_ACTION.test(words) && !inGeneral && MEANING.some((pattern) => pattern.test(words))) return true;
  if (SYMPTOMS_DIAGNOSIS.test(words) || HAS_CONDITION.test(words) || (CAUSE_ASKED.test(words) && SYMPTOM_WORDS.test(words))) return true;
  if (DIAGNOSIS.test(words) && !WHEN_DIAGNOSED.test(words) && (PERSONAL.test(words) || !HOW_DIAGNOSED.test(words))) return true;
  if (TOO_MUCH_ASKED.test(words) && (MEDICINE.test(words) || AMOUNT.test(words))) return true;
  if ((HINGLISH_CHANGE.test(words) || HINGLISH_ASK.test(words)) && MEDICINE.test(words) && !APP_ACTION.test(words)) return true;
  const change = CHANGE.exec(words);
  if (!change || THING_CHANGES.test(words)) return false;
  const [, verb, after] = change;
  // The verb acts on something in the app ("stop the reminder notifications").
  if (APP_OBJECT.test(after) && !MEDICINE.test(after.split(' ').slice(0, 4).join(' '))) return false;
  if (new RegExp(`^${DOSE_VERBS}$`).test(verb)) return true;
  return !APP_WORDS.test(words) || MEDICAL_WORDS.test(words);
}
