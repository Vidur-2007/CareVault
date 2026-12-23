// Before Ask sends a question and records to the model (Qwen on Modal, or Gemini), the device takes
// out who the person is, in the style of InferenceGuard (github.com/GIND123/Inference-Guard): a
// layer between the app and the model that rewrites the request, and rewrites the answer back.
//
// - Names: the person's name becomes "Patient A", the caregiver's "Caregiver A", other people on
//   this device "Family member 1", 2… Doctors keep their names: "prescriptions from Dr. Rao" needs them.
//   Anyone else named with a title ("Mr. Sharma", "Smt. Radha") or in a name field ("Witness: …")
//   becomes "Person 1", 2…. A name the device does not know, written with no title or field, stays.
// - Removed for good: dates of birth, phone numbers, email addresses, street addresses (the rest of
//   the address line with them) and PIN codes, and patient or record numbers (UHID, MRN,
//   registration, Aadhaar, ABHA, PAN…), from the profile's own fields and by pattern in the records' text.
// - Places: hospitals, clinics and labs become "Hospital 1", 2…, and cities "City 1", 2…: the known
//   ones by name, others by where they stand ("lives in …", "moved from … to …", after a hospital).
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
const NAME_VERB_AFTER = /^(?:['’]s\b|\s+(?:is|was|has|had|does|did|takes|took|feels|felt|says|said|needs|needed|complains|complained|reports|reported|went|came|gets|got|seems|looks|lives|lived|uses|used|wants|wanted|isn['’]t|wasn['’]t|hasn['’]t|doesn['’]t|didn['’]t)\b)/u;

// Labelled numbers that point at a person: hospital, insurer and government identifiers. Any of them
// may end in "no", "number", "id" or "#": "mrn no 7788123", "UHID no. 4471".
const ID_LABEL = String.raw`(?:(?:patient\s*(?:id|no\.?|number)|pt\.?\s*id|uhid|mrn|m\.?\s?r\.?\s*(?:no\.?|number)|medical\s+record\s+(?:no\.?|number)|hospital\s*(?:id|no\.?|number)|reg(?:istration|n)?\.?\s*(?:id|no\.?|number)|i\.?p\.?d?\.?\s*no\.?|o\.?p\.?d?\.?\s*no\.?|lab\s*(?:id|no\.?)|sample\s*(?:id|no\.?)|accession\s*(?:id|no\.?|number)|bill\s*no\.?|visit\s*(?:id|no\.?)|c\.?r\.?\s*no\.?|aadhaa?r(?:\s*card)?|abha|health\s*id|insurance\s*(?:id|no\.?|number)|policy\s*(?:no\.?|number)|member\s*id|ssn|nhs\s*(?:no\.?|number))(?:\s*(?:no|num|number|id)\b\.?|\s*#)?)`;
// The number: 14 digits in ABHA's groups or 12 in Aadhaar's (whole, whatever the separator), or one
// run of letters, digits and /-.@ with a digit in it.
const ID_VALUE = String.raw`(?:\d{2}([\s-]?)\d{4}\1\d{4}\1\d{4}(?!\d)|\d{4}([\s-]?)\d{4}\2\d{4}(?!\d)|(?=[A-Z0-9/@.\-]*\d)[A-Z0-9@](?:[A-Z0-9/@.\-]*[A-Z0-9])?)`;
const ID_RE = new RegExp(String.raw`\b${ID_LABEL}\s*[:#.\-]?\s*${ID_VALUE}`, 'gi');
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
// Long runs of digits: Aadhaar, ABHA and others printed whole.
const LONG_ID_RES: RegExp[] = [/(?<!\w|\d\.)\d{11,16}(?!\w|\.\d)/g];

