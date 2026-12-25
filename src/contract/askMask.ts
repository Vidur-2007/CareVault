// Before Ask sends a question and records to the model (Qwen on Modal, or Gemini), the device takes
// out who the person is, in the style of InferenceGuard (github.com/GIND123/Inference-Guard): a
// layer between the app and the model that rewrites the request, and rewrites the answer back.
//
// - Names: the person's name becomes "Patient A", the caregiver's "Caregiver A", other people on
//   this device "Family member 1", 2…, and doctors "Doctor 1", 2… (the saved ones, and any "Dr." name):
//   the same doctor is the same placeholder in the question and every record, so "prescriptions
//   from Dr. Rao" still finds them.
//   Anyone else named with a title ("Mr. Sharma", "Smt. Radha") or in a name field ("Witness: …")
//   becomes "Person 1", 2…. A name the device does not know, written with no title or field, stays.
//   A name that is also a word ("Mark", "Rose") counts where it reads as one, also as someone says
//   who they are or signs off ("Mark here: …", "This is Rose", "Thanks, Mark").
// - Removed for good: dates of birth, phone numbers in any grouping (an Indian mobile as 5-5, 4-3-3,
//   3-3-4…, with or without +91 or 0), email addresses, street addresses (a house number, building,
//   numbered or named street or landmark, with the rest of the address line) and PIN codes (spaced
//   too, and after any place), and patient or record numbers: UHID, MRN, IP and OP, registration,
//   report, lab, sample, bill, insurance, TPA, policy, claim, member, Aadhaar, ABHA, PAN, passport,
//   voter ID, driving licence…, labelled, in any grouping, and unlabelled codes shaped like them
//   ("LD-HB-66190", "KMC/26/03317"), never a medicine's strength or a test's value ("Pan-D 40", "TSH 4.5").
// - Places: hospitals, clinics and labs become "Hospital 1", 2…, and cities, towns and neighbourhoods
//   "City 1", 2…: the known ones by name (the gazetteer in askPlaces.ts, in any case and before a
//   postposition: "Thanjavur la", "Kottayam il ninnu", "Chennaila"), others by their endings
//   ("…nagar", "…puram", "…halli") or by where they stand ("lives in …", "moved from … to …", "…
//   district", after a hospital). Names of diseases, scores and foods with a place in them stay
//   ("Bombay blood group", "Madras eye", "Delhi belly", "Glasgow coma scale").
//
// Names and places are put back into the model's answer on the device, so the screen shows them as
// usual. What was removed is never sent and never needed back.
//
// What was masked is counted by kind (names, places, ID numbers…), never with the values, so Ask
// can say what it took out. A general question (no records, for Gemini) is masked the same way.
import type { AskChunk } from './assistant';
import type { SentTurn } from './askHistory';
import { INDIAN_PLACES, LOCALITIES, PLACE_IDIOMS, PLACE_TERM_AFTER, PLACES_ABROAD, PLACES_CAPITAL_ONLY, POSTPOSITIONS } from './askPlaces';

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
  /** Doctors' names: masked as doctors ("Doctor 1"), even when they share a word with the person's name. */
  prescribers?: readonly string[];
}

/** What masking replaces or removes. The values themselves are never kept with the counts. */
export type MaskKind = 'name' | 'place' | 'doctor' | 'id' | 'birth' | 'phone' | 'email' | 'address' | 'contact' | 'relative';
/** How many different things of each kind were masked. Kinds with none are left out. */
export type MaskCounts = Partial<Record<MaskKind, number>>;

export interface Deidentified {
  question: string;
  records: AskChunk[];
  /** The earlier turns of the conversation, masked the same way: only when some were given. */
  history?: SentTurn[];
  /** Puts the replaced names and places back into text the model wrote. */
  restore(text: string): string;
  /** What was masked, counted by kind: never the values. */
  masked: MaskCounts;
}

export interface DeidentifyOptions {
  /** Mask doctors' names ("Doctor 1"). On unless set to false: nothing CareVault sends keeps them. */
  maskDoctors?: boolean;
  /** Earlier turns of the conversation (askHistory.ts), masked with the same placeholders. */
  history?: readonly SentTurn[];
}

export const PATIENT = 'Patient A';
export const CAREGIVER = 'Caregiver A';
/** The emergency contact, when the contact names someone other than the person and the caregiver. */
export const CONTACT = 'Contact A';
export const REMOVED = {
  birth: '[date of birth removed]',
  phone: '[phone removed]',
  email: '[email removed]',
  address: '[address removed]',
  id: '[ID removed]',
  contact: '[contact removed]',
  relative: '[relative removed]',
} as const;

// Words in an emergency contact that say who the person is to them, not their name.
const CONTACT_WORDS = new Set(['son', 'daughter', 'wife', 'husband', 'brother', 'sister', 'father', 'mother', 'uncle', 'aunt', 'nephew', 'niece',
  'cousin', 'grandson', 'granddaughter', 'friend', 'neighbour', 'neighbor', 'relative', 'caregiver', 'carer', 'guardian', 'in', 'law', 'and',
  'or', 'of', 'the', 'call', 'phone', 'mobile', 'mob', 'ph', 'tel', 'cell', 'whatsapp', 'contact', 'emergency', 'home', 'office', 'work', 'no']);

/**
 * The name in an emergency contact as people write it ("Anjali Iyer, +91 90000 00000",
 * "Ravi (son) 98400 12345"): the words before the number, without the relation. '' when none.
 */
