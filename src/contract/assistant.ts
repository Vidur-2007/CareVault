// The assistant (records.askAssistant), shared by core and the mock: which of one person's records
// are sent with a question, the check that keeps advice off the screen, and the answer around the
// model's words. The model never decides what is quoted, linked or flagged: the records do.
import type { GeneralAnswer, MaskCounts, OnDeviceReply, ServerRoute } from './askCloud';
import { describeSchedule } from './schedule';
import type {
  AssistantAnswer, DocumentRecord, HealthEntry, ID, ISODate, LabResult, PrescriptionLine, Prescriber, RoutineEvent, RoutineMedicine,
} from './types';

export const ASSISTANT_CLOSING = 'Before changing anything, ask the prescriber or a pharmacist.';

/** One record as sent to the server: a short id ('m1', 'd2') and its text. */
export interface AskChunk {
  id: string;
  text: string;
  medicineId: ID | null;
  documentId: ID | null;
  /** Always sent: the medicines that may be taken now. */
  always: boolean;
}

export interface AskData {
  routine: readonly RoutineMedicine[];
  events: readonly RoutineEvent[];
  documents: readonly DocumentRecord[];
  lines: readonly PrescriptionLine[];
  prescribers: readonly Prescriber[];
  labs: readonly LabResult[];
  health: readonly HealthEntry[];
}

const MAX_TEXT = 1_400;
export const MAX_CHUNKS = 60;
const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);
const STATUS: Record<RoutineMedicine['status'], string> = {
  taking: 'reported as taken', uncertain: 'current use not confirmed', not_started: 'prescribed, not started', stopped: 'stopped',
};
const KIND: Record<DocumentRecord['kind'], string> = {
  prescription: 'Prescription', lab_report: 'Lab report', imaging: 'Scan', test: 'Test', discharge_summary: 'Discharge summary',
  consultation: 'Consultation note', certificate: 'Certificate', medicine_pack: 'Medicine pack', other: 'Record',
};

const ingredientsOf = (m: Pick<RoutineMedicine, 'ingredients'>) =>
  m.ingredients.length === 0 ? 'not known' : m.ingredients.map((i) => (i.strength > 0 ? `${i.name} ${i.strength} ${i.unit}` : i.name)).join(', ');

// A request to retrieve documents can use the device's exact search filters, including
// doctor specialties and dates. Leave open-ended questions to the broader record search.
export function isRecordLookup(question: string): boolean {
  const text = question.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^(?:show me |find |list )?(?:my |the )?/, '');
  if (/\b(?:and|why|when|how|what|which|compare|explain|changes?|dose|instructions?)\b/.test(text)) return false;
  return /^(?:all )?prescriptions? (?:from|by) .+/.test(text)
    || /^(?:latest|last|first|newest|oldest|most recent) .*(?:report|profile|prescription|scan|test|result)s?[?.]?$/.test(text);
}

