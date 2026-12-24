// The assistant on an open model (Qwen) instead of Gemini, through any OpenAI-compatible endpoint:
// vLLM on Modal (deploy/modal/ask_qwen.py) or Ollama on this computer. Same instruction, same JSON
// answer, same checks after it (ask.ts on the server, contract/assistant.ts on the device).
// The endpoint is chosen by the operator, and used only with ASK_PROVIDER=qwen: an open model is
// switched on only after it has passed the comparison in scripts/ask-compare.ts (see DEPLOY.md).
// Nothing is logged here, and the request carries only what the device chose to send.
import { ASK_INSTRUCTION, ASK_SCHEMA, ASK_TIMEOUT_MS, askPrompt, deadline, geminiAnswererFromEnv, ModelHttpError, type Answerer, type AskEndpoint } from './ask.ts';

export interface OpenAiAnswererOptions {
  /** Up to and including /v1, for example https://<workspace>--carevault-ask-qwen-serve.modal.run/v1. */
  baseUrl: string;
  /** Sent as a bearer token. The endpoint refuses requests without it. */
  apiKey: string;
  model: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

/** An https endpoint, or http on this computer only: records never travel unencrypted. */
export function safeModelUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname));
  } catch {
    return false;
  }
}

export function createOpenAiAnswerer({ baseUrl, apiKey, model, fetcher = fetch, timeoutMs = ASK_TIMEOUT_MS }: OpenAiAnswererOptions): Answerer {
  if (!safeModelUrl(baseUrl)) throw new Error('The model endpoint must use https, or http on localhost.');
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  return async (question, records, signal, history) => {
    const response = await fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      // A cold start on a scaled-to-zero GPU can take a while; the route gives each attempt its
      // own share of the deadline through `signal`.
      signal: deadline(timeoutMs, signal),
      body: JSON.stringify({
        model,
        temperature: 0,
        // The answer (at most 60 words and its ids) and the safety check before it (triage).
        max_tokens: 360,
        messages: [
          { role: 'system', content: ASK_INSTRUCTION },
          { role: 'user', content: askPrompt(question, records, history) },
        ],
        // Constrained decoding: the reply is the same JSON shape Gemini gives, triage first.
        response_format: { type: 'json_schema', json_schema: { name: 'carevault_answer', schema: ASK_SCHEMA, strict: true } },
      }),
    });
    if (!response.ok) {
      // Only the status: the body may quote the request.
      void response.body?.cancel().catch(() => undefined);
      throw new ModelHttpError(response.status);
    }
    const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    return JSON.parse(body.choices?.[0]?.message?.content ?? '');
  };
}

export type AskProvider = 'gemini' | 'qwen' | null;

/**
 * Starts a scaled-to-zero model by asking for its model list: no records, no tokens. At most once
 * every two minutes, and never more than one at a time, whatever the callers do.
 */
export function createModelWarmer({ baseUrl, apiKey, fetcher = fetch, now = () => Date.now() }: {
  baseUrl: string; apiKey: string; fetcher?: typeof fetch; now?: () => number;
}): () => void {
  const url = `${baseUrl.replace(/\/+$/, '')}/models`;
  let last = -Infinity;
  let running = false;
  return () => {
    if (running || now() - last < 120_000) return;
    running = true;
    last = now();
    void fetcher(url, { headers: { authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(300_000) })
      .then((response) => response.body?.cancel(), () => undefined)
      .finally(() => { running = false; });
  };
}

/** A GPU that scaled to zero takes a minute or two to start: the first question waits for it. */
export const MODEL_TIMEOUT_MS = 120_000;

/** The timeout from ASK_MODEL_TIMEOUT_MS, at least a second, or the default. */
function modelTimeout(env: NodeJS.ProcessEnv): number {
  const set = env.ASK_MODEL_TIMEOUT_MS?.trim() ?? '';
  return /^\d+$/.test(set) && Number(set) >= 1000 ? Number(set) : MODEL_TIMEOUT_MS;
}

export interface AskFromEnv {
  /** The models tried in turn: the open model, then its backup if one is set. Null: off. */
  answerer: AskEndpoint[] | null;
  provider: AskProvider;
  timeoutMs?: number;
  /** Wakes every endpoint. */
  warm?: () => void;
  /** A second copy of the open model is set up (ASK_MODEL_BACKUP_*). */
  backup?: boolean;
  /** ASK_MODEL_BACKUP_URL was set, but the backup is not usable (no key, or not https). */
  backupIgnored?: boolean;
}

/**
 * Gemini when it is set up, unless ASK_PROVIDER=qwen names the open model, which then needs all of
 * ASK_MODEL_URL, ASK_MODEL_KEY and ASK_MODEL_NAME. Anything missing: the assistant is off, never a
 * fallback to another company. With the open model, ASK_MODEL_BACKUP_URL and ASK_MODEL_BACKUP_KEY
 * (and ASK_MODEL_BACKUP_NAME, by default ASK_MODEL_NAME) add a second copy of the same model,
 * usually on another Modal account, tried when the first fails.
 */
export function answererFromEnv(env: NodeJS.ProcessEnv, fetcher?: typeof fetch): AskFromEnv {
  const provider = env.ASK_PROVIDER?.trim().toLowerCase();
  if (provider === 'qwen') {
    const baseUrl = env.ASK_MODEL_URL?.trim() ?? '';
    const apiKey = env.ASK_MODEL_KEY?.trim() ?? '';
    const model = env.ASK_MODEL_NAME?.trim() ?? '';
    if (!baseUrl || !apiKey || !model || !safeModelUrl(baseUrl)) return { answerer: null, provider: null };
    const timeoutMs = modelTimeout(env);
    const endpoints: AskEndpoint[] = [{
      endpoint: 'primary', provider: 'qwen', model,
      answer: createOpenAiAnswerer({ baseUrl, apiKey, model, fetcher, timeoutMs }),
      warm: createModelWarmer({ baseUrl, apiKey, fetcher }),
    }];
    const backupUrl = env.ASK_MODEL_BACKUP_URL?.trim() ?? '';
    const backupKey = env.ASK_MODEL_BACKUP_KEY?.trim() ?? '';
    const backupModel = env.ASK_MODEL_BACKUP_NAME?.trim() || model;
    const backup = Boolean(backupUrl && backupKey && safeModelUrl(backupUrl));
    if (backup) {
      endpoints.push({
        endpoint: 'backup', provider: 'qwen-backup', model: backupModel,
        answer: createOpenAiAnswerer({ baseUrl: backupUrl, apiKey: backupKey, model: backupModel, fetcher, timeoutMs }),
        warm: createModelWarmer({ baseUrl: backupUrl, apiKey: backupKey, fetcher }),
      });
    }
    const warm = () => { for (const e of endpoints) e.warm?.(); };
    return { answerer: endpoints, provider: 'qwen', timeoutMs, warm, backup, backupIgnored: Boolean(backupUrl) && !backup };
  }
  if (provider && provider !== 'gemini') return { answerer: null, provider: null };
  const gemini = geminiAnswererFromEnv(env);
  if (!gemini) return { answerer: null, provider: null };
  return { answerer: [{ endpoint: 'gemini', provider: 'gemini', model: env.GEMINI_MODEL?.trim() ?? '', answer: gemini }], provider: 'gemini', backup: false };
}