// What is left of an address line after the street or house number: up to five more parts, each a
// few capitalised words ("Mylapore", "Sector 21", "2nd Cross", "Hyderabad"), then a PIN code. It stops
// at the end of the line, at a full stop or lowercase word, and at a field label ("Phone:", "Dr").
const ADDRESS_STOP = String.raw`(?:Phone|Ph|Tel|Mobile|Mob|Cell|Email|E-mail|Doctor|Dr|Age|Sex|Gender|Date|DOB|Tests?|Medicines?|Place|Diagnosis|Aadhaar|Aadhar|UHID|MRN|PAN|ABHA|Patient|Caregiver|Family|Hospital|City|Person|Contact|Seen|Visit|Ref|Referred|Bill|Policy|Name|Mr|Mrs|Ms|Smt|Shri|Sri|Note|Rx|Tab|Tablet|Cap|Syrup|Inj|Report|Admitted|Discharged|Follow|Review|Next|Emergency|WhatsApp|Call|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?![\p{L}])`;
const ADDRESS_WORD = String.raw`(?!${ADDRESS_STOP})[A-Z][\p{L}'’-]*`;
const ADDRESS_PART = String.raw`(?:\d{1,4}(?:st|nd|rd|th)?[ \t]+)?${ADDRESS_WORD}(?:[ \t]+${ADDRESS_WORD}){0,3}(?:[ \t]+\d{1,4}[A-Z]?(?![\d\p{L}]))?(?![ \t]*:)`;
const ADDRESS_SEP = String.raw`(?:,[ \t]*|[ \t]+)`;
const PIN = String.raw`[1-9]\d{2}[ \t]?\d{3}(?![\d\p{L}])`;
const ADDRESS_REST = String.raw`(?:${ADDRESS_SEP}${ADDRESS_PART}){0,5}(?:(?:,[ \t]*|[ \t]*[-–]?[ \t]*)${PIN})?`;
const STREET = String.raw`(?:Street|St\.|Road|Rd\.|Avenue|Ave\.|Lane|Nagar|Colony|Layout|Main\s+Road|Salai|Marg|Cross|Circle|Chowk|Highway|Boulevard)`;
// House numbers as Indian addresses write them: "H.No 3-4-567", "Flat 3B", "Plot 56", "Door No 22/4", "#12".
const HOUSE_LABEL = String.raw`(?:${anyCase('h')}\.?\s?${anyCase('no')}|${anyCase('house no')}|${anyCase('door no')}|${anyCase('d')}\.\s?${anyCase('no')}|${anyCase('shop no')}|Flat(?:\s+[Nn]o)?|FLAT|Plot(?:\s+[Nn]o)?|PLOT|Apt)`;
const HOUSE_NUMBER = String.raw`\d{1,5}[A-Za-z]?(?:[-/](?:\d{1,5}[A-Za-z]?|[A-Za-z]))*`;
const ADDRESS_RES: RegExp[] = [
  /\b(?:address|addr\.?|residence|resides\s+at)\s*[:.-]?\s*[^\n;"]+?(?=$|\n|;|"|\.\s|\s(?:Doctor|Place|Tests|Medicines|Phone|Mobile|Age|Sex|Date)\b)/gi,
  new RegExp(String.raw`(?<![\p{L}])${HOUSE_LABEL}\.?\s*[:\-]?\s*#?${HOUSE_NUMBER}(?![\p{L}\d])${ADDRESS_REST}`, 'gu'),
  new RegExp(String.raw`\b(?:(?:No|Flat|Door|H\.?\s?No)\.?\s*)?\d{1,5}[A-Za-z]?(?:[/-]\d{1,4})?,?\s+(?:[A-Z][\p{L}']*\.?,?\s+){0,3}${STREET}(?![\p{L}])${ADDRESS_REST}`, 'gu'),
  // "#12, Gandhi Bazaar" and the Hyderabad style "3-4-567, Barkatpura" (never a date: three digits last).
  new RegExp(String.raw`(?:(?<![\w#])#\s?${HOUSE_NUMBER}|(?<![\w/-])\d{1,2}-\d{1,3}-(?:\d{3}|\d{1,3}(?:/[\dA-Za-z]+)+))(?![\w-])(?:${ADDRESS_SEP}${ADDRESS_PART}){1,5}(?:(?:,[ \t]*|[ \t]*[-–]?[ \t]*)${PIN})?`, 'gu'),
  /\b(?:pin(?:\s*code)?|pincode|postal\s+code|zip(?:\s*code)?)\s*[:.-]?\s*\d{5,6}(?:-\d{4})?\b/gi,
];
// A PIN code joined to a place after a comma, once known cities are placeholders: "…, Erode - 638001".
const PLACE_PIN_RE = new RegExp(String.raw`(?<=\p{L},[ \t]*[A-Z][a-z]+[ \t]*[-–][ \t]*)${PIN}(?![ \t]*(?:\/|[a-zµμ%]))`, 'gu');
// "S/o Ramesh", "W/o Mr. Kumar": a relative's name in an Indian record.
const RELATIVE_RE = /\b[SDWC]\/[Oo]\.?\s+(?:(?:Mr|Mrs|Shri|Sri|Smt)\.?\s+)?[A-Z][\p{L}]*(?:\s+[A-Z][\p{L}]*){0,2}/gu;

