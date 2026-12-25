// CareVault contract v2: shared types.
// FROZEN after Phase 0. Copied from docs/specs/00-overview.spec.md, section 8; change only
// through docs/contract-requests-<side>.md. The v1 contract is in ./legacy until the merge checkpoint.

import type { CheckSummary } from './answerCheck';
import type { AnsweredBy, MaskCounts, ModelTriage, ServerRoute } from './askCloud';

export type ID = string;            // crypto.randomUUID()
export type ISODate = string;       // 'YYYY-MM-DD'
export type ISODateTime = string;   // full ISO 8601

// ---------- people ----------

export interface Profile {
  id: ID;
  name: string;
  relation: string;                 // 'Father', or 'Myself'
  birthYear: number | null;
  caregiverName: string;            // '' when the patient manages their own records
  caregiverRelation: string;        // 'daughter', or ''
  emergencyContact: string | null;
  /** 'B+', as the user entered it; absent or null when not known. Shown on the emergency card. */
  bloodGroup?: string | null;
  createdAt: ISODateTime;
}

export interface Prescriber {
  id: ID;
  profileId: ID;
  name: string;                     // 'Dr. Kavita Rao'
  specialty: string;                // 'Cardiology', or ''
}

// ---------- medicines ----------

export type DoseUnit = 'mcg' | 'mg' | 'g' | 'ml' | 'IU';

export interface Ingredient {
  name: string;                     // normalized, lowercase: 'paracetamol'
  strength: number;                 // per dose unit
  unit: DoseUnit;
}

export type MedicineForm = 'tablet' | 'capsule' | 'syrup' | 'other';

/** What the patient reports, not what a prescription says. */
export type RoutineStatus =
  | 'taking'              // the user confirmed it is taken
  | 'not_started'         // prescribed, the user said it has not been started
  | 'uncertain'           // current use is not known: shown as unconfirmed, never as current
  | 'stopped';            // the user said it is no longer taken

/** When in the day a dose is taken, around meals. */
export type MealSlot =
  | 'before_breakfast' | 'after_breakfast' | 'before_lunch' | 'after_lunch'
  | 'before_dinner' | 'after_dinner' | 'bedtime';

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

/**
 * When a medicine is taken. Proposed from the instruction or the paper (`confirmed` false) until
 * the user says it is right; only a confirmed schedule is placed on the week grid.
 */
export interface MedicineSchedule {
  slots: MealSlot[];                // empty when not known, or for a medicine taken only as needed
  days: Weekday[];                  // all seven for every day; fewer for alternate-day or weekly medicines
  asNeeded: boolean;                // 'SOS', 'when required': not on a fixed time
  confirmed: boolean;
}

export type RoutineSource =
  | 'patient_reported' | 'caregiver_reported' | 'from_prescription' | 'from_pack' | 'legacy';

