// Client for POST /api/ask. Called only after the user agreed to send records to the assistant,
// with the records the device chose (contract/assistant.ts pickChunks).
import type { AskChunk } from '../../../contract/assistant';
import { ServiceError } from '../../../contract/types';
import { callApi, errorFor } from '../http';

export interface AssistantReply {
  answer: string;
  usedRecordIds: string[];
}

export async function askInServer(question: string, records: readonly AskChunk[], fetcher: typeof fetch): Promise<AssistantReply> {
  const response = await callApi(fetcher, '/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question, records: records.map((r) => ({ id: r.id, text: r.text })) }),
  });
  if (response.status === 503) throw new ServiceError('not_configured', 'The assistant is not set up on this server yet.');
  if (response.status === 401) throw new ServiceError('not_configured', 'The assistant is temporarily unavailable.');
  if (!response.ok) throw errorFor(response, 'assistant');
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ServiceError('unknown', 'The assistant returned something unreadable.');
  }
  const b = body as Partial<AssistantReply> | null;
  if (!b || typeof b.answer !== 'string' || !Array.isArray(b.usedRecordIds)) throw new ServiceError('unknown', 'The assistant returned something unreadable.');
  return { answer: b.answer, usedRecordIds: b.usedRecordIds.filter((id): id is string => typeof id === 'string') };
}