const FACILITY_WORD = String.raw`(?:Hospitals?|Clinics?|Polyclinic|Medical\s+Cent(?:re|er)|Medical\s+College|Health\s?[Cc]are|Nursing\s+Home|Diagnostics?(?:\s+Cent(?:re|er))?|Laborator(?:y|ies)|(?:[A-Z][a-z]+)?Labs|PathLab|Scans?\s+Cent(?:re|er)|Imaging\s+Cent(?:re|er)|Institute(?:\s+of(?:\s+[A-Z&][\p{L}&]*)+)?)`;
// One to five capitalised words before the word: "Sunrise Heart and Diabetes Clinic". Not "Hospital 1".
const FACILITY_RE = new RegExp(String.raw`(?<![\p{L}])(?:St\.\s+)?(?:[A-Z][\p{L}&'’-]*\s+(?:(?:and|&|of)\s+)?){1,5}${FACILITY_WORD}(?![\p{L}])(?!\s+\d)`, 'gu');
// A lab or clinic named after a doctor ("Dr Lal PathLabs", "Dr. Rao's Clinic") is a place, not a doctor.
const DOCTOR_FACILITY_RE = new RegExp(String.raw`(?<![\p{L}])Dr\.?\s+(?:[A-Z][\p{L}'’-]*\s+){0,3}(?:[A-Z][\p{L}]*)?(?:${FACILITY_WORD}|Lab)(?![\p{L}])(?!\s+\d)`, 'gu');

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

// Places not on the list, found by where they stand. Words that are never a place there are left alone.
const NOT_A_PLACE = new Set(['the', 'this', 'that', 'these', 'those', 'his', 'her', 'their', 'our', 'my', 'your', 'its', 'a', 'an',
  'patient', 'caregiver', 'family', 'hospital', 'city', 'doctor', 'person', 'home', 'work', 'office', 'school', 'ward', 'room', 'bed',
  'india', 'indian', 'usa', 'america', 'england', 'britain', 'canada', 'australia', 'europe', 'emergency', 'casualty', 'department',
  'dept', 'unit', 'branch', 'campus', 'medicine', 'surgery', 'report', 'reports', 'review', 'today', 'tomorrow', 'yesterday', 'next',
  'last', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'and', 'or', 'with', 'for', 'pharmacy', 'chemist',
  'clinic', 'lab', 'college', 'temple', 'church', 'mosque', 'market', 'gym', 'bathroom', 'toilet', 'sleep']);
// Departments read like places after a hospital's name: "Hospital 1, Cardiology".
const isPlaceWord = (w: string) => !NOT_A_PLACE.has(w.toLowerCase()) && !/(?:ology|iatry|iatrics|ics|ery|ine|ogy)$/i.test(w);
const PLACE_WORDS = String.raw`[A-Z][a-z]{2,}(?:[ \t]+[A-Z][a-z]{2,})?`;
// "lives in Tirunelveli", "moved from Nellore to Hosur", "is from Erode", "native of Guntur".
const PLACE_CONTEXT_RE = new RegExp(String.raw`(\b(?:${anyCase('(?:lives?|living|lived|resides?|residing|resided|stays?|staying|stayed|settled|based|moved|moving|relocated|relocating|travel(?:l?ing|l?ed|s)?|trip|flew|flying|went|going|came|coming|returned|returning|hails|hailing)')}[ \t]+(?:back[ \t]+)?(?:in|at|to|from|near|of)|${anyCase('(?:is|are|am|was|were|patient|family|originally|native)')}[ \t]+(?:from|of))[ \t]+)(${PLACE_WORDS})((?:[ \t]+(?:to|and|or|from)[ \t]+${PLACE_WORDS})*)`, 'gu');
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
const NOT_A_NAME = String.raw`(?:Patient A|Caregiver A|Family member|Hospital \d|City \d|Doctor \d|Person \d|The|A|An|And|Or|Of|Health|Check|Checkup|Package|Plan|Card|Food|Formula|Powder|Oil|Lotion|Cream|Soap|Shampoo|Wipes|Aspirin|Dose|Doses|Any|One|Lanka|Self|Same|Nil|None|Ambulance|Police|Relatives?|Family|Friends?|Neighbou?rs?|Staff|Husband|Wife|Son|Daughter|Male|Female|Unknown|NA|N\/A)(?![\p{L}])`;
const NAME_WORDS = String.raw`(?!${NOT_A_NAME})[A-Z][\p{L}'’-]+(?:[ \t]+(?!${NOT_A_NAME})[A-Z][\p{L}'’-]+){0,2}`;
const TITLED_PERSON_RE = new RegExp(String.raw`(?<![\p{L}])(${PERSON_TITLE}[ \t]+)(${NAME_WORDS})`, 'gu');
// A name in a field for one: "Witness: Sunita Reddy", "Attendant - Ravi", "Referred by Ravi Kumar".
// Not "Father: HTN" (family history) or "Drug name: Metformin": only fields that hold a person.
const PERSON_FIELD = anyCase('(?:witness|informant|attendant|guardian|nominee|next of kin|contact person|patient name|pt\\.? name)');
const PERSON_FIELD_RE = new RegExp(String.raw`((?:(?:\b${PERSON_FIELD}|(?<=^|[\n|;][ \t]*)${anyCase('name')})[ \t]*[:\-][ \t]*|\b${anyCase('(?:referred|accompanied|brought|escorted)')}[ \t]+${anyCase('by')}[ \t]+)(?:${PERSON_TITLE}[ \t]+)?)(${NAME_WORDS})`, 'gu');