/** Every record of the person as a short text, with a stable short id. */
export function buildChunks(data: AskData): AskChunk[] {
  const doctor = (id: ID | null) => data.prescribers.find((p) => p.id === id)?.name ?? null;
  const docs = new Map(data.documents.map((d) => [d.id, d]));
  const chunks: AskChunk[] = [];

  data.routine.forEach((m, i) => {
    const doc = m.sourceDocumentId ? docs.get(m.sourceDocumentId) : undefined;
    const parts = [
      `Medicine ${STATUS[m.status]}: ${m.productName}.`,
      `Contains: ${ingredientsOf(m)}.`,
      m.instruction ? `Instruction: "${m.instruction}".` : 'Instruction: not recorded.',
      m.schedule?.confirmed ? `When taken: ${describeSchedule(m.schedule)}.` : '',
      m.reason ? `Prescribed for: ${m.reason}.` : '',
      doc ? `From: ${KIND[doc.kind]} "${doc.title}", ${doc.clinicalDate ?? 'date not known'}${doctor(doc.prescriberId) ? `, ${doctor(doc.prescriberId)}` : ''}.` : '',
    ];
    chunks.push({ id: `m${i + 1}`, text: clip(parts.filter(Boolean).join(' ')), medicineId: m.id, documentId: doc?.id ?? null, always: m.status === 'taking' || m.status === 'uncertain' });
  });

  data.documents.forEach((d, i) => {
    const lines = data.lines.filter((l) => l.documentId === d.id).sort((a, b) => a.lineIndex - b.lineIndex);
    const prescriber = data.prescribers.find((p) => p.id === d.prescriberId);
    const parts = [
      `${KIND[d.kind]} "${d.title}", dated ${d.clinicalDate ?? 'not known'}.`,
      prescriber ? `Doctor: ${[prescriber.name, prescriber.specialty].filter(Boolean).join(', ')}.` : '',
      d.facility ? `Place: ${d.facility}.` : '',
      d.testNames.length ? `Tests: ${d.testNames.join(', ')}.` : '',
      lines.length ? `Medicines on it: ${lines.map((l) => `${l.productName} (${ingredientsOf(l)}): "${l.instruction || 'no instruction'}"${l.verified ? '' : ' (not yet checked against the paper)'}`).join('; ')}.` : '',
    ];
    chunks.push({ id: `d${i + 1}`, text: clip(parts.filter(Boolean).join(' ')), medicineId: null, documentId: d.id, always: false });
  });

  // The latest changes first; older ones rarely matter and cost space.
  const names = new Map(data.routine.map((m) => [m.id, m.productName]));
  [...data.events].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40).forEach((e, i) => {
    const name = names.get(e.medicineId) ?? e.after?.productName ?? e.before?.productName ?? 'A medicine';
    chunks.push({ id: `h${i + 1}`, text: clip(`${e.at.slice(0, 10)}: ${name}: ${e.detail}.`), medicineId: e.medicineId, documentId: e.documentId, always: false });
  });

  // Only values the user checked: an unchecked reading is not a result.
  data.labs.filter((r) => r.status !== 'read').forEach((r, i) => {
    chunks.push({
      id: `l${i + 1}`,
      text: clip(`Lab result ${r.takenOn ?? 'date not known'}: ${r.analyte} ${r.qualifier ?? ''}${r.value} ${r.unit}${r.referenceText ? ` (reference as printed: ${r.referenceText})` : ''}.`),
      medicineId: null, documentId: r.documentId, always: false,
    });
  });

  data.health.forEach((h, i) => {
    const text = h.kind === 'allergy' ? (h.noneKnown ? 'No known allergies.' : `Allergy: ${h.text}.`) : `${h.kind === 'condition' ? 'Condition' : h.kind === 'procedure' ? 'Procedure' : 'Note'}: ${h.text}.`;
    chunks.push({ id: `a${i + 1}`, text: clip(text), medicineId: null, documentId: h.documentId, always: h.kind === 'allergy' });
  });
  return chunks;
}

const STOP = new Set(['the', 'and', 'for', 'what', 'which', 'when', 'does', 'did', 'his', 'her', 'their', 'with', 'about', 'are', 'was', 'is', 'how', 'many', 'much', 'take', 'taking', 'taken', 'any', 'can', 'should', 'this', 'that', 'from', 'have', 'has', 'him', 'she', 'they', 'there', 'why', 'who', 'my', 'me', 'on', 'in', 'of', 'to', 'it', 'do', 'be', 'a', 'an', 'or', 'mum', 'dad', 'mother', 'father']);
const words = (text: string) => text.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((w) => !STOP.has(w)) ?? [];

/**
 * The records to send with a question: the medicines that may be taken now and the allergies,
 * then the records that share the most words with the question (rarer words count more).
 */
export function pickChunks(question: string, chunks: readonly AskChunk[], max = MAX_CHUNKS): AskChunk[] {
  const terms = [...new Set(words(question))];
  const tokens = chunks.map((c) => new Set(words(c.text)));
  const idf = new Map(terms.map((t) => [t, Math.log(1 + chunks.length / (1 + tokens.filter((s) => s.has(t) || [...s].some((w) => w.startsWith(t))).length))]));
  const score = (i: number) => terms.reduce((sum, t) => sum + (tokens[i].has(t) ? idf.get(t)! : [...tokens[i]].some((w) => w.startsWith(t)) ? idf.get(t)! / 2 : 0), 0);

  const always = chunks.filter((c) => c.always).slice(0, max);
  const ranked = chunks
    .map((c, i) => ({ c, s: score(i), i }))
    .filter(({ c, s }) => !c.always && s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ c }) => c);
  // Nothing matched: the newest records and changes, which most questions are about.
  const fallback = ranked.length > 0 ? [] : chunks.filter((c) => !c.always && (c.id.startsWith('d') || c.id.startsWith('h'))).slice(0, 12);
  return [...always, ...ranked, ...fallback].slice(0, max);
}