export interface RoutineMedicine {
  id: ID;
  profileId: ID;
  productName: string;
  ingredients: Ingredient[];
  form: MedicineForm;
  dosesPerDay: number | null;       // null = unknown
  instruction: string;              // '1 tablet, morning'
  status: RoutineStatus;
  source: RoutineSource;
  prescriberId: ID | null;          // the doctor whose prescription this entry last came from
  sourceDocumentId: ID | null;
  replacedByMedicineId: ID | null;  // set when a changed dose created a new entry
  lastConfirmedAt: ISODateTime | null;
  legacyStatus: string | null;      // v1 status, kept for audit after migration
  legacyReviewPending: boolean;     // true until the user includes or excludes it in the batch review
  /** When it is taken. Null or absent: not known yet (entries stored before schedules existed). */
  schedule?: MedicineSchedule | null;
  /** Why it was prescribed, as the family understands it: 'blood pressure'. Optional. */
  reason?: string | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** The fields a routine entry is built from. */
export type RoutineMedicineInput = Pick<RoutineMedicine,
  'productName' | 'ingredients' | 'form' | 'dosesPerDay' | 'instruction' | 'schedule' | 'reason'>;

export type RoutineEventType =
  | 'added' | 'confirmed' | 'changed' | 'not_started' | 'stopped' | 'restarted'
  | 'marked_uncertain' | 'replaced' | 'undone' | 'migrated';

export interface RoutineEvent {
  id: ID;
  profileId: ID;
  medicineId: ID;
  type: RoutineEventType;
  at: ISODateTime;
  documentId: ID | null;
  proposalId: ID | null;
  before: RoutineMedicine | null;   // the entry before this event; null when it was created
  after: RoutineMedicine | null;    // the entry after this event
  undoesEventId: ID | null;         // for 'undone'
  detail: string;                   // human-readable: '40 mg to 80 mg'
  seq?: number;                     // order of the event within its profile; absent on events stored before it existed
}

// ---------- allergies and history ----------

export type HealthEntryKind = 'allergy' | 'condition' | 'procedure' | 'note';

export interface HealthEntry {
  id: ID;
  profileId: ID;
  kind: HealthEntryKind;
  text: string;                     // 'Penicillin: rash'
  noneKnown: boolean;               // true only for the explicit "No known allergies" entry; text is then ''
  source: 'patient_reported' | 'caregiver_reported' | 'from_document';
  documentId: ID | null;
  recordedAt: ISODateTime;
}

// ---------- documents ----------

export type DocumentKind =
  | 'prescription' | 'lab_report' | 'imaging' | 'test' | 'discharge_summary'
  | 'consultation' | 'certificate' | 'medicine_pack' | 'other';  // medicine_pack: a photo of a strip, box or bottle

export type DateSource = 'document' | 'email_received' | 'user' | 'unknown';

/**
 * The name printed on a document against the profile's name.
 * 'uncertain': it could be this patient, but it is not enough to tell (a surname, an initial and a
 * surname, one word). Like 'mismatch', the user says whose record it is before it is used.
 */
export type PatientMatch = 'match' | 'uncertain' | 'mismatch' | 'not_found';

export interface DocumentRecord {
  id: ID;
  profileId: ID;
  kind: DocumentKind;
  title: string;                    // 'Lipid profile'
  clinicalDate: ISODate | null;     // the date on the document; null when not known
  dateSource: DateSource;
  addedAt: ISODateTime;             // when it entered CareVault
  receivedAt: ISODateTime | null;   // email receipt time, for email imports
  source: 'camera' | 'upload' | 'email';
  state: 'pending_review' | 'filed';
  starred: boolean;
  prescriberId: ID | null;
  facility: string | null;          // lab or hospital name, as printed
  tags: string[];                   // lowercase labels: ['cardiology', 'blood test']
  testNames: string[];              // ['Lipid profile', 'HbA1c']
  patientNameRead: string | null;   // the patient name found on the document, if any
  patientMatch: PatientMatch;
  mimeType: string;
  sha256: string;
  pageCount: number | null;
  pagesRead: number | null;         // pages actually processed; may be less than pageCount
  /** Computed, never stored: the user has not yet said whose record this is, so nothing uses it. */
  ownerPending?: boolean;
}

export interface DuplicateInfo {
  existingId: ID;
  existingTitle: string;
  existingAddedAt: ISODateTime;
  exact: true;                      // v2 detects exact (hash) duplicates only
}

// ---------- reading and verification ----------

export type CriticalField =
  | 'medicine_name' | 'ingredient' | 'strength' | 'unit' | 'frequency' | 'instruction'
  | 'document_date' | 'patient_name';

export type FieldStatus =
  | 'extracted'             // read automatically, looks consistent, not yet reviewed
  | 'needs_verification'    // read automatically and flagged: low confidence, malformed, reference mismatch
  | 'user_corrected'        // the user changed the value
  | 'user_confirmed'        // the user reviewed the value and kept it
  | 'unknown';              // the user chose to leave it unknown

export interface FieldEvidence {
  id: ID;
  profileId: ID;
  documentId: ID;
  field: CriticalField;
  lineIndex: number | null;         // which medicine line; null for document-level fields
  ingredientIndex: number | null;   // which ingredient within the line
  page: number | null;              // 1-based page the value was read from
  raw: string | null;               // the literal text read, e.g. '6?0 mg'
  value: string | null;             // the current value: proposed, corrected or confirmed. Formats:
                                    //   medicine_name, instruction, patient_name: text; ingredient: the normalized
                                    //   lowercase name; strength: a decimal number, no unit ('75', '0.5'); unit: a
                                    //   DoseUnit; frequency: doses per day as a number ('1'); document_date: YYYY-MM-DD
  status: FieldStatus;
  reasons: string[];                // why it needs verification: 'Unclear digit', 'Missing unit'
  source: 'pdf_text' | 'ocr' | 'cloud' | 'user';
  confidence: number | null;        // 0 to 1, from OCR, when available
  region: { x: number; y: number; width: number; height: number } | null; // page pixels, optional
  reviewedAt: ISODateTime | null;
  /**
   * medicine_name read from handwriting: close matches in this device's medicine list, best first.
   * Only offered: a suggestion becomes the value only when the person chooses it, and is then a
   * correction like any other. Absent on older evidence and on other fields.
   */
  suggestions?: string[];
}

export interface FieldDecision {
  evidenceId: ID;
  action: 'confirm' | 'correct' | 'leave_unknown';
  value?: string;                   // required for 'correct'
}

export interface ExtractedLine {
  lineIndex: number;
  productName: string;
  ingredients: Ingredient[];
  form: MedicineForm;
  dosesPerDay: number | null;
  instruction: string;
  /** When it is taken, as read or as set in Check the values. Absent: worked out from the instruction. */
  schedule?: MedicineSchedule | null;
  warnings: string[];
}

export interface ExtractionCandidate {
  documentId: ID;
  kind: DocumentKind;
  title: string;                    // a suggested title
  clinicalDate: ISODate | null;
  prescriberName: string | null;
  facility: string | null;
  patientNameRead: string | null;
  patientMatch: PatientMatch;
  tags: string[];
  testNames: string[];
  lines: ExtractedLine[];
  fields: FieldEvidence[];          // evidence for every critical field found
  engine: 'pdf_text' | 'on_device' | 'cloud';
  rawText: string;
  pageCount: number | null;
  pagesRead: number | null;
  needsCloud: boolean;
}

// ---------- prescriptions and contextual review ----------

export interface PrescriptionLine {
  id: ID;
  documentId: ID;
  lineIndex: number;
  productName: string;
  ingredients: Ingredient[];
  form: MedicineForm;
  dosesPerDay: number | null;
  instruction: string;
  schedule?: MedicineSchedule | null;
  verified: boolean;                // every critical field of the line is user_confirmed or user_corrected
}

export type ProposalRowKind = 'new' | 'changed' | 'same' | 'not_mentioned' | 'uncertain_match';

export type ProposalChoice =
  // changed
  | 'started_new' | 'kept_previous'
  // new
  | 'started' | 'not_started'
  // not_mentioned
  | 'still_taking'
  // uncertain_match
  | 'same_medicine' | 'different_medicine'
  // shared
  | 'not_taking' | 'ask_doctor' | 'skip';

export interface ProposalRow {
  id: ID;
  kind: ProposalRowKind;
  line: PrescriptionLine | null;    // null for not_mentioned
  medicine: RoutineMedicine | null; // null for new
  asked: boolean;                   // false for 'same' and for passive not_mentioned rows
  blockedByVerification: boolean;   // true while the line has unverified critical fields
  choices: ProposalChoice[];        // the choices allowed for this row (section 9.3)
  decision: ProposalChoice | null;
  decidedAt: ISODateTime | null;
  note: string;                     // '40 mg to 80 mg', 'Not on this prescription'
  overlap?: string[];               // active ingredients this line shares with another reported medicine
}

export interface RoutineProposal {
  id: ID;
  profileId: ID;
  documentId: ID;
  prescriberId: ID | null;
  createdAt: ISODateTime;
  routineRevision: number;          // the routine revision the rows were computed against
  rows: ProposalRow[];
  passiveNotMentionedCount: number; // routine entries not on this prescription and not asked about
  status: 'open' | 'reviewed' | 'dismissed';
}

export interface RowDecision {
  rowId: ID;
  choice: ProposalChoice;
  medicineId?: ID;                  // for 'same_medicine': the reported medicine the user says it is
}

// ---------- totals, attention ----------

export interface IngredientTotal {
  ingredient: string;
  unit: DoseUnit;
  perDay: number;                   // 0 when complete is false
  parts: { medicineId: ID; productName: string; perDay: number }[];
  complete: boolean;
  unchecked?: string[];             // medicines whose ingredients are not known, so the total may leave them out
}

export type AttentionKind =
  | 'unverified_fields'             // a document has fields needing verification
  | 'unassigned_import'             // a record whose patient name does not settle whose it is
  | 'possible_duplicate_ingredient'
  | 'allergy_match'                 // a medicine that may be taken falls under a recorded allergy
  | 'medicine_caution'              // same kind twice, a high-risk pair, older adults, kidney (contract/medicineSafety.ts)
  | 'legacy_routine_review';        // migrated medicines waiting for the batch review

export interface AttentionItem {
  id: ID;                           // stable for the same underlying condition
  kind: AttentionKind;
  title: string;
  body: string;
  documentId: ID | null;
  medicineIds: ID[];
  /** medicine_caution only: which check, and the published source it comes from. */
  caution?: 'same_class' | 'interaction' | 'older_adult' | 'kidney';
  source?: { name: string; url: string };
}

// ---------- doses and supply ----------

/** When a dose belongs: one of the schedule's times, or 'as_needed' for a medicine taken when needed. */
export type DoseSlot = MealSlot | 'as_needed';
export type DoseStatus = 'taken' | 'late' | 'skipped';

/** One dose, as the family recorded it. A slot dose is one per medicine, day and time. */
export interface DoseLog {
  id: ID;
  profileId: ID;
  medicineId: ID;
  day: ISODate;                     // the day the dose was for
  slot: DoseSlot;
  status: DoseStatus;
  recordedAt: ISODateTime;
}

/** What is left of one medicine at home, as counted by the family. id is the medicine's id. */
export interface MedicineSupply {
  id: ID;
  profileId: ID;
  medicineId: ID;
  unitsLeft: number | null;         // tablets, capsules or doses left when counted
  countedOn: ISODate | null;
  expiresOn: ISODate | null;        // the date printed on the pack
  updatedAt: ISODateTime;
}

// ---------- lab results ----------

/**
 * One measured value from a lab report, or typed in from a paper report that is not stored.
 * Values read automatically start as 'read' and are used in trends only once the user has
 * checked them ('checked') or corrected them ('corrected'). Nothing here is interpreted: the
 * reference range is kept as printed.
 */
export type LabResultStatus = 'read' | 'checked' | 'corrected';

/**
 * A limit printed before the value: '>8.00' means more than 8, '<0.01' less than 0.01. The true
 * value is not known, only which side of the limit it is on. null for an ordinary value.
 */
export type LabQualifier = '<' | '>' | '≤' | '≥';

export interface LabResult {
  id: ID;
  profileId: ID;
  documentId: ID | null;            // null when typed in from a report that is not stored
  analyte: string;                  // as shown: 'LDL cholesterol'
  analyteKey: string;               // normalized, groups the same test across reports: 'ldl_cholesterol'
  value: number;
  qualifier: LabQualifier | null;   // '>' for '>8.00': the value is a limit; null for most results
  unit: string;                     // as printed: 'mg/dL', '%', 'μIU/mL'
  referenceText: string | null;     // as printed: 'Below 100 mg/dL', '0.4 to 4.0 μIU/mL'
  referenceLow: number | null;      // parsed from referenceText when it is a plain number range
  referenceHigh: number | null;
  takenOn: ISODate | null;          // the report's clinical date; typed in for results without a report
  raw: string | null;               // the line as read, for 'read' results
  status: LabResultStatus;
  source: 'pdf_text' | 'user';
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** A result the user types in. */
export interface LabResultInput {
  analyte: string;
  value: number;
  qualifier?: LabQualifier | null;
  unit: string;
  referenceText?: string | null;
  /** Only for a result without a stored report; ignored when documentId is given. */
  takenOn?: ISODate | null;
}

export interface LabDecision {
  id: ID;
  action: 'confirm' | 'correct' | 'remove';
  value?: number;                   // required for 'correct'
  qualifier?: LabQualifier | null;  // for 'correct': the value as typed, '>8' gives '>'; none means an ordinary value
  unit?: string;                    // optional for 'correct'
}

// ---------- visits and questions ----------

export interface Question {
  id: ID;
  text: string;
  source: 'review' | 'manual';
  medicineId: ID | null;
  documentId: ID | null;
}

export interface Visit {
  id: ID;
  profileId: ID;
  prescriberId: ID;
  at: ISODateTime;
  questions: Question[];
  sharedDocumentIds: ID[];
}

// ---------- passport ----------

export interface Passport {
  profileId: ID;
  patientName: string;
  patientAge: number | null;
  emergencyContact: string | null;
  preparedBy: string;               // 'Anjali Iyer, daughter', or the patient's own name
  preparedOn: ISODate;
  visit: { at: ISODateTime; prescriberName: string; specialty: string } | null;
  currentMedicines: {
    productName: string; ingredientsText: string; instruction: string;
    prescriberName: string | null; source: RoutineSource; lastConfirmedOn: ISODate | null;
    // Absent on passports frozen before these were recorded.
    sourceDocument?: { title: string; clinicalDate: ISODate | null } | null;
    paperCheck?: 'checked' | 'not_checked' | null; // against the prescription it came from; null: no paper to check
    medicineId?: ID;                // the routine entry, so the live passport can link to it
    schedule?: MedicineSchedule | null;
    reason?: string | null;
  }[];                              // status 'taking' only
  // Lines of a prescription whose use is not settled: never counted as taken, never left out in silence.
  unresolved?: UnresolvedLine[];
  unconfirmed: { productName: string; reason: string }[]; // 'uncertain' and legacy-pending entries
  allergies: { state: 'listed' | 'none_known' | 'not_recorded'; items: string[] };
  conditions: string[];
  procedures: string[];
  recentChanges: { kind: 'started' | 'changed' | 'stopped' | 'not_started'; text: string; on: ISODate; prescribedOn?: ISODate | null }[];
  flags: string[];                  // possible duplicate ingredients, worded as in section 9.5
  /**
   * Every safety finding (contract/safetyFindings.ts), allergy conflicts first. Absent on passports
   * frozen before it was recorded: those show their flags (passportFindings).
   */
  findings?: PassportFinding[];
  documents: SnapshotDocument[];
  questions: string[];
}

/** One safety finding, as frozen into a passport. */
export interface PassportFinding {
  /** allergy, duplicate, caution: a fixed rule found it. not_checked: a medicine whose ingredients are not known. flag: an old passport's line. */
  kind: 'allergy' | 'duplicate' | 'caution' | 'not_checked' | 'flag';
  title: string;
  body: string;
  /** The published source of a caution. */
  source?: { name: string; url: string };
}

export interface UnresolvedLine {
  label: string;                    // 'Aspirin', or 'One medicine name is unreadable'
  reason: string;                   // 'strength unclear', 'not checked against the paper'
  documentId: ID;
  documentTitle: string;
  documentDate: ISODate | null;
}

export interface SnapshotDocument {
  documentId: ID;
  title: string;
  kind: DocumentKind;
  clinicalDate: ISODate | null;
  sha256: string;
  removedAt: ISODateTime | null;    // set when the original was deleted after the snapshot
}

export interface PassportSnapshot {
  id: ID;
  profileId: ID;
  createdAt: ISODateTime;
  reason: 'manual' | 'print' | 'share';
  passport: Passport;               // frozen; never regenerated
  revision: number;                 // 1, 2, 3 … per profile
}

// ---------- sharing ----------

export interface ShareLink {
  id: ID;
  profileId: ID | null;             // null only for v1 links whose owner cannot be proven
  snapshotId: ID | null;            // null only for v1 links
  url: string;                      // https://<host>/share/<id>#<key>
  createdAt: ISODateTime | null;
  expiresAt: ISODateTime;
  revoked: boolean;
  /** Opens for the first person only. Absent on links made before this existed. */
  once?: boolean;
  /** When it was first opened, as the server last said; null or absent when not (yet) known. */
  openedAt?: ISODateTime | null;
}

/**
 * A report in a visit share, frozen when the link is made. Only what was read from it and
 * checked: lab values the user checked or corrected, and the medicine lines of a prescription.
 * The original photo or PDF is never in the link; it stays on the patient's phone.
 */
export interface SharedReport {
  documentId: ID;
  title: string;
  kind: DocumentKind;
  clinicalDate: ISODate | null;
  /** 'Dr. Kavita Rao, Cardiology', or the lab or hospital as printed; null when not known. */
  by: string | null;
  results: SharedResult[];
  /** Values read automatically and not checked yet: counted, never sent. */
  uncheckedResults: number;
  medicines: { productName: string; instruction: string; checked: boolean }[];
}

export interface SharedResult {
  analyte: string;
  analyteKey: string;
  value: number;
  /** Missing in shares made before qualifiers were recorded: read as null. */
  qualifier?: LabQualifier | null;
  unit: string;
  referenceText: string | null;
  referenceLow: number | null;
  referenceHigh: number | null;
  takenOn: ISODate | null;
  corrected: boolean;
}

/**
 * What a share link opens: the frozen passport and, for links made with reports, those reports
 * (frozen at the same moment). reports is null for links made before reports could be shared.
 */
export interface SharedPassport extends PassportSnapshot {
  reports: SharedReport[] | null;
}

/**
 * What the /share/:id page finds before anything is opened: an ordinary link's passport at once,
 * or, for a link that opens only once, just that, until the person presses View passport.
 */
export type SharePreview =
  | { kind: 'passport'; shared: SharedPassport }
  | { kind: 'open_once'; expiresAt: ISODateTime | null };

/** The encrypted size of a share before it is made, against the server's limit. */
export interface ShareSize {
  chars: number;
  limit: number;
  reports: number;
}

// ---------- search and ask ----------

export interface RecordQuery {
  text?: string;                    // matched against title, tags, test names, facility, doctor
  kinds?: DocumentKind[];
  tags?: string[];
  testName?: string;
  prescriberId?: ID;
  facility?: string;
  from?: ISODate;                   // on clinicalDate
  to?: ISODate;
  starredOnly?: boolean;
  sort?: 'newest' | 'oldest';       // default newest; undated records come after dated ones
  limit?: number;
}

export interface RecordHit {
  document: DocumentRecord;
  matchedOn: string[];              // from: 'title' | 'tag' | 'test name' | 'facility' | 'doctor' | 'specialty'
                                    //   | 'kind' | 'date' | 'starred' | 'medicine' (Ask only)
}

export interface AskAnswer {
  understood: boolean;
  /** 'clarify': the question is asked back with choices (contract/askClarify.ts), nothing is searched. */
  /** 'library': a general question answered from the bundled library (contract/askLibrary.ts); no record is read. */
  /** 'facts': allergies, blood group, the next visit or the stopped medicines (contract/askFacts.ts). */
  kind: 'documents' | 'questions' | 'routine' | 'not_understood' | 'clarify' | 'library' | 'facts';
  interpretedAs: string;            // 'Latest lab report with test "Lipid profile"'
  query: RecordQuery | null;
  documents: RecordHit[];
  questions: Question[];
  medicines: RoutineMedicine[];
  text: string;                     // a short, factual sentence; never advice
  /** For 'clarify': each choice is the whole question again with one part changed. */
  choices?: { label: string; question: string }[];
  /** For 'clarify': the question is about another profile on this device. */
  otherProfile?: { id: ID; name: string };
  /** The values of a test the question names (contract/askLabs.ts). */
  labs?: AskLabValues;
  /**
   * General information about the tests the question names, from the bundled library. Every card
   * has passed the answer check (contract/answerCheck.ts); held: how many did not, and are not shown.
   */
  library?: { cards: LibraryCard[]; held?: number };
  /**
   * Names on this person's records the question uses: a medicine on the list (taken, stopped or
   * not confirmed), a saved doctor, a place on a record. Such a question is about the records,
   * however it is worded (contract/askRouter.ts: classifyQuestion).
   */
  onRecords?: string[];
}

/** What a test is, in plain words, from a named public source. Never about a person's own result. */
export interface LibraryCard {
  id: string;
  title: string;
  summary: string[];
  sources: { name: string; url: string }[];
  writtenOn: ISODate;
  /** False until a clinician has checked the card; the screen says so. */
  reviewed: boolean;
}

/** Checked results of one test, each with its date and report; results not checked are only counted. */
export interface AskLabValues {
  analyte: string;                  // 'HbA1c'
  sort: 'newest' | 'oldest';
  limit: number | null;             // 1 for 'latest', 3 for 'last three', null for all
  results: {
    id: ID;
    value: number;
    qualifier: LabQualifier | null;
    unit: string;
    takenOn: ISODate | null;
    documentId: ID | null;          // null: typed in, no report stored
    documentTitle: string | null;
  }[];
  unchecked: number;                // read from a report and not checked: never shown with a value
}

/**
 * The assistant's answer: the model's words, checked, and around them what the records themselves
 * say. Quotes, links, duplicates and the closing line are built on the device, never by the model.
 */
export interface AssistantAnswer {
  question: string;
  text: string;                     // the model's short answer; '' when withheld
  withheld: boolean;                // the model's words read as advice, a dose or a judgement, so they are not shown
  /** The answer check (contract/answerCheck.ts): passed, or why the words are not shown. Never the words. */
  checked?: CheckSummary;
  quotes: {
    medicineId: ID | null;
    productName: string;
    instruction: string;            // as on the prescription or as reported
    documentId: ID | null;
    documentTitle: string | null;
    documentDate: ISODate | null;
    prescriberName: string | null;
  }[];
  documents: { documentId: ID; title: string; clinicalDate: ISODate | null }[];
  duplicates: { ingredient: string; products: string[] }[];
  closing: string;                  // always: ask the prescriber or a pharmacist
  /** How many records the device sent with the question (contract/assistant.ts pickChunks). */
  recordsSent?: number;
  /** Who answered: the model on this device, or the server's (contract/askCloud.ts). */
  answeredBy?: AnsweredBy;
  /** How the server answered, when it said (which model, each try and its time). */
  route?: ServerRoute;
  /** What was masked before sending, counted by kind. Absent when nothing was sent. */
  masked?: MaskCounts;
  /**
   * The model's own safety check, when it sent one (contract/askCloud.ts). A raised flag stops the
   * answer: `text` is '', and Ask shows the emergency help or the question for the doctor instead.
   */
  triage?: ModelTriage;
}

// ---------- Gmail ----------

export interface GmailCandidate {
  messageId: string;
  attachmentId: string;
  subject: string;
  from: string;
  receivedAt: ISODateTime;
  attachmentName: string;
  alreadyImported: boolean;         // for this profile
}

// ---------- errors ----------

/** Why the cloud reader could not read a page: asleep (still waking up), over its budget, offline, set up wrongly, or its answer did not match. */
export type ReaderProblem = 'asleep' | 'budget' | 'offline' | 'refused' | 'malformed';
export const READER_PROBLEMS: readonly ReaderProblem[] = ['asleep', 'budget', 'offline', 'refused', 'malformed'];

/** Whether the records on this device are encrypted (services.vault). */
export interface VaultStatus {
  /** 'encrypting' or 'decrypting': a conversion was started and has not finished. */
  state: 'off' | 'encrypting' | 'on' | 'decrypting';
  /** This tab has the records key in memory. Always true when off. */
  unlocked: boolean;
  /** Rows still to convert, during a conversion. */
  left: number;
}

export class ServiceError extends Error {
  constructor(
    public code:
      | 'not_found' | 'cloud_consent_required' | 'network' | 'expired' | 'revoked'
      | 'bad_passphrase' | 'unsupported_file' | 'locked_pdf' | 'not_configured'
      | 'verification_required' | 'stale' | 'records_locked' | 'unknown',
    message: string,
    /** For an Ask call the server could not answer: each try it made, when it says. */
    public route?: ServerRoute,
    /** For a cloud read the reader could not do: why, so the screen can offer what comes next. */
    public readerProblem?: ReaderProblem,
  ) { super(message); }