export function contactName(contact: string | null | undefined): string {
  const words = (contact ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' ')
    .split(/[^\p{L}'’.-]+/u)
    .map((w) => w.replace(/^[.'’-]+|[.'’-]+$/g, ''))
    .filter((w) => w.length > 0 && !CONTACT_WORDS.has(w.toLowerCase()) && !TITLES.has(w.toLowerCase()));
  const name = words.join(' ');
  return name.replace(/[^\p{L}]/gu, '').length >= 3 ? name : '';
}

/** The names of the other people on this device, their caregivers and emergency contacts, once each. */
export function otherPeople(profiles: readonly { name: string; caregiverName?: string | null; emergencyContact?: string | null }[]): string[] {
  const names = profiles.flatMap((p) => [p.name, p.caregiverName ?? '', contactName(p.emergencyContact)]).map((n) => n.trim()).filter(Boolean);
  return [...new Map(names.map((n) => [n.toLowerCase(), n])).values()];
}

// The server takes at most these (server/ask.ts); a replacement may be a little longer than the text.
const MAX_QUESTION = 500;
const MAX_RECORD_TEXT = 1_500;
/** An earlier answer, masked, as the server takes it (server/askHistory.ts MAX_HISTORY_ANSWER). */
const MAX_HISTORY_ANSWER_SENT = 1_000;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The words as written, not inside a longer word. */
const exact = (s: string, flags = 'giu') => new RegExp(`(?<![\\p{L}\\p{N}])${escape(s).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, flags);

/** Each letter either way: a label matched in any case inside a case-sensitive pattern. */
const anyCase = (s: string) => s.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);

const TITLES = new Set(['mr', 'mrs', 'ms', 'mx', 'miss', 'dr', 'shri', 'sri', 'smt', 'kumari', 'master', 'baby']);
const nameParts = (name: string) =>
  name.split(/[\s,.]+/).filter((p) => p.length >= 3 && !TITLES.has(p.toLowerCase()));
// Names that are also everyday words ("Will review in 3 months", "May cause drowsiness"). They match
// only as written with a capital, and only where they read as a name: with a title, next to the rest
// of the name, in a name field, in the middle of a sentence, or at its start before "is", "has"…
// ("Grace has a fever"). In capitals they need the title, the rest of the name or the field.
const WORDS = new Set(['will', 'may', 'grace', 'hope', 'joy', 'faith', 'rose', 'lily', 'ivy', 'iris', 'ruby', 'amber', 'dawn', 'june',
  'april', 'august', 'summer', 'sunny', 'mark', 'bill', 'art', 'rich', 'guy', 'pat', 'ray', 'gene', 'chase', 'hunter', 'mason', 'page',
  'sky', 'star', 'cash', 'king', 'young', 'long', 'white', 'black', 'brown', 'green', 'gray', 'grey', 'rice', 'little', 'small', 'hall',
  'wood', 'moon', 'deep', 'honey', 'pearl', 'rosy', 'cherry', 'crystal', 'heather', 'holly', 'jasmine', 'violet', 'olive']);
// Names that are words only in other languages or as abbreviations: any capitalised use is the name.
const CAPITAL_ONLY = new Set(['asha', 'usha', 'raj', 'jay', 'dev', 'ram', 'hari']);
const TITLE_BEFORE = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Mx|Miss|Master|Baby|Shri|Sri|Smt|Kumari|MR|MRS|MS|SHRI|SMT)\.?\s+$/u;
const NAME_FIELD_BEFORE = new RegExp(String.raw`(?:^|[^\p{L}])${anyCase('(?:name|patient|pt|attendant|caregiver|informant|witness)')}\.?\s*[:\-]\s*$`, 'u');
const SENTENCE_START = /(?:^|[.!?:;\n•*"“(\-–]\s*)$/u;
// Someone saying who they are, or signing off: "Mark here: …", "Rose this side", "This is Mark",
// "Myself Grace", "Thanks, Mark", "— Will" at the end.
const INTRO_BEFORE = /(?:^|[^\p{L}])(?:this\s+is|i\s+am|i['’]m|myself|regards|thanks|thank\s+you|cheers|yours)[,.!]?\s*$/iu;
const INTRO_AFTER = /^\s+(?:here|this\s+side|speaking)(?![\p{L}])/u;
const SIGN_OFF_BEFORE = /(?:^|[\n—–-]|,)\s*$/u;
const NAME_VERB_AFTER = /^(?:['’]s\b|\s+(?:is|was|has|had|does|did|takes|took|feels|felt|says|said|needs|needed|complains|complained|reports|reported|went|came|gets|got|seems|looks|lives|lived|uses|used|wants|wanted|isn['’]t|wasn['’]t|hasn['’]t|doesn['’]t|didn['’]t)\b)/u;

// Labelled numbers that point at a person: hospital, insurer and government identifiers. Any of them
// may end in "no", "number", "id" or "#": "mrn no 7788123", "UHID no. 4471".
const ID_LABEL = String.raw`(?:(?:patient\s*(?:id|no\.?|number)|pt\.?\s*id|uhid|mrn|m\.?\s?r\.?\s*(?:no\.?|number)|medical\s+record\s+(?:no\.?|number)|hospital\s*(?:id|no\.?|number)|reg(?:istration|n)?\.?\s*(?:id|no\.?|number)|i\.?p\.?d?\.?\s*no\.?|o\.?p\.?d?\.?\s*no\.?|(?:lab|sample|specimen|accession|barcode|report|test|visit|case|file|token|bill|invoice|receipt|ref(?:erence)?|admission|discharge|card|employee|customer|esic?|cghs|ration\s*card|voter(?:\s*id)?|epic|d\.?l\.?|driving\s*licen[cs]e|licen[cs]e|mrd|hosp|ipd|opd)\.?\s*(?:id|no\.?|number|code)|c\.?r\.?\s*no\.?|aadhaa?r(?:\s*card)?|abha|health\s*id|insurance\s*(?:id|no\.?|number)|policy\s*(?:no\.?|number)|member\s*id|ssn|nhs\s*(?:no\.?|number))(?:\s*(?:no|num|number|id)\b\.?|\s*#)?)`;
// The number: 14 digits in ABHA's groups or 12 in Aadhaar's (whole, whatever the separator), or one
// run of letters, digits and /-.@ with a digit in it, after a few letters if any ("TNH 552 018 734"),
// and the groups of digits that follow it after a space ("552 018 734"), unless they are a dose.
const ID_LETTERS = String.raw`(?:(?!(?:is|was|are|no|num|number|id|of|for|and|the|in|on|at|to|card|code)\b)[A-Z]{2,5}[ \t](?=\d))`;
const NOT_A_DOSE = String.raw`(?![ \t]*(?:%|\/|(?:mg|mcg|µg|ug|g|gm|ml|mL|l|iu|IU|units?|tabs?|tablets?|caps?|mmhg|mmHg|mmol|meq|mEq|x|times|days?|weeks?|months?|years?|hrs?|hours?|cells|cumm|lakhs?)(?![\p{L}])))`;
const ID_VALUE = String.raw`(?:\d{2}([\s-]?)\d{4}\1\d{4}\1\d{4}(?!\d)|(?:[X*]{4}[\s-]?){2}\d{4}(?!\d)|\d{4}([\s-]?)\d{4}\2\d{4}(?!\d)|${ID_LETTERS}?(?=[A-Z0-9/@.\-]*\d)[A-Z0-9@](?:[A-Z0-9/@.\-]*[A-Z0-9])?(?:[ \t]\d{3,7}(?![\p{L}\d]|[.,/]\d)${NOT_A_DOSE})*)`;
const ID_RE = new RegExp(String.raw`\b${ID_LABEL}\s*[:#.\-]?\s*${ID_VALUE}`, 'giu');
// Insurance, TPA, policy, claim and member numbers, and passports, written loosely: "Insurance TPA ID
// 5502-881-334", "insurance policy NHC-PL-88305127", "passport Z1234567". With no "no" or "ID" the
// label alone says little, so the number must have four digits or more ("insurance 5 lakh" stays).
const ID_CHAIN_WORD = String.raw`(?:(?:health|medical)\s+insurance|insurance|mediclaim|tpa|policy|claim|member(?:ship)?|cashless|passport|ayushman(?:\s+bharat)?|pm-?jay)`;
const ID_CHAIN_RE = new RegExp(String.raw`\b${ID_CHAIN_WORD}(?:\s+(?:${ID_CHAIN_WORD}|card|id|no\.?|num(?:ber)?|#))*\s*[:#.\-]?\s*(?:${ID_VALUE})`, 'giu');
// A code with no label that has the shape of a hospital's or lab's number: capitals, then digits, in
// groups ("AB12345", "LD-HB-66190", "KMC/26/03317", "TNH 552 018 734"). Not a medicine and its
// strength ("Pan-D 40", "DOLO 650"), a test and its value ("TSH 4.5", "BP 220/130", "PLT 250000") or
// a disease ("COVID-19"): those have fewer digits, a space before a single number, or a unit after.
const CODE_RES: RegExp[] = [
  new RegExp(String.raw`(?<![\p{L}\p{N}/.-])[A-Z]{2,5}(?:[-/][A-Z]{1,5})*[-/]?\d{4,}(?:[-/][A-Z0-9]+)*(?![\p{L}\p{N}]|[.,]\d)${NOT_A_DOSE}`, 'gu'),
  new RegExp(String.raw`(?<![\p{L}\p{N}/.-])[A-Z]{2,5}(?:[-/][A-Z0-9]{1,6})*[-/]\d{2,}(?:[-/][A-Z0-9]+)+(?![\p{L}\p{N}]|[.,]\d)${NOT_A_DOSE}`, 'gu'),
  new RegExp(String.raw`(?<![\p{L}\p{N}/.-])[A-Z]{2,5}[ \t]\d{3,4}(?:[ \t]\d{3,4}){2,3}(?![\p{L}\p{N}]|[.,]\d)${NOT_A_DOSE}`, 'gu'),
];
const LAB_WORDS = new Set(['PLT', 'TLC', 'WBC', 'RBC', 'ANC', 'ALC', 'AEC', 'ESR', 'CRP', 'TSH', 'LDL', 'HDL', 'FBS', 'PPBS', 'RBS', 'GRBS', 'SGPT', 'SGOT',
  'ALT', 'AST', 'ALP', 'GGT', 'BUN', 'INR', 'PCV', 'MCV', 'MCH', 'BP', 'HR', 'PR', 'RR', 'CBC', 'CD', 'IU', 'VIT', 'PSA', 'CEA', 'AFP', 'HB',
  'HGB', 'HBA', 'EF', 'QTC', 'CPK', 'LDH', 'HIV', 'HCV', 'HBV', 'COVID', 'SARS', 'ICD', 'ISO', 'IS', 'NABL', 'FY', 'AD', 'BC', 'CE', 'AM', 'PM',
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'SEPT', 'OCT', 'NOV', 'DEC', 'TAB', 'TABS', 'CAP', 'INJ', 'SYP', 'SR', 'XR', 'ER']);
// PAN, labelled or not: five letters (the fourth the holder type, P for a person), four digits, a letter.
const PAN_RES: RegExp[] = [
  /\bpan(?:\s*(?:card|no\.?|number|#))?\s*[:#.-]?\s*[a-z]{5}\d{4}[a-z](?![a-z0-9])/gi,
  /(?<![A-Za-z0-9])[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z](?![A-Za-z0-9])/g,
];
// An ABHA address: name@abdm (or @sbx in the sandbox).
const ABHA_ADDRESS_RE = /(?:\babha\s*(?:address|id)?\s*[:#.-]?\s*)?[\w.+-]+@(?:abdm|sbx)(?![\w.]*\.[a-z])/gi;
// ABHA (14 digits as 2-4-4-4) and Aadhaar (12 as 4-4-4) with no label, one separator throughout.
// Aadhaar never starts with 0, so a landline such as 0422 2345 6789 is not one.
const GROUPED_ID_RES: RegExp[] = [
  /(?<![\w+]|\d[.\s-])\d{2}([\s-])\d{4}\1\d{4}\1\d{4}(?![\w]|[.\s-]\d)/g,
  /(?<![\w+]|\d[.\s-])[1-9]\d{3}([\s-])\d{4}\1\d{4}(?![\w]|[.\s-]\d)/g,
];

const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const DATE = String.raw`(?:\d{1,4}[/.\- ]\d{1,2}[/.\- ]\d{1,4}|\d{1,2}(?:st|nd|rd|th)?[\s\-/.]+${MONTH}\.?[\s\-/.,]+\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+\d{4}|${MONTH}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4})(?![\p{L}\d])`;
// "DOB: 12/03/1955", "her date of birth is 02.07.1958", "Age/DOB: 71 Y / 12-Mar-1955" (the age stays).
const BIRTH_RE = new RegExp(String.raw`\b(d\.?\s?o\.?\s?b\.?|date\s+of\s+birth|birth\s*date|year\s+of\s+birth|y\.?o\.?b\.?|born(?:\s+on|\s+in)?)([\s:.\-=]*(?:(?:is|was|on|in)\s+)?)(\d{1,3}\s*(?:y|yrs?|years?)\.?\s*[/,|]\s*)?${DATE}`, 'giu');

const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

// Phone numbers by their usual shapes. Lab values and printed ranges ("150000 - 450000") have none.
const PHONE_RES: RegExp[] = [
  /\b(?:phone|ph|tel|telephone|mobile|mob|cell|contact\s+no|whatsapp)\b\.?\s*[:-]?\s*\+?\d[\d\s()-]{5,}\d/gi,
  /(?<![\w+])\+\d{1,3}(?:[\s-]?\(?\d{1,5}\)?){2,4}(?!\d)/g, // +91 90000 00000, +91 44 2811 2233, +1 (555) 123-4567
  /(?<!\w|\d\.)0?[6-9]\d{4}[\s-]?\d{5}(?!\w|\.\d)/g, // Indian mobile: 98400 12345
  /(?<![\w(]|\d\.)\(0\d{2,4}\)[\s-]?\d{3,4}[\s-]?\d{3,4}(?!\w|\.\d)/g, // landline: (044) 2811 2233
  /(?<!\w|\d\.)0\d{2,4}[\s-]\d{3,4}[\s-]?\d{3,4}(?!\w|\.\d)/g, // landline: 044-2345 6789, 044-28112233, 080 2345 6789
  /(?<!\w|\d\.)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\w|\.\d)/g, // (555) 123-4567
];
// An Indian mobile in any grouping ("8794 102 335", "879 410 2335", "87 94 10 23 35"), with or
// without +91, 91 or 0 before it: ten digits in all, the first 6 to 9. Groups are joined by one space
// or hyphen, so a range ("150 - 450") or a decimal is never one.
const MOBILE_GROUPED_RE = /(?<![\w+.]|\d[\s-])(?:(?:\+?91|0)[\s-]?)?[6-9]\d{1,4}(?:[\s-]\d{2,5}){1,4}(?![\w]|[.,]\d|[\s-]\d)/g;
const isMobile = (m: string) => {
  const digits = m.replace(/\D/g, '');
  const rest = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  return rest.length === 10 && /^[6-9]/.test(rest);
};
// Long runs of digits: Aadhaar, ABHA and others printed whole.
const LONG_ID_RES: RegExp[] = [/(?<!\w|\d\.)\d{11,16}(?!\w|\.\d)/g];

// What is left of an address line after the street or house number: up to five more parts, each a
// few capitalised words ("Mylapore", "Sector 21", "2nd Cross", "Hyderabad"), then a PIN code. It stops
// at the end of the line, at a full stop or lowercase word, and at a field label ("Phone:", "Dr").
const ADDRESS_STOP = String.raw`(?:Phone|Ph|Tel|Mobile|Mob|Cell|Email|E-mail|Doctor|Dr|Age|Sex|Gender|Date|DOB|Tests?|Medicines?|Place|Diagnosis|Aadhaar|Aadhar|UHID|MRN|PAN|ABHA|Patient|Caregiver|Family|Hospital|City|Person|Contact|Seen|Visit|Ref|Referred|Bill|Policy|Name|Mr|Mrs|Ms|Smt|Shri|Sri|Note|Rx|Tab|Tablet|Cap|Syrup|Inj|Report|Admitted|Discharged|Follow|Review|Next|Emergency|WhatsApp|Call|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?![\p{L}])`;
const ADDRESS_WORD = String.raw`(?!${ADDRESS_STOP})[A-Z][\p{L}'’-]*(?![\p{L}'’-])`;
const ADDRESS_PART = String.raw`(?:\d{1,4}(?:st|nd|rd|th)?[ \t]+)?${ADDRESS_WORD}(?:[ \t]+${ADDRESS_WORD}){0,3}(?:[ \t]+\d{1,4}[A-Z]?(?![\d\p{L}]))?(?![ \t]*:)`;
const ADDRESS_SEP = String.raw`(?:,[ \t]*|[ \t]+)`;
const PIN = String.raw`[1-9]\d{2}[ \t]?\d{3}(?![\d\p{L}])`;
const ADDRESS_REST = String.raw`(?:${ADDRESS_SEP}${ADDRESS_PART}){0,5}(?:(?:,[ \t]*|[ \t]*[-–]?[ \t]*)${PIN})?`;
const STREET = String.raw`(?:Street|St\.|Road|Rd\.|Avenue|Ave\.|Lane|Nagar|Colony|Layout|Main\s+Road|Salai|Marg|Cross|Circle|Chowk|Highway|Boulevard)`;
// House numbers as Indian addresses write them: "H.No 3-4-567", "Flat 3B", "Plot 56", "Door No 22/4", "#12".
// Words that end a building's name: "Tulasi Residency", "Sea View Apartments", "Sai Nivas".
const BUILDING = String.raw`(?:Residency|Residences|Apartments?|Apts\.?|Towers?|Enclave|Heights|Mansion|Nivas|Niwas|Nilayam|Bhavan|Bhawan|Sadan|Villas?|Plaza|Manor|Arcade)`;
const HOUSE_LABEL = String.raw`(?:${anyCase('h')}\.?\s?${anyCase('no')}|${anyCase('house no')}|${anyCase('door no')}|${anyCase('d')}\.\s?${anyCase('no')}|${anyCase('shop no')}|Flat(?:\s+[Nn]o)?|FLAT|Plot(?:\s+[Nn]o)?|PLOT|Apt)`;
const HOUSE_NUMBER = String.raw`\d{1,5}[A-Za-z]?(?:[-/](?:\d{1,5}[A-Za-z]?|[A-Za-z]))*`;
const ADDRESS_RES: RegExp[] = [
  /\b(?:address|addr\.?|residence|resides\s+at)\s*[:.-]?\s*[^\n;"]+?(?=$|\n|;|"|\.\s|\s(?:Doctor|Place|Tests|Medicines|Phone|Mobile|Age|Sex|Date)\b)/gi,
  new RegExp(String.raw`(?<![\p{L}])${HOUSE_LABEL}\.?\s*[:\-]?\s*#?${HOUSE_NUMBER}(?![\p{L}\d])${ADDRESS_REST}`, 'gu'),
  new RegExp(String.raw`\b(?:(?:No|Flat|Door|H\.?\s?No)\.?\s*)?\d{1,5}[A-Za-z]?(?:[/-]\d{1,4})?,?\s+(?:[A-Z][\p{L}']*\.?,?\s+){0,3}${STREET}(?![\p{L}])${ADDRESS_REST}`, 'gu'),
  // "#12, Gandhi Bazaar" and the Hyderabad style "3-4-567, Barkatpura" (never a date: three digits last).
  new RegExp(String.raw`(?:(?<![\w#])#\s?${HOUSE_NUMBER}|(?<![\w/-])\d{1,2}-\d{1,3}-(?:\d{3}|\d{1,3}(?:/[\dA-Za-z]+)+))(?![\w-])(?:${ADDRESS_SEP}${ADDRESS_PART}){1,5}(?:(?:,[ \t]*|[ \t]*[-–]?[ \t]*)${PIN})?`, 'gu'),
  // "Tulasi Residency, 3rd Main Road, Malleshwaram": a building's name and the rest of the line.
  new RegExp(String.raw`(?<![\p{L}])(?:${ADDRESS_WORD}[ \t]+){1,3}${BUILDING}(?![\p{L}])${ADDRESS_REST}`, 'gu'),
  // "3rd Main Road", "2nd Cross, Jayanagar", "Sector 21, Noida": a numbered street or sector.
  new RegExp(String.raw`(?<![\p{L}\d])(?:(?:(?:No|#)\.?[ \t]*)?\d{1,5}[A-Z]?(?:[/-]\d{1,4})?,?[ \t]+)?(?:\d{1,2}(?:st|nd|rd|th)[ \t]+(?:${ADDRESS_WORD}[ \t]+){0,2}(?:Main|Cross|Street|Road|Avenue|Lane|Block|Sector)|Sector[ \t-]?\d{1,3}[A-Z]?)(?![\p{L}\d])${ADDRESS_REST}`, 'gu'),
  // "Pillaiyar Koil Street", "MG Road, Indiranagar": a named street, with no house number.
  // Not "Met With Road Traffic Accident".
  new RegExp(String.raw`(?<![\p{L}])(?!(?:The|On|In|At|By|To|From|Off|Of|Near|Opposite|Opp|Via|With|Met|Hit|Main|Ring|Service|Old|New|A|An)[ \t])(?:${ADDRESS_WORD}[ \t]+){1,3}(?:Street|Road|Salai|Marg|Lane|Avenue)(?![\p{L}])(?![ \t]+(?:[Aa]ccident|[Tt]raffic|RTA|[Ss]afety|[Tt]rip|[Ss]ide))${ADDRESS_REST}`, 'gu'),
  // "near Hanuman Temple", "opp. Govt Bus Stand": a landmark that places a home.
  new RegExp(String.raw`\b(?:${anyCase('near')}|${anyCase('opp')}\.?|${anyCase('opposite')}|${anyCase('behind')}|${anyCase('beside')})[ \t]+(?:${ADDRESS_WORD}[ \t]+){1,3}(?:Temple|Kovil|Koil|Mandir|Church|Mosque|Masjid|Gurudwara|School|Bus[ \t]+Stand|Bus[ \t]+Stop|Bus[ \t]+Depot|Railway[ \t]+Station|Metro[ \t]+Station|Station|Park|Circle|Market|Petrol[ \t]+(?:Bunk|Pump)|Post[ \t]+Office|Water[ \t]+Tank)(?![\p{L}])${ADDRESS_REST}`, 'gu'),
  /\b(?:pin(?:\s*code)?|pincode|postal\s+code|zip(?:\s*code)?)\s*[:.-]?\s*(?:[1-9]\d{2}[ \t]?\d{3}|\d{5}(?:-\d{4})?)(?![\d\p{L}])/giu,
];
// A PIN code after a word not on the list makes that word a place: "Kumbalgodu 560074". Not a count
// or an amount ("Platelets 250000", "Paid 150000"), and never with a unit after it.
const WORD_PIN_RE = new RegExp(String.raw`(?<![\p{L}\p{N}])([A-Z][a-z]{3,})([ \t]*[-–,]?[ \t]*)([1-8]\d{2}[ \t]?\d{3})(?![\d\p{L}]|[.,]\d)${NOT_A_DOSE}`, 'gu');
const NOT_BEFORE_PIN = new Set(['platelets', 'platelet', 'count', 'counts', 'total', 'value', 'level', 'levels', 'result', 'results', 'units', 'dose',
  'amount', 'paid', 'bill', 'cost', 'fee', 'fees', 'price', 'package', 'balance', 'deposit', 'advance', 'claim', 'sum', 'insured', 'cover',
  'rupees', 'salary', 'income', 'steps', 'calories', 'range', 'reference', 'normal', 'about', 'around', 'only', 'than', 'over', 'under']);
// A PIN code right after a place that is already a placeholder: "City 1 560003", "City 1, 600 041".
const PIN_AFTER_PLACE_RE = new RegExp(String.raw`\b((?:City|Hospital) \d+)[ \t]*[-–,]?[ \t]*${PIN}${NOT_A_DOSE}`, 'gu');
// A PIN code joined to a place after a comma, once known cities are placeholders: "…, Erode - 638001".
const PLACE_PIN_RE = new RegExp(String.raw`(?<=\p{L},[ \t]*[A-Z][a-z]+[ \t]*[-–][ \t]*)${PIN}(?![ \t]*(?:\/|[a-zµμ%]))`, 'gu');
// "S/o Ramesh", "W/o Mr. Kumar": a relative's name in an Indian record.
const RELATIVE_RE = /\b[SDWC]\/[Oo]\.?\s+(?:(?:Mr|Mrs|Shri|Sri|Smt)\.?\s+)?[A-Z][\p{L}]*(?:\s+[A-Z][\p{L}]*){0,2}/gu;

const FACILITY_WORD = String.raw`(?:Hospitals?|Clinics?|Polyclinic|Medical\s+Cent(?:re|er)|Medical\s+College|Health\s?[Cc]are|Nursing\s+Home|Diagnostics?(?:\s+Cent(?:re|er))?|Laborator(?:y|ies)|(?:[A-Z][a-z]+)?Labs|PathLab|Scans?\s+Cent(?:re|er)|Imaging\s+Cent(?:re|er)|(?:Dialysis|Cancer|Heart|Kidney|Eye|Dental|Health|Wellness|Fertility|IVF|Maternity|Diabetes|Diabetic|Ortho(?:paedic)?|Physiotherapy|Physio|Rehab(?:ilitation)?|Skin|Child|Children['’]s|Women['’]s|Neuro|Cardiac|Trauma|Speciality|Specialty|Care|Medicare|Treatment)\s+Cent(?:re|er)|Path(?:ology)?\s+Lab|Blood\s+Bank|Dispensary|Nethralaya|Hrudayalaya|Medicals|Institute(?:\s+of(?:\s+[A-Z&][\p{L}&]*)+)?)`;
// One to five capitalised words before the word: "Sunrise Heart and Diabetes Clinic". Not "Hospital 1".
const FACILITY_RE = new RegExp(String.raw`(?<![\p{L}])(?:St\.\s+)?(?:[A-Z][\p{L}&'’-]*\s+(?:(?:and|&|of)\s+)?){1,5}${FACILITY_WORD}(?![\p{L}])(?!\s+\d)`, 'gu');
// A lab or clinic named after a doctor ("Dr Lal PathLabs", "Dr. Rao's Clinic") is a place, not a doctor.
const DOCTOR_FACILITY_RE = new RegExp(String.raw`(?<![\p{L}])Dr\.?\s+(?:[A-Z][\p{L}'’-]*\s+){0,3}(?:[A-Z][\p{L}]*)?(?:${FACILITY_WORD}|Lab)(?![\p{L}])(?!\s+\d)`, 'gu');

// Places by name, from the gazetteer in askPlaces.ts: Indian cities, towns and district headquarters,
// the neighbourhoods of the largest cities, and a few cities abroad. In any case, on word boundaries,
// and before a postposition joined to them ("Chennaila", "Hyderabadlo"); some only with a capital.
const alternation = (xs: readonly string[]) =>
  [...new Set(xs)].sort((a, b) => b.length - a.length).map((x) => escape(x).replace(/\s+/g, '[\\s-]+')).join('|');
const POSTPOSITION = `(?:${POSTPOSITIONS.join('|')})`;
const PLACE_ANY_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${alternation([...INDIAN_PLACES, ...LOCALITIES, ...PLACES_ABROAD])})(${POSTPOSITION})?(?![\\p{L}\\p{N}])`, 'giu');
const PLACE_CAPITAL_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${alternation(PLACES_CAPITAL_ONLY)})(?![\\p{L}\\p{N}])`, 'gu');
// Medical and food names with a place in them stay as written: "Bombay blood group", "Madras eye",
// "Glasgow coma scale" (but not "chennai eye hospital").
const PLACE_IDIOM_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternation(PLACE_IDIOMS)}|(?:${alternation([...INDIAN_PLACES, ...PLACES_ABROAD])})[ \\t]+(?:${PLACE_TERM_AFTER.join('|')}))(?![\\p{L}\\p{N}])(?![ \\t]+(?:hospitals?|clinics?|cent(?:re|er)|care|institute))`, 'giu');
// Places not on the list, by the endings Indian place names have: "Ramnagar", "Ramapuram",
// "Bommanahalli", "Kukatpally", "Daryaganj", "Ghaziabad", "Goregaon", and in two words "Anna Nagar",
// "Shalimar Bagh". Only as written with a capital.
const PLACE_ENDING = String.raw`(?:nagar|nagaram|puram|pakkam|halli|palli|pally|palya|palayam|pettai|ganj|abad|garh|gaon|bagh|vihar|sandra|guda|peth|pur|pura|kudi|gudi|patnam|wadi|kottai)`;
const PLACE_ENDING_RE = new RegExp(String.raw`(?<![\p{L}\p{N}])[A-Z][a-z]{2,}${PLACE_ENDING}(?![\p{L}\p{N}])`, 'gu');
const PLACE_TWO_WORD_RE = new RegExp(String.raw`(?<![\p{L}\p{N}])[A-Z][a-z]{2,}[ \t]+(?:Nagar|Colony|Vihar|Enclave|Layout|Puram|Bagh|Ganj|Bazaar|Bazar|Peth|Halli|Palya|Kunj)(?![\p{L}\p{N}])(?![ \t]+[Cc]ount)`, 'gu');
// Words with those endings that are not places: surnames, words, medicine and disease names.
const NOT_A_PLACE_ENDING = new Set(['kapur', 'bhatnagar', 'anganwadi', 'balwadi', 'purpura', 'cassandra', 'alessandra']);
// Places not on the list, found by where they stand. Words that are never a place there are left alone.
const NOT_A_PLACE = new Set(['the', 'this', 'that', 'these', 'those', 'his', 'her', 'their', 'our', 'my', 'your', 'its', 'a', 'an',
  'patient', 'caregiver', 'family', 'hospital', 'city', 'doctor', 'person', 'home', 'work', 'office', 'school', 'ward', 'room', 'bed',
  'india', 'indian', 'usa', 'america', 'england', 'britain', 'canada', 'australia', 'europe', 'emergency', 'casualty', 'department',
  'dept', 'unit', 'branch', 'campus', 'medicine', 'surgery', 'report', 'reports', 'review', 'today', 'tomorrow', 'yesterday', 'next',
  'last', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'and', 'or', 'with', 'for', 'pharmacy', 'chemist',
  'clinic', 'lab', 'college', 'temple', 'church', 'mosque', 'market', 'gym', 'bathroom', 'toilet', 'sleep', 'health', 'is', 'of', 'place']);
// Departments read like places after a hospital's name: "Hospital 1, Cardiology".
const isPlaceWord = (w: string) => !NOT_A_PLACE.has(w.toLowerCase()) && !/(?:ology|iatry|iatrics|ics|ery|ine|ogy)$/i.test(w);
const PLACE_WORDS = String.raw`[A-Z][a-z]{2,}(?:[ \t]+[A-Z][a-z]{2,})?`;
// "lives in Tirunelveli", "moved from Nellore to Hosur", "is from Erode", "native of Guntur".
const PLACE_CONTEXT_RE = new RegExp(String.raw`(\b(?:${anyCase('(?:lives?|living|lived|resides?|residing|resided|stays?|staying|stayed|settled|based|moved|moving|relocated|relocating|travel(?:l?ing|l?ed|s)?|trip|flew|flying|went|going|came|coming|returned|returning|hails|hailing)')}[ \t]+(?:back[ \t]+)?(?:in|at|to|from|near|of)|${anyCase('(?:is|are|am|was|were|patient|family|originally|native)')}[ \t]+(?:from|of))[ \t]+)(${PLACE_WORDS})((?:[ \t]+(?:to|and|or|from)[ \t]+${PLACE_WORDS})*)`, 'gu');
// "native place Kumbalgodu", "village: Melur", "Dist. Kolar", "Chikkaballapur district", "Hosakote taluk".
const AREA_WORD = anyCase('(?:district|dist|taluka?|tehsil|tahsil|mandal|village|hometown|native place|native)');
const AREA_BEFORE_RE = new RegExp(String.raw`(?<=\b${AREA_WORD}\.?[ \t]*(?:[:\-][ \t]*|${anyCase('(?:is|of)')}[ \t]+)?)${PLACE_WORDS}`, 'gu');
const AREA_AFTER_RE = new RegExp(String.raw`${PLACE_WORDS}(?=[ \t]+(?:${anyCase('(?:district|taluka?|tehsil|tahsil|mandal)')}|[Dd]ist\.)(?![\p{L}]))`, 'gu');
// A name right after a hospital's: "Hospital 1 Tirunelveli", "Hospital 1, Hosur."
const AFTER_FACILITY_RE = new RegExp(String.raw`(?<=Hospital \d+,?[ \t]+)${PLACE_WORDS}(?=[ \t]*(?:$|[.,;)\n]|[ \t][a-z]|[-–]?[ \t]*\d{6}))`, 'gu');
// Hospitals known by their letters: "CMC Vellore", "AIIMS Delhi", "treated at NIMHANS". Not wards or tests.
const NOT_A_HOSPITAL = new Set(['ICU', 'CCU', 'ICCU', 'NICU', 'PICU', 'MICU', 'SICU', 'IMCU', 'HDU', 'OPD', 'IPD', 'ENT', 'OBG', 'OBGYN',
  'GYN', 'CTVS', 'CVTS', 'PMR', 'MRI', 'ECG', 'EKG', 'ECHO', 'USG', 'EEG', 'EMG', 'PET', 'TMT', 'ABG', 'CBC', 'LFT', 'KFT', 'RFT', 'TFT',
  'OPG', 'CPR', 'BP', 'ER', 'OT', 'ED', 'MD', 'MS', 'DM', 'MCH', 'DNB', 'MBBS', 'FRCS', 'MRCP', 'UK', 'US', 'USA', 'UAE']);
const ACRONYM_HOSPITAL_RES: RegExp[] = [
  /(?<![\p{L}\d])[A-Z]{2,6}(?=[ \t]+City \d+)/gu,
  new RegExp(String.raw`(?<=\b${anyCase('(?:treated|admitted|seen|tested|operated|referred|hospitali(?:s|z)ed|delivered|scanned|investigated)')}[ \t]+(?:at|in|to|from)[ \t]+)[A-Z]{3,8}(?![\p{L}\d])`, 'gu'),
];

// Anyone else named with a title: "Mr. Sharma", "Smt. Radha Krishnan". The title stays.
// In capitals MR and MS need the full stop: "MR" and "MS" alone are mitral regurgitation and stenosis.
const PERSON_TITLE = String.raw`(?:(?:Mr|Mrs|Ms|Mx|Miss|Smt|Shri|Sri|Shrimati|Kumari|Kum|Master|Baby|MRS|SMT|SHRI)\.?|(?:MR|MS)\.)`;
const NOT_A_NAME = String.raw`(?:Patient A|Caregiver A|Contact A|Family member|Hospital \d|City \d|Doctor \d|Person \d|The|A|An|And|Or|Of|Health|Check|Checkup|Package|Plan|Card|Food|Formula|Powder|Oil|Lotion|Cream|Soap|Shampoo|Wipes|Aspirin|Dose|Doses|Any|One|Lanka|Self|Same|Nil|None|Ambulance|Police|Relatives?|Family|Friends?|Neighbou?rs?|Staff|Husband|Wife|Son|Daughter|Male|Female|Unknown|NA|N\/A)(?![\p{L}])`;
const NAME_WORDS = String.raw`(?!${NOT_A_NAME})[A-Z][\p{L}'’-]+(?:[ \t]+(?!${NOT_A_NAME})[A-Z][\p{L}'’-]+){0,2}`;
const TITLED_PERSON_RE = new RegExp(String.raw`(?<![\p{L}])(${PERSON_TITLE}[ \t]+)(${NAME_WORDS})`, 'gu');
// A name in a field for one: "Witness: Sunita Reddy", "Attendant - Ravi", "Referred by Ravi Kumar".
// Not "Father: HTN" (family history) or "Drug name: Metformin": only fields that hold a person.
const PERSON_FIELD = anyCase('(?:witness|informant|attendant|guardian|nominee|next of kin|contact person|patient name|pt\\.? name)');
const PERSON_FIELD_RE = new RegExp(String.raw`((?:(?:\b${PERSON_FIELD}|(?<=^|[\n|;][ \t]*)${anyCase('name')})[ \t]*[:\-][ \t]*|\b${anyCase('(?:referred|accompanied|brought|escorted)')}[ \t]+${anyCase('by')}[ \t]+)(?:${PERSON_TITLE}[ \t]+)?)(${NAME_WORDS})`, 'gu');

// Before any rule runs, text is written the way the rules read it, so a number or a name cannot slip
// through in another form: characters that show nothing (zero-width spaces, word joiners, soft
// hyphens, direction marks) go, and so do the private-use characters used below to set text aside;
// joiners stay inside Indian scripts, where they shape letters. Other spaces become a space, other
// hyphens a hyphen, full-width letters and signs plain ones, and digits of other scripts
// (Devanagari, Tamil, Bengali, Arabic…) plain digits: "९८४००१२३४५" is a phone number too.
const INVISIBLE_RE = /[\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uE000-\uF8FF]|\u034F|\u17B4|\u17B5|\p{Variation_Selector}/gu;
const JOINER_RE = /(?<=[\p{Script=Latin}\p{N}@.+-])[\u200C\u200D]+|[\u200C\u200D]+(?=[\p{Script=Latin}\p{N}@.+-])/gu;
const SPACE_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const HYPHEN_RE = /[\u2010-\u2013\u2212\uFE63]/g;
const FULL_WIDTH_RE = /[\uFF01-\uFF5E]/g;
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0de6, 0x0e50, 0x0ed0, 0x0f20, 0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0xa8d0, 0xa900, 0xa9d0, 0xaa50, 0xabf0];
const hex = (n: number) => n.toString(16).padStart(4, '0');
const DIGIT_RE = new RegExp(`[${DIGIT_ZEROS.map((z) => `\\u${hex(z)}-\\u${hex(z + 9)}`).join('')}]`, 'gu');
export function readable(text: string): string {
  return text
    .replace(INVISIBLE_RE, '')
    .replace(JOINER_RE, '')
    .replace(SPACE_RE, ' ')
    .replace(HYPHEN_RE, '-')
    .replace(FULL_WIDTH_RE, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(DIGIT_RE, (c) => {
      const code = c.charCodeAt(0);
      return String(code - DIGIT_ZEROS.find((z) => code >= z && code <= z + 9)!);
    });
}

const PLACEHOLDER_RE = /\b(?:Patient A|Caregiver A|Contact A|Family member \d+|Hospital \d+|City \d+|Doctor \d+|Person \d+)\b/g;

/**
 * The question and records as they go to the model, and the function that puts names back.
 * The same name or place gets the same placeholder in the question and in every record.
 */
export function deidentify(question: string, records: readonly AskChunk[], who: AskIdentity, options: DeidentifyOptions = {}): Deidentified {
  const maskDoctors = options.maskDoctors ?? true;
  const back = new Map<string, string>(); // placeholder -> what it replaced
  const facilities = new Map<string, string>(); // lowercased place -> placeholder
  const cities = new Map<string, string>();
  const doctorNames = new Map<string, string>();
  const persons = new Map<string, string>();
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
  // Each other name once, and not again when it is the person's or the caregiver's (one caregiver
  // often looks after two parents).
  const others = (who.otherNames ?? []).map((n) => n.trim()).filter(Boolean)
    .filter((name, i, all) => all.findIndex((n) => n.toLowerCase() === name.toLowerCase()) === i && !people.some((p) => p.name.toLowerCase() === name.toLowerCase()));
  others.forEach((name, i) => people.push({ name, as: `Family member ${i + 1}` }));
  // The emergency contact's name, when it is not already one of the names above: the whole contact
  // is removed where it is written out, but the name alone ("Ravi called") is a name too.
  const contactPerson = contactName(who.emergencyContact);
  if (contactPerson && !people.some((p) => exact(contactPerson).test(p.name))) people.push({ name: contactPerson, as: CONTACT });
  for (const p of people) if (!back.has(p.as)) back.set(p.as, p.name);
  const knownPlaces = [...new Set((who.facilities ?? []).map((f) => f.trim()).filter((f) => f.length >= 3))].sort((a, b) => b.length - a.length);
  const doctors = [...new Set((who.prescribers ?? []).map((d) => d.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const contact = who.emergencyContact?.trim() ?? '';
  // The words of names the device knows: never taken for a place, even when one is ("Kalyani").
  const ownWords = new Set([...people.map((p) => p.name), ...doctors].flatMap((n) => nameParts(n)).map((w) => w.toLowerCase()));
  const personWords = new Set(people.flatMap((p) => nameParts(p.name)).map((w) => w.toLowerCase()));

  const clean = (input: string, max: number) => {
    // Doctors' names are set aside first, so a shared surname stays a doctor's name.
    const kept: string[] = [];
    // Set aside, as private-use characters, what later rules must not touch.
    const hold = (s: string) => `${String.fromCharCode(0xe100 + kept.push(s) - 1)}`;
    // Masked as doctors ("Doctor 1"), and put back the same way.
    const keep = (s: string) => {
      const as = maskDoctors ? note('doctor', s, placeholder(doctorNames, 'Doctor', s)) : s;
      return hold(as);
    };
    const place = (pool: Map<string, string>, prefix: string) => (m: string) => {
      const p = placeholder(pool, prefix, m);
      return note('place', p, p);
    };
    let t = readable(input);
    for (const d of doctors) t = t.replace(exact(d), keep);
    // A doctor's name is masked in part too ("Rao told me", "S. Rao"), as the doctor's
    // placeholder. Not a word of a name the device masks as a person, or a word.
    if (maskDoctors) {
      for (const d of doctors) {
        for (const part of nameParts(d).filter((w) => !WORDS.has(w.toLowerCase()) && !personWords.has(w.toLowerCase()))) {
          // With the title and initials before it: "Dr. Rao", "K. Rao".
          const withTitle = new RegExp(`(?:(?<![\\p{L}])(?:Dr\\.?\\s+)?(?:\\p{Lu}\\.\\s*){0,3})?${exact(part).source}`, CAPITAL_ONLY.has(part.toLowerCase()) ? 'gu' : 'giu');
          t = t.replace(withTitle, () => hold(note('doctor', d, placeholder(doctorNames, 'Doctor', d))));
        }
      }
    }
    // "Dr Lal PathLabs" is a lab, not a doctor.
    t = t.replace(DOCTOR_FACILITY_RE, (m) => hold(place(facilities, 'Hospital')(m)));
    t = t.replace(/\bDr\.?\s+[A-Z][\p{L}.]*(?:\s+[A-Z][\p{L}]*){0,2}/gu, keep);

    for (const re of PAN_RES) t = t.replace(re, removed('id'));
    t = t.replace(ABHA_ADDRESS_RE, removed('id'));
    // A label with a number of one or two digits ("test no 2") is not an identifier.
    const idWith = (digits: number) => (m: string) => ((m.match(/\d/g)?.length ?? 0) >= digits ? removed('id')(m) : m);
    t = t.replace(ID_RE, idWith(3));
    t = t.replace(ID_CHAIN_RE, idWith(4));
    // "Age/DOB: 71 Y / 12-Mar-1955": the age stays, the date goes.
    t = t.replace(BIRTH_RE, (m, label: string, between: string, age?: string) =>
      note('birth', m, age ? `${label}${between}${age}${REMOVED.birth}` : REMOVED.birth));
    if (contact.length >= 4) t = t.replace(exact(contact), removed('contact'));
    t = t.replace(EMAIL_RE, removed('email'));
    for (const re of GROUPED_ID_RES) t = t.replace(re, removed('id'));
    // A labelled number goes with its label ("Mob: …"); then a mobile in any grouping, before the
    // shapes that would take only part of it ("91 98450 12873").
    const [labelledPhone, ...otherPhones] = PHONE_RES;
    t = t.replace(labelledPhone, removed('phone'));
    t = t.replace(MOBILE_GROUPED_RE, (m) => (isMobile(m) ? removed('phone')(m) : m));
    for (const re of otherPhones) t = t.replace(re, removed('phone'));
    for (const re of LONG_ID_RES) t = t.replace(re, removed('id'));
    for (const re of CODE_RES) {
      t = t.replace(re, (m) => (LAB_WORDS.has(m.match(/^[A-Z]+/)![0]) || (m.match(/\d/g)?.length ?? 0) < 4 ? m : removed('id')(m)));
    }
    t = t.replace(RELATIVE_RE, removed('relative'));
    for (const re of ADDRESS_RES) t = t.replace(re, removed('address'));

    for (const f of knownPlaces) t = t.replace(exact(f), place(facilities, 'Hospital'));
    t = t.replace(FACILITY_RE, place(facilities, 'Hospital'));
    // Places by name. "Bombay blood group" and the like are set aside first, and a word of a name
    // the device knows ("Kalyani", "Krishna"), or one after a title ("Mr. Hassan"), is not a place.
    t = t.replace(PLACE_IDIOM_RE, hold);
    const town = place(cities, 'City');
    const notAPlace = (word: string, at: number, all: string) => ownWords.has(word.toLowerCase()) || TITLE_BEFORE.test(all.slice(0, at));
    t = t.replace(PLACE_ANY_RE, (m: string, name: string, post: string | undefined, at: number, all: string) => {
      if (notAPlace(name, at, all) || (post && name.length < 5)) return m;
      return post ? `${town(name)} ${post}` : town(name);
    });
    t = t.replace(PLACE_CAPITAL_RE, (m: string, _name: string, at: number, all: string) => (notAPlace(m, at, all) ? m : town(m)));
    t = t.replace(PLACE_TWO_WORD_RE, (m: string, at: number, all: string) =>
      (!isPlaceWord(m.split(/[ \t]/)[0]) || notAPlace(m.split(/[ \t]/)[0], at, all) ? m : town(m)));
    t = t.replace(PLACE_ENDING_RE, (m: string, at: number, all: string) =>
      (NOT_A_PLACE_ENDING.has(m.toLowerCase()) || notAPlace(m, at, all) ? m : town(m)));
    // "City 1 - 600028": the PIN code after a city.
    const pinAfterPlace = (m: string, place: string) => {
      note('address', m.slice(place.length), '');
      return place;
    };
    t = t.replace(PIN_AFTER_PLACE_RE, pinAfterPlace);
    t = t.replace(PLACE_PIN_RE, removed('address'));

    // Whole names first, then each part of them: "Ramesh", "IYER". Parts that are everyday words
    // ("Will") last, so the rest of the name is already a placeholder beside them.
    const person = (as: string) => () => note('name', as, as);
    for (const p of people) t = t.replace(exact(p.name), person(p.as));
    for (const p of people) {
      for (const part of nameParts(p.name)) {
        const word = part.toLowerCase();
        if (CAPITAL_ONLY.has(word)) t = t.replace(exact(part, 'gu'), person(p.as)).replace(exact(part.toUpperCase(), 'gu'), person(p.as));
        else if (!WORDS.has(word)) t = t.replace(exact(part), person(p.as));
      }
    }
    for (const p of people) {
      for (const part of nameParts(p.name).filter((x) => WORDS.has(x.toLowerCase()))) {
        const asName = (m: string, at: number, all: string) => {
          const before = all.slice(0, at);
          const after = all.slice(at + m.length);
          const beside = new RegExp(`${escape(p.as)},?\\s+$`).test(before) || new RegExp(`^,?\\s+${escape(p.as)}(?![\\p{L}])`, 'u').test(after);
          if (beside || TITLE_BEFORE.test(before) || NAME_FIELD_BEFORE.test(before) || INTRO_BEFORE.test(before) || INTRO_AFTER.test(after)
            || (SIGN_OFF_BEFORE.test(before) && /^\s*[.!]?\s*$/u.test(after))) return note('name', p.as, p.as);
          if (m === m.toUpperCase()) return m;
          return !SENTENCE_START.test(before) || NAME_VERB_AFTER.test(after) ? note('name', p.as, p.as) : m;
        };
        t = t.replace(exact(part, 'gu'), asName).replace(exact(part.toUpperCase(), 'gu'), asName);
      }
    }

    // Places not on the list, by where they stand.
    const city = place(cities, 'City');
    const asPlace = (words: string) => {
      const [first, second] = words.split(/[ \t]+/);
      if (!isPlaceWord(first)) return words;
      return second && !isPlaceWord(second) ? `${city(first)} ${second}` : city(words);
    };
    t = t.replace(PLACE_CONTEXT_RE, (_m, lead: string, first: string, more: string) =>
      `${lead}${asPlace(first)}${more.replace(new RegExp(PLACE_WORDS, 'gu'), asPlace)}`);
    t = t.replace(AFTER_FACILITY_RE, asPlace);
    t = t.replace(AREA_BEFORE_RE, asPlace).replace(AREA_AFTER_RE, asPlace);
    for (const re of ACRONYM_HOSPITAL_RES) t = t.replace(re, (m) => (NOT_A_HOSPITAL.has(m) ? m : place(facilities, 'Hospital')(m)));
    t = t.replace(PIN_AFTER_PLACE_RE, pinAfterPlace);
    t = t.replace(WORD_PIN_RE, (m: string, word: string, _between: string, pin: string, at: number, all: string) => {
      if (NOT_BEFORE_PIN.has(word.toLowerCase()) || !isPlaceWord(word) || notAPlace(word, at, all)) return m;
      note('address', pin, '');
      return town(word);
    });

    // Anyone else named with a title or in a field for a name: "Person 1".
    const other = (lead: string, name: string) => `${lead}${note('name', `person:${name}`, placeholder(persons, 'Person', name))}`;
    t = t.replace(TITLED_PERSON_RE, (_m, title: string, name: string) => other(title, name));
    // After "Referred by" a department or letters ("Cardiology", "OPD") is not a person.
    t = t.replace(PERSON_FIELD_RE, (m, lead: string, name: string) =>
      /(?:ology|iatry|iatrics|ics|ery)$/i.test(name.split(/[ \t]/)[0]) || /^[A-Z]{2,5}$/.test(name) ? m : other(lead, name));

    t = t.replace(/([-])/g, (_, c: string) => kept[c.charCodeAt(0) - 0xe100]);
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  };

  // Earlier turns first, in order, so a name keeps the placeholder it had when it was first written.
  const maskedHistory = (options.history ?? []).map((t) => ({ question: clean(t.question, MAX_QUESTION), answer: clean(t.answer, MAX_HISTORY_ANSWER_SENT) }));
  const maskedQuestion = clean(question, MAX_QUESTION);
  const maskedRecords = records.map((r) => ({ ...r, text: clean(r.text, MAX_RECORD_TEXT) }));
  return {
    question: maskedQuestion,
    records: maskedRecords,
    ...(maskedHistory.length > 0 ? { history: maskedHistory } : {}),
    restore: (text) => text.replace(PLACEHOLDER_RE, (p) => back.get(p) ?? p),
    masked: Object.fromEntries([...seen].map(([kind, set]) => [kind, set.size])) as MaskCounts,
  };
}

/**
 * A general health question as it goes to Gemini: masked like a record question, and never with a
 * record. The function puts names back into the answer on the device.
 */
export function maskGeneralQuestion(question: string, who: AskIdentity, history?: readonly SentTurn[]): Omit<Deidentified, 'records'> {
  const { records: _none, ...rest } = deidentify(question, [], who, { maskDoctors: true, history });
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
