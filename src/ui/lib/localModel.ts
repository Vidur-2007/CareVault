// Answer on this device: a small Qwen model run in the browser with WebLLM on WebGPU, so a record
// question and the records never leave the device. Opt-in only (Settings › Answer on this device):
// nothing is downloaded before the user turns it on. The weights (about 1 GB) come once from Hugging
// Face, the compiled model code from GitHub, and the browser keeps both (Cache API, "webllm/*").
// The library is loaded with a dynamic import and the model runs in a Web Worker, so neither the
// main bundle nor the page's responsiveness pays for it.
import type { InitProgressReport, WebWorkerMLCEngine } from '@mlc-ai/web-llm';
import type { ModelTriage } from '../../contract/askCloud';
import { ASK_INSTRUCTION, ASK_SCHEMA, askPrompt, fitHistory, fitRecords, historyCost, LOCAL_QUESTION_MAX, LOCAL_RECORDS_BUDGET, parseLocalAnswer, type HistoryTurn } from './localModel/ask';

export type LocalModelState =
  | { kind: 'unsupported'; reason: string }
  | { kind: 'off' }
  | { kind: 'downloading'; progress: number; text: string }
  | { kind: 'ready'; model: string }
  | { kind: 'error'; message: string };
export interface LocalRecord { id: string; text: string }
export interface LocalAnswer { answer: string; usedRecordIds: string[]; model: string; ms: number; triage?: ModelTriage }

/** Model ids from WebLLM's prebuilt list (prebuiltAppConfig), checked by a test. */
export const LOCAL_MODELS = {
  /** Preferred: about 0.9 GB to download, about 1.6 GB of graphics memory. Needs shader-f16. */
  large: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
  /** When the 1.5B cannot load: about 0.3 GB, about 0.9 GB of graphics memory. Needs shader-f16. */
  small: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
  /** For graphics processors without 16-bit shaders: about 0.3 GB, about 1.1 GB of graphics memory. */
  smallF32: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC',
} as const;

/** A plain name for a model id, for the screen. */
export function localModelName(model: string): string {
  if (model.startsWith('Qwen2.5-1.5B')) return 'Qwen2.5 1.5B';
  if (model.startsWith('Qwen2.5-0.5B')) return 'Qwen2.5 0.5B';
  return model;
}

const ENABLED_KEY = 'cv.localModel';
const MODEL_KEY = 'cv.localModel.model'; // the model that last loaded here, tried first next time
// The answer (at most 60 words and its ids) and the safety check before it (triage).
const MAX_TOKENS = 360;

export const NO_WEBGPU = 'This browser has no WebGPU. Use a current Chrome or Edge on a laptop or desktop computer.';
export const NO_ADAPTER = 'This browser has WebGPU, but it found no graphics processor it can use.';

// ---------- opt-in ----------

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function localModelEnabled(): boolean {
  return storage()?.getItem(ENABLED_KEY) === '1';
}

/** Turning it on downloads nothing by itself: call loadLocalModel. Turning it off unloads the model. */
export function setLocalModelEnabled(on: boolean): void {
  if (on) storage()?.setItem(ENABLED_KEY, '1');
  else {
    storage()?.removeItem(ENABLED_KEY);
    unload();
  }
}

// ---------- state ----------

let state: LocalModelState = hasWebGpuApi() ? { kind: 'off' } : { kind: 'unsupported', reason: NO_WEBGPU };
const listeners = new Set<(s: LocalModelState) => void>();

function setState(next: LocalModelState) {
  state = next;
  for (const listener of [...listeners]) listener(next);
}

export function getLocalModelState(): LocalModelState {
  return state;
}