  /** An AI call the server refused because a limit was reached: which one. */
  aiLimit?: AiLimitReason;
}

/**
 * The server's AI limits (server/usage.ts): this connection's, this browser's, or the whole
 * server's for the day. When one is reached, Ask answers with the search on this device.
 */
export type AiLimitReason = 'ai_caller' | 'ai_session' | 'ai_day';
export const AI_LIMIT_REASONS: readonly AiLimitReason[] = ['ai_caller', 'ai_session', 'ai_day'];

/** What Ask says when a limit was reached, in fixed words: the server's own text is never shown. */
export const AI_LIMIT_TEXT: Record<AiLimitReason, string> = {
  ai_caller: 'AI has been used a lot from this connection, so this answer is from the search on this device. Try AI again later.',
  ai_session: 'AI has been used a lot in this browser, so this answer is from the search on this device. Try AI again later.',
  ai_day: 'AI has been used as much as this server allows today, so this answer is from the search on this device. AI starts again at midnight UTC (5:30 in the morning in India).',
};

// ---------- backups ----------

/** The shortest passphrase a new backup may have. A backup made with a shorter one still opens. */
export const BACKUP_PASSPHRASE_MIN = 12;
export const BACKUP_PASSPHRASE_TOO_SHORT = `Use a passphrase of at least ${BACKUP_PASSPHRASE_MIN} characters. A short sentence is easy to remember.`;

/**
 * What the app's optional features keep in this browser outside the records (home readings,
 * handover notes): by feature id, then by storage key, the text kept. Saved in the backup with
 * the records, encrypted the same way.
 */
export type DeviceExtras = Record<string, Record<string, string>>;

export interface BackupRestored {
  /** The features' data saved in the backup; null in a backup made before it held any. */
  extras: DeviceExtras | null;
}
