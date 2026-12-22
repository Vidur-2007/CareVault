// The assistant on an open model (Qwen) instead of Gemini, through any OpenAI-compatible endpoint:
// vLLM on Modal (deploy/modal/ask_qwen.py) or Ollama on this computer. Same instruction, same JSON
// answer, same checks after it (ask.ts on the server, contract/assistant.ts on the device).
// The endpoint is chosen by the operator, and used only with ASK_PROVIDER=qwen: an open model is
// switched on only after it has passed the comparison in scripts/ask-compare.ts (see DEPLOY.md).
// Nothing is logged here, and the request carries only what the device chose to send.
import { ASK_INSTRUCTION, ASK_SCHEMA, ASK_TIMEOUT_MS, askPrompt, geminiAnswererFromEnv, type Answerer } from './ask.ts';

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
  return async (question, records) => {
    const response = await fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      // A cold start on a scaled-to-zero GPU can take a while; the route has its own deadline too.
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 300,
        messages: [
          { role: 'system', content: ASK_INSTRUCTION },
          { role: 'user', content: askPrompt(question, records) },
        ],
        // Constrained decoding: the reply is the same JSON shape Gemini gives.
        response_format: { type: 'json_schema', json_schema: { name: 'carevault_answer', schema: ASK_SCHEMA, strict: true } },
      }),
    });
    if (!response.ok) throw new Error(`The model endpoint answered ${response.status}.`);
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

/**
 * Gemini when it is set up, unless ASK_PROVIDER=qwen names the open model, which then needs all of
 * ASK_MODEL_URL, ASK_MODEL_KEY and ASK_MODEL_NAME. Anything missing: the assistant is off, never a
 * fallback to another company.
 */
export function answererFromEnv(env: NodeJS.ProcessEnv, fetcher?: typeof fetch): { answerer: Answerer | null; provider: AskProvider; timeoutMs?: number; warm?: () => void } {
  const provider = env.ASK_PROVIDER?.trim().toLowerCase();
  if (provider === 'qwen') {
    const baseUrl = env.ASK_MODEL_URL?.trim() ?? '';
    const apiKey = env.ASK_MODEL_KEY?.trim() ?? '';
    const model = env.ASK_MODEL_NAME?.trim() ?? '';
    if (!baseUrl || !apiKey || !model || !safeModelUrl(baseUrl)) return { answerer: null, provider: null };
    const set = env.ASK_MODEL_TIMEOUT_MS?.trim() ?? '';
    const timeoutMs = /^\d+$/.test(set) && Number(set) >= 1000 ? Number(set) : MODEL_TIMEOUT_MS;
    return { answerer: createOpenAiAnswerer({ baseUrl, apiKey, model, fetcher, timeoutMs }), provider: 'qwen', timeoutMs, warm: createModelWarmer({ baseUrl, apiKey, fetcher }) };
  }
  if (provider && provider !== 'gemini') return { answerer: null, provider: null };
  const gemini = geminiAnswererFromEnv(env);
  return { answerer: gemini, provider: gemini ? 'gemini' : null };
}