export function subscribeLocalModel(listener: (s: LocalModelState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---------- WebGPU ----------

interface GpuAdapterLike { features: { has(name: string): boolean } }
interface GpuLike { requestAdapter(): Promise<GpuAdapterLike | null> }

function gpuApi(): GpuLike | undefined {
  return typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { gpu?: GpuLike }).gpu;
}

function hasWebGpuApi(): boolean {
  return Boolean(gpuApi());
}

type GpuProbe = { ok: true; f16: boolean } | { ok: false; reason: string };
let probe: Promise<GpuProbe> | null = null;

function probeGpu(): Promise<GpuProbe> {
  probe ??= (async (): Promise<GpuProbe> => {
    const gpu = gpuApi();
    if (!gpu) return { ok: false, reason: NO_WEBGPU };
    try {
      const adapter = await gpu.requestAdapter();
      if (!adapter) return { ok: false, reason: NO_ADAPTER };
      return { ok: true, f16: adapter.features.has('shader-f16') };
    } catch {
      return { ok: false, reason: NO_ADAPTER };
    }
  })();
  return probe;
}

/** Whether this browser can run the model at all. When it cannot, the state becomes "unsupported". */
export async function webGpuAvailable(): Promise<boolean> {
  const result = await probeGpu();
  if (!result.ok && state.kind !== 'unsupported') setState({ kind: 'unsupported', reason: result.reason });
  return result.ok;
}

/** The models to try, best first. Without 16-bit shaders only the 32-bit 0.5B can run. */
export function modelCandidates(f16: boolean, remembered: string | null): string[] {
  const list: string[] = f16 ? [LOCAL_MODELS.large, LOCAL_MODELS.small] : [LOCAL_MODELS.smallF32];
  // A model that loaded here before is tried first; a bigger one that failed is not tried again.
  const at = remembered ? list.indexOf(remembered) : -1;
  return at > 0 ? list.slice(at) : list;
}

// ---------- the engine ----------

type Engine = Pick<WebWorkerMLCEngine, 'chat' | 'interruptGenerate' | 'unload'>;

let engine: { engine: Engine; model: string; worker: Worker } | null = null;
let loading: { epoch: number; promise: Promise<void> } | null = null;
let pendingWorker: Worker | null = null;
let cancelLoad: (() => void) | null = null;
let epoch = 0; // bumped when the model is turned off or removed: a load in progress then stops

class Cancelled extends Error {}

/** Answers in progress stop with an error when the model is turned off under them. */
const stopAnswers = new Set<() => void>();

function unload() {
  epoch++;
  for (const stop of [...stopAnswers]) stop();
  cancelLoad?.();
  cancelLoad = null;
  pendingWorker?.terminate();
  pendingWorker = null;
  const current = engine;
  engine = null;
  if (current) {
    current.engine.interruptGenerate();
    void current.engine.unload().catch(() => undefined).finally(() => current.worker.terminate());
  }
  if (state.kind !== 'unsupported') setState({ kind: 'off' });
}

function progressText(report: InitProgressReport, percent: number): string {
  if (report.text.startsWith('Fetching')) return `Downloading the model: ${percent}%`;
  if (report.text.startsWith('Loading model from cache')) return `Loading the model from this browser: ${percent}%`;
  if (report.text.startsWith('Loading GPU shader')) return `Preparing the model on this device: ${percent}%`;
  if (report.text.startsWith('Finish loading')) return 'Almost ready…';
  return 'Getting the model ready…';
}

async function createEngine(model: string, mine: number): Promise<{ engine: Engine; worker: Worker }> {
  const webllm = await import('./localModel/webllm');
  if (mine !== epoch) throw new Cancelled();
  const worker = new Worker(new URL('./localModel/localModelWorker.ts', import.meta.url), { type: 'module', name: 'carevault-local-model' });
  pendingWorker = worker;
  const cancelled = new Promise<never>((_, reject) => {
    cancelLoad = () => reject(new Cancelled());
  });
  try {
    const created = await Promise.race([
      webllm.CreateWebWorkerMLCEngine(worker, model, {
        initProgressCallback: (report) => {
          if (mine !== epoch) return;
          const progress = Math.max(0, Math.min(1, report.progress));
          setState({ kind: 'downloading', progress, text: progressText(report, Math.round(progress * 100)) });
        },
      }),
      cancelled,
    ]);
    return { engine: created, worker };
  } catch (error) {
    worker.terminate();
    throw error;
  } finally {
    if (pendingWorker === worker) pendingWorker = null;
    cancelLoad = null;
  }
}

/** A dropped connection is not a reason to try a smaller model: the user tries again instead. */
function isNetworkError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /failed to fetch|networkerror|network error|load failed|err_internet|err_network/i.test(message);
}

function describe(error: unknown, network: boolean): string {
  if (network) return 'The download stopped. Check the internet connection and try again; what was downloaded is kept.';
  const message = error instanceof Error ? error.message : String(error);
  if (/quota|storage/i.test(message)) return 'This browser has no room left for the model. Free some space on the device and try again.';
  return 'The model could not run on this device. Its graphics processor may not have enough memory.';
}

/**
 * Loads the model, downloading it the first time (the browser keeps it). Tries the 1.5B model, then
 * the 0.5B one. Only after the user opted in. Resolves once it is ready, or when it was turned off
 * meanwhile; rejects when it cannot run here (the state says why).
 */
export function loadLocalModel(): Promise<void> {
  if (engine) return Promise.resolve();
  if (loading?.epoch === epoch) return loading.promise;
  const mine = epoch;
  const promise = load(mine).finally(() => {
    if (loading?.epoch === mine) loading = null;
  });
  loading = { epoch: mine, promise };
  return promise;
}

async function load(mine: number): Promise<void> {
  if (!localModelEnabled()) throw new Error('Answering on this device is off. Turn it on in Settings first.');
  const gpu = await probeGpu();
  if (mine !== epoch) return;
  if (!gpu.ok) {
    setState({ kind: 'unsupported', reason: gpu.reason });
    throw new Error(gpu.reason);
  }
  const candidates = modelCandidates(gpu.f16, storage()?.getItem(MODEL_KEY) ?? null);
  for (const [i, model] of candidates.entries()) {
    setState({ kind: 'downloading', progress: 0, text: 'Getting the model ready…' });
    try {
      const created = await createEngine(model, mine);
      if (mine !== epoch) {
        void created.engine.unload().catch(() => undefined).finally(() => created.worker.terminate());
        return;
      }
      engine = { ...created, model };
      storage()?.setItem(MODEL_KEY, model);
      setState({ kind: 'ready', model });
      return;
    } catch (error) {
      if (error instanceof Cancelled || mine !== epoch) return;
      const network = isNetworkError(error);
      if (network || i === candidates.length - 1) {
        const message = describe(error, network);
        setState({ kind: 'error', message });
        throw new Error(message, { cause: error });
      }
      // Too big for this device: free its space before the smaller one downloads.
      await deleteFromCache([model]);
      if (mine !== epoch) return;
    }
  }
}

