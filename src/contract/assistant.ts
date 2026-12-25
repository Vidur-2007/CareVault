// The assistant (records.askAssistant), shared by core and the mock: which of one person's records
// are sent with a question, the check that keeps advice off the screen, and the answer around the
// model's words. The model never decides what is quoted, linked or flagged: the records do.
import { checkAnswer, grounded, isSafetyReason, keyTerms, mentions, summarize, words } from './answerCheck';
import { parseTriage, triageFlag, type GeneralAnswer, type MaskCounts, type ModelTriage, type OnDeviceReply, type ServerRoute } from './askCloud';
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


/** A question about medicines or allergies: the medicines that may be taken now and the allergies go with it. */
const ABOUT_MEDICINES = /\b(?:medicines?|medications?|meds|tablets?|pills?|capsules?|syrups?|drugs?|doses?|dosage|tak(?:e|es|ing|en)|prescri\w*|allerg\w*|interact\w*|together|mg|mcg|stop(?:s|ped)?|start(?:s|ed)?|side[- ]effects?)\b/i;
/** A record is sent only when it matches at least this share of the best match's score. */
const RELEVANT = 0.34;
/** Nothing matched: at most this many of the newest records and changes. */
const FALLBACK = 6;

/**
 * The records to send with a question, and only those it needs: the records that share the most
 * words with the question (rarer words count more), dropping those that match far less than the
 * best. A question about medicines or allergies also gets the medicines that may be taken now and
 * the allergies, first. When nothing matches, a few of the newest records and changes.
 */
export function pickChunks(question: string, chunks: readonly AskChunk[], max = MAX_CHUNKS): AskChunk[] {
  const terms = [...new Set(words(question))];
  const tokens = chunks.map((c) => new Set(words(c.text)));
  const idf = new Map(terms.map((t) => [t, Math.log(1 + chunks.length / (1 + tokens.filter((s) => s.has(t) || [...s].some((w) => w.startsWith(t))).length))]));
  const score = (i: number) => terms.reduce((sum, t) => sum + (tokens[i].has(t) ? idf.get(t)! : [...tokens[i]].some((w) => w.startsWith(t)) ? idf.get(t)! / 2 : 0), 0);

  const scored = chunks.map((c, i) => ({ c, s: score(i), i }));
  const aboutMedicines = ABOUT_MEDICINES.test(question) || scored.some(({ c, s }) => c.always && s > 0);
  const always = aboutMedicines ? chunks.filter((c) => c.always).slice(0, max) : [];
  const rest = scored.filter(({ c }) => !c.always);
  const best = Math.max(0, ...rest.map(({ s }) => s));
  const ranked = rest
    .filter(({ s }) => s > 0 && s >= best * RELEVANT)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ c }) => c);
  const fallback = ranked.length > 0 || always.length > 0 ? [] : rest.map(({ c }) => c).filter((c) => c.id.startsWith('d') || c.id.startsWith('h')).slice(0, FALLBACK);
  return [...always, ...ranked, ...fallback].slice(0, max);
}

// The answer checker (contract/answerCheck.ts) holds the advice, dose and citation rules; these
// names stay here for the code that already uses them.
export { LINK_REMOVED, readsAsAdvice, withoutLinks } from './answerCheck';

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
 * The model's triage, checked again on the device (any server, any model): undefined when there is
 * none. A raised flag only stops: the words are never shown (`text` ''), whatever the answer check says.
 */
function triageOf(value: unknown): { triage?: ModelTriage; stop: boolean } {
  const triage = parseTriage(value);
  return { ...(triage ? { triage } : {}), stop: triageFlag(triage) !== null };
}

/**
 * The answer shown: the model's words unless the answer check holds them back, then what each relevant
 * prescription says, the records used, duplicates among those medicines, and the closing line. When
 * the model's own safety check (triage) raises a flag, its words are not shown either.
 */
