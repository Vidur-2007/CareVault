// What Ask exchanges with the server, and what it can show about it: the masked text that goes
// (the "what the cloud sees" preview), which model answered and how long each try took (route),
// and the answer to a general health question. Shared by core, the mock and the screens.
import type { CheckSummary } from './answerCheck';
import type { MaskCounts } from './askMask';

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

/** Exactly what will be sent: the masked question, and for a record question the masked records. */
export interface CloudPreview {
  /** 'records': POST /api/ask (Modal); 'general': POST /api/ask/general (Gemini), never with records. */
  to: 'records' | 'general';
  question: string;
  records: { id: string; text: string }[];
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
}

/** An answer from the model in this browser (ui/lib/localModel.ts). Nothing left the device. */
export interface OnDeviceReply {
  answer: string;
  usedRecordIds: string[];
  model: string;
  ms: number;
}

export interface AssistantOptions {
  /**
   * Answer with the model on this device instead of the server: it gets the records unmasked,
   * since nothing leaves the device, and no consent is needed. The rest of the answer (quotes,
   * links, the advice check) is built the same way.
   */
  onDevice?: (question: string, records: { id: string; text: string }[]) => Promise<OnDeviceReply>;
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
