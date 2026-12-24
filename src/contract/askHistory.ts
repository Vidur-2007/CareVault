// The earlier turns of an Ask conversation, as they may go with a follow-up question (the
// ask-followups feature, ui/features/ask-followups/). Shared by the services, the mock and the
// screens; the server has its own copy of the limits and the prompt lines (server/askHistory.ts).
//
// The rules:
//  - At most MAX_HISTORY_TURNS earlier turns go, the latest ones, each answer cut to
//    MAX_HISTORY_ANSWER characters.
//  - Every turn is masked with the question, by the same rules and the same placeholders
//    (askMask.ts deidentify, option history), before it reaches any model, the one on this device
//    included.
//  - A general question to Gemini only ever carries earlier general turns: a turn answered from
//    this person's records never goes to Gemini.
//  - The turns are kept in memory in the open tab only, never stored (the feature's hook).
import type { AskChunk } from './assistant';
import type { OnDeviceReply } from './askCloud';
import { deidentify, type AskIdentity } from './askMask';

/** One earlier question and the answer that was shown for it, as the family saw it (names in). */
export interface ConversationTurn {
  question: string;
  answer: string;
  /** What the turn was about: a turn about the records never goes to Gemini. */
  kind: 'record' | 'general';
}

/** An earlier turn as it is sent: masked, with no kind. */
export interface SentTurn {
  question: string;
  answer: string;
}

/** Earlier turns sent with a follow-up: four, so the conversation is five questions long. */
export const MAX_HISTORY_TURNS = 4;
/** An earlier answer is cut to this many characters (a model's answer is at most 120 words). */
export const MAX_HISTORY_ANSWER = 800;

const cut = (text: string, max: number) => {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/**
 * The earlier turns that may go to a destination, unmasked: the latest MAX_HISTORY_TURNS with an
 * answer, cut to length. For 'general' (Gemini), only general turns.
 */
export function historyFor(to: 'records' | 'general', turns: readonly ConversationTurn[] | undefined): SentTurn[] {
  return (turns ?? [])
    .filter((t) => (to === 'general' ? t.kind === 'general' : true))
    .filter((t) => t.question.trim() !== '' && t.answer.trim() !== '')
    .slice(-MAX_HISTORY_TURNS)
    .map((t) => ({ question: cut(t.question, 500), answer: cut(t.answer, MAX_HISTORY_ANSWER) }));
}

/** The same turns, in the same order, with the same words. */
export function sameHistory(a: readonly SentTurn[] | undefined, b: readonly SentTurn[] | undefined): boolean {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((t, i) => t.question === y[i].question && t.answer === y[i].answer);
}

type OnDevice = (question: string, records: { id: string; text: string }[], history?: SentTurn[]) => Promise<OnDeviceReply>;

/**
 * The model on this device, given the question, the records and the earlier turns all masked the
 * same way, with names put back into its answer. Used when the conversation has follow-ups on:
 * then every turn is masked before it reaches any model, this one included.
 */
export function maskedOnDevice(onDevice: OnDevice, who: AskIdentity, turns: readonly ConversationTurn[]): OnDevice {
  return async (question, records) => {
    const chunks: AskChunk[] = records.map((r) => ({ id: r.id, text: r.text, medicineId: null, documentId: null, always: false }));
    const guard = deidentify(question, chunks, who, { history: historyFor('records', turns) });
    const reply = await onDevice(guard.question, guard.records.map((r) => ({ id: r.id, text: r.text })), guard.history);
    return { ...reply, answer: guard.restore(reply.answer) };
  };
}