export function assembleAnswer(input: {
  question: string;
  reply: { answer: string; usedRecordIds: string[]; triage?: unknown };
  sent: readonly AskChunk[];
  data: AskData;
  duplicates: readonly { ingredient: string; medicines: readonly RoutineMedicine[] }[];
}): AssistantAnswer {
  const { data } = input;
  // The one answer check (contract/answerCheck.ts): no advice, no dose a cited record does not
  // give, no judgement, and at least one record it was given, about the question, cited. The records
  // used are the ones it cites: the model's ids, or the records that state the values it gave.
  const check = checkAnswer(input.reply.answer, { kind: 'record', question: input.question, given: input.sent, usedRecordIds: input.reply.usedRecordIds });
  const citedIds = new Set(check.cites.flatMap((c) => (c.kind === 'record' ? [c.id] : [])));
  const used = input.sent.filter((c) => citedIds.has(c.id));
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
  const { stop, ...triage } = triageOf(input.reply.triage);
  return {
    question: input.question.trim(),
    text: stop ? '' : check.text,
    withheld: check.reasons.some(isSafetyReason),
    checked: summarize(check),
    quotes,
    documents: documentIds.map((id) => ({ documentId: id, title: docs.get(id)!.title, clinicalDate: docs.get(id)!.clinicalDate })),
    duplicates: input.duplicates
      .filter((g) => g.medicines.some((m) => medicineIds.has(m.id)))
      .map((g) => ({ ingredient: g.ingredient, products: g.medicines.map((m) => m.productName) })),
    closing: ASSISTANT_CLOSING,
    recordsSent: input.sent.length,
    ...triage,
  };
}

/**
 * The answer to a general health question as shown: the model's words with names put back and
 * links taken out, unless the answer check holds them back (advice, a dose, a diagnosis, no source).
 */
export function generalAnswerFrom(
  question: string,
  reply: { answer: string; sources: readonly string[]; route?: ServerRoute; triage?: unknown },
  guard: { restore(text: string): string; masked: MaskCounts },
): GeneralAnswer {
  // The same answer check: no advice, no dose at all, no diagnosis, and at least one source.
  const check = checkAnswer(guard.restore(reply.answer.trim()), { kind: 'general', question, sources: reply.sources });
  const { stop, ...triage } = triageOf(reply.triage);
  return {
    question: question.trim(),
    text: stop ? '' : check.text,
    withheld: check.reasons.some(isSafetyReason),
    checked: summarize(check),
    sources: [...reply.sources],
    masked: guard.masked,
    ...(reply.route ? { route: reply.route } : {}),
    ...triage,
  };
}

// ---------- the small model on this device ----------
// A small model in the browser can invent an answer ("No" to "Is he allergic to penicillin?" when
// no record mentions penicillin) or cite the wrong record. So its answer goes through the same
// answer check as the server's (assembleAnswer, contract/answerCheck.ts: links out; advice, doses
// and judgement withheld; a record it was given, about the question, cited; quotes and links built
// from the records), and is shown as the small model's, never as a fact on its own:
//  - a yes/no question about an allergy or a condition that no record mentions is answered by the
//    device itself, "the records on this device do not say", without asking the model;
//  - an answer that cites no record, or only records without the question's key words, is shown
//    as not found in the records, with the records found below.

/** About as much text as the on-device model reads (a 4,096-token context). */
export const LOCAL_BUDGET = 9_000;
export const RECORDS_DO_NOT_SAY = 'The records on this device do not say.';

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

/** The model cited at least one record it was given that mentions the question's key words (the answer check's grounding part). */
export function groundedLocally(question: string, usedRecordIds: readonly string[], given: readonly AskChunk[]): boolean {
  return grounded(checkAnswer('', { kind: 'record', question, given, usedRecordIds }));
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
    // The device's own fixed sentence, not a model's words: nothing for the answer check to hold back.
    const answer = assembleAnswer({ question: input.question, reply: { answer: '', usedRecordIds: [] }, sent: given, data: input.data, duplicates: [] });
    return { ...answer, text: RECORDS_DO_NOT_SAY, withheld: false, checked: { ok: true, reason: null, cites: 0 }, recordsSent: 0, answeredBy: { where: 'device', model: null, ms: 0, check: 'records_do_not_say' } };
  }
  const local = await input.onDevice(input.question, given.map((c) => ({ id: c.id, text: c.text })));
  const usedRecordIds = local.usedRecordIds.filter((id) => given.some((c) => c.id === id));
  // The same answer check as the server's answers (assembleAnswer): not found in the records it
  // cites, or citing none, and the words are not shown as a fact.
  const answer = assembleAnswer({ question: input.question, reply: { answer: local.answer, usedRecordIds, triage: local.triage }, sent: given, data: input.data, duplicates: input.duplicates });
  const found = groundedLocally(input.question, usedRecordIds, given);
  return {
    ...answer,
    recordsSent: 0,
    answeredBy: { where: 'device', model: local.model, ms: local.ms, check: found ? 'grounded' : 'not_found' },
  };
}
