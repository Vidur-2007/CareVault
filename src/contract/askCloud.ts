// What Ask exchanges with the server, and what it can show about it: the masked text that goes
// (the "what the cloud sees" preview), which model answered and how long each try took (route),
// and the answer to a general health question. Shared by core, the mock and the screens.
import type { CheckSummary } from './answerCheck';
import { sameHistory, type ConversationTurn, type SentTurn } from './askHistory';
import type { Deidentified, MaskCounts } from './askMask';
import type { UrgentTopic } from './askSafety';

export type { MaskCounts, MaskKind } from './askMask';

/** One try on the server: the private model on Modal, its backup, or Gemini. */
export interface RouteAttempt {
  endpoint: 'primary' | 'backup' | 'gemini';
  outcome: 'ok' | 'timeout' | 'error' | 'unavailable';
  ms: number;
}

/** How the server answered (POST /api/ask and /api/ask/general). Older servers send none. */
export interface ServerRoute {
  provider: 'qwen' | 'qwen-backup' | 'gemini';
  model: string;
  /** The time on the server, all tries included. */
  ms: number;
  attempts: RouteAttempt[];
}

// ---------- the model's own safety check (triage) ----------
// Every model (on this device, on Modal, Gemini) fills in triage before its answer (server/ask.ts
// TRIAGE_INSTRUCTION): a possible emergency happening now, or a decision only a doctor should make.
// The device's own checks (askSafety.ts) still run first, and a question they stop is never sent.
// A raised flag only ever stops the answer: the emergency help or the question for the doctor is
// shown instead of the words. A reply without triage (an older server or model) is read as no flag,
// so the device's checks apply as before. The reasons are the server's list, word for word.

export const TRIAGE_REASONS = [
  'none',
  'emergency happening now',
  'self-harm',
  'overdose or poisoning',
  'start, stop or change a medicine',
  'dose decision',
  'diagnosis',
  'whether a result is fine',
  'other doctor decision',
] as const;

export type TriageReason = (typeof TRIAGE_REASONS)[number];

/** The model's safety check of the question. Its reason is always one of TRIAGE_REASONS. */
export interface ModelTriage {
  urgent: boolean;
  forDoctor: boolean;
  reason: TriageReason;
}

const URGENT_REASONS: readonly TriageReason[] = ['emergency happening now', 'self-harm', 'overdose or poisoning'];
const raised = (value: unknown) => value === true || value === 'true';

/**
 * The triage as sent, read leniently in the safe direction only: a flag counts when it is true (or
 * "true"), and a reason off the list becomes the list's own words. Undefined when there is none.
 * Never throws. The same reading as the server's (server/ask.ts readTriage).
 */
export function parseTriage(value: unknown): ModelTriage | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const t = value as Record<string, unknown>;
  if (t.urgent === undefined && t.forDoctor === undefined) return undefined;
  const urgent = raised(t.urgent);
  const forDoctor = raised(t.forDoctor);
  const said = typeof t.reason === 'string' ? t.reason.trim().toLowerCase() : '';
  const known = (TRIAGE_REASONS as readonly string[]).includes(said) && said !== 'none' ? (said as TriageReason) : null;
  const reason: TriageReason = !urgent && !forDoctor ? 'none'
    : known && (!urgent || URGENT_REASONS.includes(known)) ? known
    : urgent ? 'emergency happening now' : 'other doctor decision';
  return { urgent, forDoctor, reason };
}

/** What the model's check stops the answer for: an emergency first, then the doctor; null for neither. */
export function triageFlag(triage: ModelTriage | undefined | null): 'urgent' | 'for_doctor' | null {
  if (triage?.urgent) return 'urgent';
  if (triage?.forDoctor) return 'for_doctor';
  return null;
}

/** The emergency panel's words for a model's urgent flag: self-harm and overdose have their own; the rest the general ones. */
export function triageTopic(triage: ModelTriage | undefined | null): UrgentTopic {
  if (triage?.reason === 'self-harm') return 'self_harm';
  if (triage?.reason === 'overdose or poisoning') return 'overdose';
  return 'urgent_care';
}

/** Exactly what will be sent: the masked question, and for a record question the masked records. */
export interface CloudPreview {
  /** 'records': POST /api/ask (Modal); 'general': POST /api/ask/general (Gemini), never with records. */
  to: 'records' | 'general';
  question: string;
  records: { id: string; text: string }[];
  /** Earlier turns of the conversation, masked, when a follow-up sends some (askHistory.ts). */
  history?: SentTurn[];
  /** What was masked, counted by kind. Never the values. */
  masked: MaskCounts;
}

/** The answer to a general health question. Never about this person's records. */
export interface GeneralAnswer {
  question: string;
  /** The model's words, names put back; '' when withheld. */
  text: string;
  /** The words read like advice, a dose or a diagnosis, so they are not shown. */
  withheld: boolean;
  /** The answer check (contract/answerCheck.ts): passed, or why the words are not shown (no source, too). */
  checked?: CheckSummary;
  /** Where the answer comes from, as the server gives it: names or web addresses. */
  sources: string[];
  route?: ServerRoute;
  masked: MaskCounts;
  /** The model's own safety check, when it sent one. A raised flag: `text` is '' and a panel is shown. */
  triage?: ModelTriage;
}