async function deleteFromCache(models: readonly string[]) {
  try {
    const webllm = await import('./localModel/webllm');
    for (const model of models) await webllm.deleteModelAllInfoInCache(model).catch(() => undefined);
  } catch {
    // The sweep in removeLocalModel still clears what is left.
  }
}

/** Whether a model is kept in this browser (to offer removing it). Loads nothing. */
export async function localModelDownloaded(): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const names = await caches.keys();
    for (const name of names.filter((n) => n.startsWith('webllm/'))) {
      if ((await (await caches.open(name)).keys()).length > 0) return true;
    }
  } catch {
    // No Cache API here.
  }
  return false;
}

/** Turns the model off and deletes everything it downloaded from this browser. */
export async function removeLocalModel(): Promise<void> {
  setLocalModelEnabled(false);
  storage()?.removeItem(MODEL_KEY);
  await deleteFromCache(Object.values(LOCAL_MODELS));
  // WebLLM keeps its files in caches named "webllm/model", "webllm/config" and "webllm/wasm"; the
  // app's service worker keeps WebLLM's own code in "carevault-local-model" (vite.config.ts).
  if (typeof caches !== 'undefined') {
    try {
      for (const name of await caches.keys()) if (name.startsWith('webllm/') || name === 'carevault-local-model') await caches.delete(name);
    } catch {
      // No Cache API here.
    }
  }
}

// ---------- answering ----------

let queue: Promise<unknown> = Promise.resolve();

const abortError = () => new DOMException('The question was stopped.', 'AbortError');

/**
 * Answers one record question on this device, with the same instruction and JSON answer as the
 * server's Ask. Loads the model first if needed. Records are kept in the order given until about
 * 9,000 characters (the model's reading limit). One question at a time; the signal stops it.
 */
/** history: earlier turns of the conversation, masked by the caller (ask-followups). */
export function answerLocally(question: string, records: LocalRecord[], signal?: AbortSignal, history?: readonly HistoryTurn[]): Promise<LocalAnswer> {
  const run = queue.then(() => answer(question, records, signal, history));
  queue = run.catch(() => undefined);
  return run;
}

async function answer(question: string, records: LocalRecord[], signal?: AbortSignal, history?: readonly HistoryTurn[]): Promise<LocalAnswer> {
  const started = performance.now();
  if (signal?.aborted) throw abortError();
  if (!localModelEnabled()) throw new Error('Answering on this device is off. Turn it on in Settings first.');
  // The earlier turns take part of the room the records would have: the model reads 4,096 tokens.
  const turns = fitHistory(history);
  const fitted = fitRecords(records, LOCAL_RECORDS_BUDGET - historyCost(turns));
  if (!question.trim()) throw new Error('Type a question first.');
  if (fitted.length === 0) throw new Error('There are no records to answer from.');
  await loadLocalModel();
  const current = engine;
  if (!current) throw new Error('The model on this device is not ready.');
  if (signal?.aborted) throw abortError();

  const stop = () => current.engine.interruptGenerate();
  signal?.addEventListener('abort', stop, { once: true });
  let turnedOff = () => {};
  const off = new Promise<never>((_, reject) => {
    turnedOff = () => reject(new Error('Answering on this device was turned off.'));
  });
  stopAnswers.add(turnedOff);
  try {
    const reply = await Promise.race([off, current.engine.chat.completions.create({
      messages: [
        { role: 'system', content: ASK_INSTRUCTION },
        { role: 'user', content: askPrompt(question.slice(0, LOCAL_QUESTION_MAX), fitted, turns) },
      ],
      temperature: 0,
      max_tokens: MAX_TOKENS,
      // Constrained decoding: the reply can only be JSON of this shape, triage first.
      response_format: { type: 'json_object', schema: JSON.stringify(ASK_SCHEMA) },
      stream: false,
    })]);
    if (signal?.aborted || reply.choices[0]?.finish_reason === 'abort') throw abortError();
    const parsed = parseLocalAnswer(reply.choices[0]?.message.content ?? '', fitted.map((r) => r.id));
    return { ...parsed, model: current.model, ms: Math.round(performance.now() - started) };
  } finally {
    signal?.removeEventListener('abort', stop);
    stopAnswers.delete(turnedOff);
  }
}

/** For tests: forget the engine, the probe and the state. */
export function resetLocalModelForTests(): void {
  unload();
  probe = null;
  queue = Promise.resolve();
  state = hasWebGpuApi() ? { kind: 'off' } : { kind: 'unsupported', reason: NO_WEBGPU };
}