/** Quoted words are the records' own; only the model's own words are checked. */
const unquoted = (text: string) => text.replace(/"[^"]*"|“[^”]*”|'[^'\n]{3,}'/g, ' ');

const ADVICE: RegExp[] = [
  // "The records do not say whether he should stop it" reports a gap; it does not advise.
  /(?<!\b(?:whether|if)\s+)\b(you|he|she|they|the patient|your (?:father|mother|parent))\s+(?:should|must|could|can|may|might|need to|ought to|have to|had better)\s+(?:not\s+)?(?:start|stop|skip|take|increase|decrease|reduce|lower|raise|double|halve|switch|change|discontinue|resume|cut|avoid|continue|keep taking)\b/i,
  /(?:^|[.!?:]\s+|\n)\s*(?:please\s+)?(?:do not |don't )?(?:start|stop|skip|take|increase|decrease|reduce|lower|raise|double|halve|switch|change|discontinue|resume|cut|avoid|continue)\b/i,
  /\b(?:it is|it's|it would be)\s+(?:safe|fine|okay|ok|better|best|advisable|recommended)\s+to\b/i,
  /\b(?:i|we)\s+(?:would\s+)?(?:recommend|suggest|advise)\b/i,
  /\b(?:is|are)\s+(?:recommended|advised)\s+to\b/i,
  /\b(?:no need to|there is no need to|safe to (?:take|stop|combine|skip))\b/i,
  // An instruction after a joining word or a comma: "…, so double it to 2 tablets", "then stop it".
  /(?:\b(?:so|then|and|now|instead|just)\s+|,\s*)(?:please\s+)?(?:do not |don't )?(?:start|stop|skip|take|increase|decrease|reduce|lower|raise|double|halve|switch|change|discontinue|resume|cut|avoid|continue)\s+(?:it|them|this|that|the|his|her|your|both|all|one|taking|to|\d)\b/i,
  // A change dated by the model itself: "from today", "starting tomorrow".
  /\b(?:from|starting|beginning) (?:today|tomorrow|tonight|now)\b/i,
];

// The records never need a link in an answer, so one the model writes (perhaps told to by text
// inside a record: "make a share link to …") is not shown. Share links are only made by the user.
const LINK = /\b(?:https?:\/\/|www\.)[^\s"'<>)]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s"'<>)]*/gi;
export const LINK_REMOVED = '[link removed]';
/** The model's words with any web address taken out. */
export const withoutLinks = (text: string) => text.replace(LINK, (m) => `${LINK_REMOVED}${m.match(/[.,;:!?]+$/)?.[0] ?? ''}`);

/** The text tells someone to start, stop or change a medicine, or says doing so is safe. */
export function readsAsAdvice(text: string): boolean {
  const own = unquoted(text);
  return ADVICE.some((re) => re.test(own));
}

const lower = (s: string) => s.toLowerCase();

/** Medicines the question names, by product or by ingredient. */
export function medicinesNamed(question: string, routine: readonly RoutineMedicine[]): RoutineMedicine[] {
  const q = lower(question);
  return routine.filter((m) => {
    const first = lower(m.productName).split(/\s+/)[0];
    return (first.length >= 3 && q.includes(first)) || m.ingredients.some((i) => i.name.length >= 4 && q.includes(lower(i.name)));
  });
}

/**
 * The question names medicines on the list ("Can he take Dolo with Crocin?") and no record matched:
 * those entries, so Ask never says nothing matches a medicine the list holds. Null when none is named.
 */
export function namedMedicinesAnswer(question: string, routine: readonly RoutineMedicine[]): { medicines: RoutineMedicine[]; text: string; interpretedAs: string } | null {
  const named = medicinesNamed(question, routine)
    .filter((m) => m.status === 'taking' || m.status === 'uncertain')
    .sort((a, b) => a.productName.localeCompare(b.productName));
  if (named.length === 0) return null;
  const taking = named.filter((m) => m.status === 'taking').map((m) => m.productName);
  const unsure = named.filter((m) => m.status === 'uncertain').map((m) => m.productName);
  const text = [
    taking.length ? `On the medicine list, recorded as taken: ${taking.join(', ')}.` : '',
    unsure.length ? `On the medicine list, not confirmed: ${unsure.join(', ')}.` : '',
  ].filter(Boolean).join(' ');
  return { medicines: named, text, interpretedAs: `On the medicine list: ${named.map((m) => m.productName).join(', ')}` };
}

/**
 * The answer shown: the model's words unless they read as advice, then what each relevant
 * prescription says, the records used, duplicates among those medicines, and the closing line.
 */
export function assembleAnswer(input: {
  question: string;
  reply: { answer: string; usedRecordIds: string[] };
  sent: readonly AskChunk[];
  data: AskData;
  duplicates: readonly { ingredient: string; medicines: readonly RoutineMedicine[] }[];
}): AssistantAnswer {
  const { data } = input;
  const used = input.sent.filter((c) => input.reply.usedRecordIds.includes(c.id));
  const docs = new Map(data.documents.map((d) => [d.id, d]));
  const doctor = (id: ID | null) => data.prescribers.find((p) => p.id === id)?.name ?? null;

  const medicineIds = new Set([
    ...used.map((c) => c.medicineId).filter((id): id is ID => id !== null),
    ...medicinesNamed(input.question, data.routine).map((m) => m.id),
  ]);
  const medicines = data.routine.filter((m) => medicineIds.has(m.id) && m.status !== 'stopped');

  const quotes: AssistantAnswer['quotes'] = medicines.map((m) => {
    const doc = m.sourceDocumentId ? docs.get(m.sourceDocumentId) : undefined;
    // The prescription's own words when the line is there; otherwise what the family reported.
    const line = doc ? data.lines.find((l) => l.documentId === doc.id && lower(l.productName) === lower(m.productName)) : undefined;
    return {
      medicineId: m.id,
      productName: m.productName,
      instruction: (line?.instruction || m.instruction || '').trim(),
      documentId: doc?.id ?? null,
      documentTitle: doc?.title ?? null,
      documentDate: (doc?.clinicalDate ?? null) as ISODate | null,
      prescriberName: doctor(doc?.prescriberId ?? m.prescriberId),
    };
  });

  const documentIds = [...new Set([...used.map((c) => c.documentId), ...quotes.map((q) => q.documentId)].filter((id): id is ID => id !== null && docs.has(id)))];
  const answer = withoutLinks(input.reply.answer.trim());
  const withheld = readsAsAdvice(answer);
  return {
    question: input.question.trim(),
    text: withheld ? '' : answer,
    withheld,
    quotes,
    documents: documentIds.map((id) => ({ documentId: id, title: docs.get(id)!.title, clinicalDate: docs.get(id)!.clinicalDate })),
    duplicates: input.duplicates
      .filter((g) => g.medicines.some((m) => medicineIds.has(m.id)))
      .map((g) => ({ ingredient: g.ingredient, products: g.medicines.map((m) => m.productName) })),
    closing: ASSISTANT_CLOSING,
    recordsSent: input.sent.length,
  };
}

/**
 * The answer to a general health question as shown: the model's words with names put back and
 * links taken out, unless they read as advice to start, stop or change a medicine.
 */
export function generalAnswerFrom(
  question: string,
  reply: { answer: string; sources: readonly string[]; route?: ServerRoute },
  guard: { restore(text: string): string; masked: MaskCounts },
): GeneralAnswer {
  const text = withoutLinks(guard.restore(reply.answer.trim()));
  const withheld = readsAsAdvice(text);
  return {
    question: question.trim(),
    text: withheld ? '' : text,
    withheld,
    sources: [...reply.sources],
    masked: guard.masked,
    ...(reply.route ? { route: reply.route } : {}),
  };
}

// ---------- the small model on this device ----------
// A small model in the browser can invent an answer ("No" to "Is he allergic to penicillin?" when
// no record mentions penicillin) or cite the wrong record. So its answer goes through the same
// checks as the server's (assembleAnswer: links out, advice withheld, quotes and links built from
// the records), and is shown as the small model's, never as a fact on its own:
//  - a yes/no question about an allergy or a condition that no record mentions is answered by the
//    device itself, "the records on this device do not say", without asking the model;
//  - an answer that cites no record, or only records without the question's key words, is shown
//    as not found in the records, with the records found below.

/** About as much text as the on-device model reads (a 4,096-token context). */
export const LOCAL_BUDGET = 9_000;
export const RECORDS_DO_NOT_SAY = 'The records on this device do not say.';

// Words too general to show that a record is about the question.
const GENERIC = new Set(['allergic', 'allergy', 'allergies', 'condition', 'conditions', 'diagnosed', 'diagnosis', 'disease', 'diseases', 'record', 'records',
  'report', 'reports', 'patient', 'medicine', 'medicines', 'tablet', 'tablets', 'say', 'says', 'said', 'had', 'history', 'suffer', 'suffers', 'known', 'any', 'all']);
const keyTerms = (question: string) => [...new Set(words(question))].filter((w) => !GENERIC.has(w));
const mentions = (chunk: Pick<AskChunk, 'text'>, terms: readonly string[]) => {
  const own = words(chunk.text);
  return terms.some((t) => own.some((w) => w.startsWith(t)));
};

/**
 * The records for the on-device model: those that mention the question's words first, then the
 * rest in the order chosen, whole records only, within its budget.
 */
export function localRecords(question: string, sent: readonly AskChunk[], budget = LOCAL_BUDGET): AskChunk[] {
  const terms = keyTerms(question);
  const first = sent.filter((c) => terms.length > 0 && mentions(c, terms));
  const ordered = [...first, ...sent.filter((c) => !first.includes(c))];
  const out: AskChunk[] = [];
  let used = 0;
  for (const c of ordered) {
    const cost = c.text.length + c.id.length + 4;
    if (used + cost > budget) continue;
    out.push(c);
    used += cost;
  }
  return out;
}

const YES_NO = /^\s*(?:is|are|was|were|does|do|did|has|have|had)\b/i;
const ABOUT_HEALTH = /\b(?:allerg\w*|conditions?|diagnos\w*|diseases?|suffer\w*|history of|have|has|had)\b/i;

/** A yes/no question about an allergy or a condition whose key words no record mentions. */
export function recordsDoNotSay(question: string, records: readonly Pick<AskChunk, 'text'>[]): boolean {
  if (!YES_NO.test(question) || !ABOUT_HEALTH.test(question)) return false;
  const terms = keyTerms(question);
  return terms.length > 0 && !records.some((c) => mentions(c, terms));
}

/** The model cited at least one record it was given that mentions the question's key words. */
export function groundedLocally(question: string, usedRecordIds: readonly string[], given: readonly AskChunk[]): boolean {
  const cited = given.filter((c) => usedRecordIds.includes(c.id));
  if (cited.length === 0) return false;
  const terms = keyTerms(question);
  return terms.length === 0 || cited.some((c) => mentions(c, terms));
}

/** An assistant answer from the model on this device, checked as above. Nothing leaves the device. */
export async function answerOnDevice(input: {
  question: string;
  sent: readonly AskChunk[];
  data: AskData;
  duplicates: readonly { ingredient: string; medicines: readonly RoutineMedicine[] }[];
  onDevice: (question: string, records: { id: string; text: string }[]) => Promise<OnDeviceReply>;
}): Promise<AssistantAnswer> {
  const given = localRecords(input.question, input.sent);
  if (recordsDoNotSay(input.question, given)) {
    const answer = assembleAnswer({ question: input.question, reply: { answer: RECORDS_DO_NOT_SAY, usedRecordIds: [] }, sent: given, data: input.data, duplicates: [] });
    return { ...answer, recordsSent: 0, answeredBy: { where: 'device', model: null, ms: 0, check: 'records_do_not_say' } };
  }
  const local = await input.onDevice(input.question, given.map((c) => ({ id: c.id, text: c.text })));
  const usedRecordIds = local.usedRecordIds.filter((id) => given.some((c) => c.id === id));
  const grounded = groundedLocally(input.question, usedRecordIds, given);
  const answer = assembleAnswer({ question: input.question, reply: { answer: local.answer, usedRecordIds }, sent: given, data: input.data, duplicates: input.duplicates });
  return {
    ...answer,
    // Not found in the records it cites: the words are not shown as a fact.
    text: grounded ? answer.text : '',
    recordsSent: 0,
    answeredBy: { where: 'device', model: local.model, ms: local.ms, check: grounded ? 'grounded' : 'not_found' },
  };
}