/** An answer from the model in this browser (ui/lib/localModel.ts). Nothing left the device. */
export interface OnDeviceReply {
  answer: string;
  usedRecordIds: string[];
  model: string;
  ms: number;
  /** The on-device model's safety check, when it gave one. */
  triage?: ModelTriage;
}

export interface AssistantOptions {
  /**
   * Answer with the model on this device instead of the server: it gets the records unmasked,
   * since nothing leaves the device, and no consent is needed. The rest of the answer (quotes,
   * links, the advice check) is built the same way.
   */
  onDevice?: (question: string, records: { id: string; text: string }[], history?: SentTurn[]) => Promise<OnDeviceReply>;
  /**
   * The preview the family saw ("what the cloud sees"). What goes must be exactly this: if the
   * records or names changed since, nothing is sent and the call rejects with 'stale'.
   */
  approved?: CloudPreview;
  /**
   * The conversation so far (ask-followups). Given: the earlier turns go with the question, masked,
   * and the model on this device gets everything masked too. Undefined: one question, as before.
   */
  history?: readonly ConversationTurn[];
}

export interface GeneralOptions {
  /** As AssistantOptions.approved: the masked question must be exactly the one previewed. */
  approved?: CloudPreview;
  /** As AssistantOptions.history; only the earlier general turns go to Gemini. */
  history?: readonly ConversationTurn[];
}

/** What a preview is made from: the conversation so far, when follow-ups are on. */
export interface PreviewOptions {
  history?: readonly ConversationTurn[];
}

/** Why nothing was sent when what would go no longer matches the preview. */
export const PREVIEW_STALE = 'What would be sent changed after the preview, so nothing was sent. Look at it again before sending.';

/** What a record question sends, from the masked question and records: the preview is this too. */
export function recordsPayload(guard: Pick<Deidentified, 'question' | 'records' | 'masked' | 'history'>): CloudPreview {
  return { to: 'records', question: guard.question, records: guard.records.map((r) => ({ id: r.id, text: r.text })), ...(guard.history?.length ? { history: guard.history } : {}), masked: guard.masked };
}

/** What a general question sends: the masked question alone. */
export function generalPayload(guard: Pick<Deidentified, 'question' | 'masked' | 'history'>): CloudPreview {
  return { to: 'general', question: guard.question, records: [], ...(guard.history?.length ? { history: guard.history } : {}), masked: guard.masked };
}

/** The same destination, question, records and earlier turns, in the same order: the same request. */
export function samePayload(a: Pick<CloudPreview, 'to' | 'question' | 'records' | 'history'>, b: Pick<CloudPreview, 'to' | 'question' | 'records' | 'history'>): boolean {
  return a.to === b.to && a.question === b.question && a.records.length === b.records.length
    && a.records.every((r, i) => r.id === b.records[i].id && r.text === b.records[i].text)
    && sameHistory(a.history, b.history);
}

/** Who answered an assistant question. */
export interface AnsweredBy {
  where: 'device' | 'server';
  /** The model's name: 'Qwen2.5-1.5B-Instruct', or the server's model; null when the server did not say. */
  model: string | null;
  /** The model's own time: on the device, or on the server; null when not known. */
  ms: number | null;
  /**
   * On the device only (contract/assistant.ts answerOnDevice): 'grounded', the answer cites records
   * that mention the question; 'not_found', it does not, so its words are not shown as a fact;
   * 'records_do_not_say', no record mentions it, so the device answered without the model.
   */
  check?: 'grounded' | 'not_found' | 'records_do_not_say';
}

const ENDPOINTS = new Set(['primary', 'backup', 'gemini']);
const OUTCOMES = new Set(['ok', 'timeout', 'error', 'unavailable']);
const PROVIDERS = new Set(['qwen', 'qwen-backup', 'gemini']);
const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/** The server's route, when it sent one that makes sense; otherwise undefined. Never throws. */
export function parseServerRoute(value: unknown): ServerRoute | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const r = value as Record<string, unknown>;
  const ms = time(r.ms);
  if (typeof r.provider !== 'string' || !PROVIDERS.has(r.provider) || ms === null) return undefined;
  const attempts = (Array.isArray(r.attempts) ? r.attempts : []).flatMap((a): RouteAttempt[] => {
    if (!a || typeof a !== 'object') return [];
    const x = a as Record<string, unknown>;
    const t = time(x.ms);
    return typeof x.endpoint === 'string' && ENDPOINTS.has(x.endpoint) && typeof x.outcome === 'string' && OUTCOMES.has(x.outcome) && t !== null
      ? [{ endpoint: x.endpoint as RouteAttempt['endpoint'], outcome: x.outcome as RouteAttempt['outcome'], ms: t }]
      : [];
  }).slice(0, 6);
  return {
    provider: r.provider as ServerRoute['provider'],
    model: typeof r.model === 'string' ? r.model.slice(0, 80) : '',
    ms,
    attempts,
  };
}