const PLACEHOLDER_RE = /\b(?:Patient A|Caregiver A|Family member \d+|Hospital \d+|City \d+|Doctor \d+|Person \d+)\b/g;

/**
 * The question and records as they go to the model, and the function that puts names back.
 * The same name or place gets the same placeholder in the question and in every record.
 */
export function deidentify(question: string, records: readonly AskChunk[], who: AskIdentity, options: DeidentifyOptions = {}): Deidentified {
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
  (who.otherNames ?? []).map((n) => n.trim()).filter(Boolean).forEach((name, i) => people.push({ name, as: `Family member ${i + 1}` }));
  for (const p of people) if (!back.has(p.as)) back.set(p.as, p.name);
  const knownPlaces = [...new Set((who.facilities ?? []).map((f) => f.trim()).filter((f) => f.length >= 3))].sort((a, b) => b.length - a.length);
  const doctors = [...new Set((who.prescribers ?? []).map((d) => d.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const contact = who.emergencyContact?.trim() ?? '';

  const clean = (input: string, max: number) => {
    // Doctors' names are set aside first, so a shared surname stays a doctor's name.
    const kept: string[] = [];
    // Set aside, as private-use characters, what later rules must not touch.
    const hold = (s: string) => `${String.fromCharCode(0xe100 + kept.push(s) - 1)}`;
    // In a general question they are masked instead ("Doctor 1"), and put back the same way.
    const keep = (s: string) => {
      const as = options.maskDoctors ? note('doctor', s, placeholder(doctorNames, 'Doctor', s)) : s;
      return hold(as);
    };
    const place = (pool: Map<string, string>, prefix: string) => (m: string) => {
      const p = placeholder(pool, prefix, m);
      return note('place', p, p);
    };
    let t = input;
    for (const d of doctors) t = t.replace(exact(d), keep);
    // "Dr Lal PathLabs" is a lab, not a doctor.
    t = t.replace(DOCTOR_FACILITY_RE, (m) => hold(place(facilities, 'Hospital')(m)));
    t = t.replace(/\bDr\.?\s+[A-Z][\p{L}.]*(?:\s+[A-Z][\p{L}]*){0,2}/gu, keep);

    for (const re of PAN_RES) t = t.replace(re, removed('id'));
    t = t.replace(ABHA_ADDRESS_RE, removed('id'));
    t = t.replace(ID_RE, removed('id'));
    // "Age/DOB: 71 Y / 12-Mar-1955": the age stays, the date goes.
    t = t.replace(BIRTH_RE, (m, label: string, between: string, age?: string) =>
      note('birth', m, age ? `${label}${between}${age}${REMOVED.birth}` : REMOVED.birth));
    if (contact.length >= 4) t = t.replace(exact(contact), removed('contact'));
    t = t.replace(EMAIL_RE, removed('email'));
    for (const re of GROUPED_ID_RES) t = t.replace(re, removed('id'));
    for (const re of PHONE_RES) t = t.replace(re, removed('phone'));
    for (const re of LONG_ID_RES) t = t.replace(re, removed('id'));
    t = t.replace(RELATIVE_RE, removed('relative'));
    for (const re of ADDRESS_RES) t = t.replace(re, removed('address'));

    for (const f of knownPlaces) t = t.replace(exact(f), place(facilities, 'Hospital'));
    t = t.replace(FACILITY_RE, place(facilities, 'Hospital'));
    t = t.replace(CITY_RE, place(cities, 'City'));
    // "City 1 - 600028": the PIN code after a city.
    t = t.replace(/\b(City \d+)\s*[-–,]?\s*[1-9]\d{5}\b/g, '$1');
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
          if (beside || TITLE_BEFORE.test(before) || NAME_FIELD_BEFORE.test(before)) return note('name', p.as, p.as);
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
    for (const re of ACRONYM_HOSPITAL_RES) t = t.replace(re, (m) => (NOT_A_HOSPITAL.has(m) ? m : place(facilities, 'Hospital')(m)));

    // Anyone else named with a title or in a field for a name: "Person 1".
    const other = (lead: string, name: string) => `${lead}${note('name', `person:${name}`, placeholder(persons, 'Person', name))}`;
    t = t.replace(TITLED_PERSON_RE, (_m, title: string, name: string) => other(title, name));
    // After "Referred by" a department or letters ("Cardiology", "OPD") is not a person.
    t = t.replace(PERSON_FIELD_RE, (m, lead: string, name: string) =>
      /(?:ology|iatry|iatrics|ics|ery)$/i.test(name.split(/[ \t]/)[0]) || /^[A-Z]{2,5}$/.test(name) ? m : other(lead, name));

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
