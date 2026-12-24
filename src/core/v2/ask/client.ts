// Client for POST /api/ask and POST /api/ask/general. Called only after the user agreed to use AI
// (and saw what is sent): /api/ask with the records the device chose (contract/assistant.ts
// pickChunks), /api/ask/general with the masked question alone, never a record.
import type { AskChunk } from '../../../contract/assistant';
import { parseServerRoute, parseTriage, type ModelTriage, type ServerRoute } from '../../../contract/askCloud';
import type { SentTurn } from '../../../contract/askHistory';
import { AI_LIMIT_REASONS, AI_LIMIT_TEXT, ServiceError } from '../../../contract/types';
import { callApi, errorFor } from '../http';

export interface AssistantReply {
  answer: string;
  usedRecordIds: string[];
  /** Which model answered and each try, when the server says (newer servers only). */
  route?: ServerRoute;
  /** The model's own safety check, when the server sent one (newer servers only). */
  triage?: ModelTriage;
}

export interface GeneralReply {
  answer: string;
  sources: string[];
  route?: ServerRoute;
  triage?: ModelTriage;
}

/** The earlier turns as the body carries them: left out when there are none, as older servers expect. */
const withHistory = (history: readonly SentTurn[] | undefined) =>
  (history && history.length > 0 ? { history: history.map((t) => ({ question: t.question, answer: t.answer })) } : {});

/** The server turned this off: no general model. Ask falls back to the bundled library. */
export const GENERAL_OFF = 'General health questions are not set up on this server.';

async function signInProblem(response: Response, signedOut?: () => void): Promise<ServiceError> {
  const body = (await response.json().catch(() => null)) as { reason?: unknown } | null;
  if (body?.reason === 'sign_in') {
    signedOut?.();
    return new ServiceError('not_configured', 'Enter the AI access code again to use AI.');
  }
  return new ServiceError('not_configured', 'The assistant is temporarily unavailable.');
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await response.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  } catch {
    throw new ServiceError('unknown', 'The assistant returned something unreadable.');
  }
}

/** The error for a failed answer, keeping the server's tries (timed out, unavailable, failed) for the trace. */
async function failedAnswer(response: Response): Promise<ServiceError> {
  const error = errorFor(response, 'assistant');
  const body = (await response.json().catch(() => null)) as { route?: unknown; reason?: unknown } | null;
  const route = parseServerRoute(body?.route);
  if (route) error.route = route;
  // A limit on the server: said in the app's own words, and Ask answers from this device.
  const limit = AI_LIMIT_REASONS.find((r) => r === body?.reason);
  if (response.status === 429 && limit) {
    error.aiLimit = limit;
    error.message = AI_LIMIT_TEXT[limit];
  }
  if (response.status === 504) error.message = 'The assistant took too long to answer.';
  return error;
}

/**
 * signedOut: called when the server asks for its AI access code again (the sign-in ran out).
 * history: earlier turns of the conversation, already masked; sent only when there are some.
 */
export async function askInServer(question: string, records: readonly Pick<AskChunk, 'id' | 'text'>[], fetcher: typeof fetch, signedOut?: () => void, history?: readonly SentTurn[]): Promise<AssistantReply> {
  const response = await callApi(fetcher, '/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question, records: records.map((r) => ({ id: r.id, text: r.text })), ...withHistory(history) }),
  });
  if (response.status === 503) throw new ServiceError('not_configured', 'The assistant is not set up on this server yet.');
  if (response.status === 401) throw await signInProblem(response, signedOut);
  if (!response.ok) throw await failedAnswer(response);
  const b = await readJson(response);
  if (!b || typeof b.answer !== 'string' || !Array.isArray(b.usedRecordIds)) throw new ServiceError('unknown', 'The assistant returned something unreadable.');
  const route = parseServerRoute(b.route);
  const triage = parseTriage(b.triage);
  return {
    answer: b.answer,
    usedRecordIds: b.usedRecordIds.filter((id): id is string => typeof id === 'string'),
    ...(route ? { route } : {}),
    ...(triage ? { triage } : {}),
  };
}

/**
 * A general health question, masked by the caller. The server rejects any record sent with it.
 * history: earlier general turns, already masked; never a turn answered from the records.
 */
export async function askGeneralInServer(question: string, fetcher: typeof fetch, signedOut?: () => void, history?: readonly SentTurn[]): Promise<GeneralReply> {
  const response = await callApi(fetcher, '/api/ask/general', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question, ...withHistory(history) }),
  });
  // 503 general_off, and 404 from an older server without the route: no general model here.
  if (response.status === 503 || response.status === 404) throw new ServiceError('not_configured', GENERAL_OFF);
  if (response.status === 401) throw await signInProblem(response, signedOut);
  if (!response.ok) throw await failedAnswer(response);
  const b = await readJson(response);
  if (!b || typeof b.answer !== 'string') throw new ServiceError('unknown', 'The assistant returned something unreadable.');
  const route = parseServerRoute(b.route);
  const triage = parseTriage(b.triage);
  return {
    answer: b.answer,
    sources: (Array.isArray(b.sources) ? b.sources : []).filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim().slice(0, 300)).slice(0, 8),
    ...(route ? { route } : {}),
    ...(triage ? { triage } : {}),
  };
}
