// The on-device model with WebLLM mocked: no model, no WebGPU, no download.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalModelState } from './localModel';

const web = vi.hoisted(() => {
  const engine = {
    chat: { completions: { create: vi.fn() } },
    interruptGenerate: vi.fn(),
    unload: vi.fn(async () => {}),
  };
  return {
    engine,
    create: vi.fn(),
    remove: vi.fn<(model: string) => Promise<void>>(async () => {}),
  };
});

vi.mock('@mlc-ai/web-llm', () => ({
  CreateWebWorkerMLCEngine: (...args: unknown[]) => web.create(...args),
  deleteModelAllInfoInCache: (model: string) => web.remove(model),
}));

type Module = typeof import('./localModel');

class FakeWorker {
  static made: FakeWorker[] = [];
  terminate = vi.fn();
  constructor() {
    FakeWorker.made.push(this);
  }
}

function setGpu(gpu: unknown) {
  if (gpu === null) Reflect.deleteProperty(navigator, 'gpu');
  else Object.defineProperty(navigator, 'gpu', { value: gpu, configurable: true });
}

const gpuWith = (features: string[]) => ({ requestAdapter: async () => ({ features: new Set(features) }) });

async function fresh(gpu: unknown = gpuWith(['shader-f16'])): Promise<Module> {
  setGpu(gpu);
  vi.resetModules();
  return import('./localModel');
}

function record(m: Module): LocalModelState[] {
  const seen: LocalModelState[] = [];
  m.subscribeLocalModel((s) => seen.push(s));
  return seen;
}

/** A load that reports progress once, then gives the engine. */
function loadsWith(progressText = 'Fetching param cache[1/20]: 100MB fetched. 50% completed') {
  web.create.mockImplementation(async (_worker: unknown, _model: string, config: { initProgressCallback: (r: unknown) => void }) => {
    config.initProgressCallback({ progress: 0.5, timeElapsed: 1, text: progressText });
    return web.engine;
  });
}

const reply = (content: string, finish = 'stop') => ({ choices: [{ message: { content }, finish_reason: finish }] });

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.made = [];
  localStorage.clear();
  web.create.mockReset();
  web.remove.mockClear();
  web.engine.chat.completions.create.mockReset();
  web.engine.interruptGenerate.mockReset();
  web.engine.unload.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  setGpu(null);
});

describe('opting in', () => {
  it('is off until the user turns it on, and is kept in this browser', async () => {
    const m = await fresh();
    expect(m.localModelEnabled()).toBe(false);
    m.setLocalModelEnabled(true);
    expect(localStorage.getItem('cv.localModel')).toBe('1');
    expect(m.localModelEnabled()).toBe(true);
    m.setLocalModelEnabled(false);
    expect(localStorage.getItem('cv.localModel')).toBeNull();
    expect(m.localModelEnabled()).toBe(false);
  });

  it('downloads nothing before the user opted in', async () => {
    const m = await fresh();
    await expect(m.loadLocalModel()).rejects.toThrow('Turn it on in Settings first');
    await expect(m.answerLocally('Dose?', [{ id: 'd1', text: 'x' }])).rejects.toThrow('Turn it on in Settings first');
    expect(web.create).not.toHaveBeenCalled();
    expect(FakeWorker.made).toHaveLength(0);
  });
});

describe('WebGPU', () => {
  it('is unsupported from the start in a browser without WebGPU', async () => {
    const m = await fresh(null); // no navigator.gpu
    expect(m.getLocalModelState()).toEqual({ kind: 'unsupported', reason: m.NO_WEBGPU });
    expect(await m.webGpuAvailable()).toBe(false);
  });

  it('is unsupported when no graphics processor can be used', async () => {
    const m = await fresh({ requestAdapter: async () => null });
    expect(m.getLocalModelState()).toEqual({ kind: 'off' });
    const seen = record(m);
    expect(await m.webGpuAvailable()).toBe(false);
    expect(seen).toEqual([{ kind: 'unsupported', reason: m.NO_ADAPTER }]);
    m.setLocalModelEnabled(true);
    await expect(m.loadLocalModel()).rejects.toThrow(m.NO_ADAPTER);
    expect(web.create).not.toHaveBeenCalled();
  });

  it('is available with an adapter', async () => {
    const m = await fresh();
    expect(await m.webGpuAvailable()).toBe(true);
    expect(m.getLocalModelState()).toEqual({ kind: 'off' });
  });
});

describe('choosing the model', () => {
  it('prefers the 1.5B, then the 0.5B; without 16-bit shaders only the 32-bit 0.5B', async () => {
    const { modelCandidates, LOCAL_MODELS } = await fresh();
    expect(modelCandidates(true, null)).toEqual([LOCAL_MODELS.large, LOCAL_MODELS.small]);
    expect(modelCandidates(true, LOCAL_MODELS.large)).toEqual([LOCAL_MODELS.large, LOCAL_MODELS.small]);
    expect(modelCandidates(true, LOCAL_MODELS.small)).toEqual([LOCAL_MODELS.small]);
    expect(modelCandidates(false, null)).toEqual([LOCAL_MODELS.smallF32]);
    expect(modelCandidates(false, LOCAL_MODELS.large)).toEqual([LOCAL_MODELS.smallF32]);
  });
});

describe('loading', () => {
  it('goes from off through downloading to ready, in a Web Worker', async () => {
    const m = await fresh();
    loadsWith();
    const seen = record(m);
    m.setLocalModelEnabled(true);
    await m.loadLocalModel();
    expect(seen).toEqual([
      { kind: 'downloading', progress: 0, text: 'Getting the model ready…' },
      { kind: 'downloading', progress: 0.5, text: 'Downloading the model: 50%' },
      { kind: 'ready', model: m.LOCAL_MODELS.large },
    ]);
    expect(web.create).toHaveBeenCalledTimes(1);
    expect(web.create.mock.calls[0][0]).toBe(FakeWorker.made[0]);
    expect(web.create.mock.calls[0][1]).toBe(m.LOCAL_MODELS.large);
    expect(localStorage.getItem('cv.localModel.model')).toBe(m.LOCAL_MODELS.large);
    // Loaded once: later calls do nothing.
    await m.loadLocalModel();
    expect(web.create).toHaveBeenCalledTimes(1);
  });

  it('says when it loads from this browser rather than downloading', async () => {
    const m = await fresh();
    loadsWith('Loading model from cache[3/20]: 300MB loaded. 15% completed');
    const seen = record(m);
    m.setLocalModelEnabled(true);
    await m.loadLocalModel();
    expect(seen[1]).toEqual({ kind: 'downloading', progress: 0.5, text: 'Loading the model from this browser: 50%' });
  });

  it('shares one load between callers', async () => {
    const m = await fresh();
    loadsWith();
    m.setLocalModelEnabled(true);
    await Promise.all([m.loadLocalModel(), m.loadLocalModel()]);
    expect(web.create).toHaveBeenCalledTimes(1);
  });

  it('falls back to the 0.5B when the 1.5B cannot run, and frees the 1.5B space', async () => {
    const m = await fresh();
    web.create
      .mockRejectedValueOnce(new Error('Cannot initialize runtime because of requested maxStorageBufferBindingSize exceeds limit'))
      .mockResolvedValueOnce(web.engine);
    m.setLocalModelEnabled(true);
    await m.loadLocalModel();
    expect(web.create.mock.calls.map((c) => c[1])).toEqual([m.LOCAL_MODELS.large, m.LOCAL_MODELS.small]);
    expect(web.remove).toHaveBeenCalledWith(m.LOCAL_MODELS.large);
    expect(FakeWorker.made[0].terminate).toHaveBeenCalled();
    expect(m.getLocalModelState()).toEqual({ kind: 'ready', model: m.LOCAL_MODELS.small });
  });

  it('uses the 32-bit 0.5B without shader-f16', async () => {
    const m = await fresh(gpuWith([]));
    web.create.mockResolvedValue(web.engine);
    m.setLocalModelEnabled(true);
    await m.loadLocalModel();
    expect(web.create.mock.calls.map((c) => c[1])).toEqual([m.LOCAL_MODELS.smallF32]);
  });

  it('does not try a smaller model when the connection dropped', async () => {
    const m = await fresh();
    web.create.mockRejectedValue(new TypeError('Failed to fetch'));
    m.setLocalModelEnabled(true);
    await expect(m.loadLocalModel()).rejects.toThrow('The download stopped');
    expect(web.create).toHaveBeenCalledTimes(1);
    expect(web.remove).not.toHaveBeenCalled();
    expect(m.getLocalModelState()).toMatchObject({ kind: 'error', message: expect.stringContaining('Check the internet connection') });
  });

  it('ends in an error when no model can run', async () => {
    const m = await fresh();
    web.create.mockRejectedValue(new Error('Device was lost'));
    m.setLocalModelEnabled(true);
    await expect(m.loadLocalModel()).rejects.toThrow('could not run on this device');
    expect(web.create).toHaveBeenCalledTimes(2);
    expect(m.getLocalModelState().kind).toBe('error');
  });

  it('stops a load in progress when turned off', async () => {
    const m = await fresh();
    web.create.mockImplementation(() => new Promise(() => {})); // never finishes by itself
    m.setLocalModelEnabled(true);
    const loading = m.loadLocalModel();
    await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(1));
    m.setLocalModelEnabled(false);
    await loading;
    expect(FakeWorker.made[0].terminate).toHaveBeenCalled();
    expect(m.getLocalModelState()).toEqual({ kind: 'off' });
  });

  it('unloads the engine when turned off', async () => {
    const m = await fresh();
    web.create.mockResolvedValue(web.engine);
    m.setLocalModelEnabled(true);
    await m.loadLocalModel();
    m.setLocalModelEnabled(false);
    expect(web.engine.unload).toHaveBeenCalled();
    expect(m.getLocalModelState()).toEqual({ kind: 'off' });
    await vi.waitFor(() => expect(FakeWorker.made[0].terminate).toHaveBeenCalled());
  });
});

describe('answering', () => {
  const records = [{ id: 'd1', text: 'Metformin 500 mg, one after breakfast. Dr Rao, 28 October 2026.' }, { id: 'd2', text: 'Blood test, normal.' }];

  async function ready() {
    const m = await fresh();
    web.create.mockResolvedValue(web.engine);
    m.setLocalModelEnabled(true);
    return m;
  }

  it('asks with the server instruction and JSON shape, and keeps only the ids given', async () => {
    const m = await ready();
    const { ASK_INSTRUCTION, ASK_SCHEMA, askPrompt } = await import('./localModel/ask');
    web.engine.chat.completions.create.mockResolvedValue(reply('{"answer":"One after breakfast, per Dr Rao on 28 October 2026.","usedRecordIds":["d1","d9"]}'));
    const result = await m.answerLocally('How do I take metformin?', records);
    expect(result).toEqual({ answer: 'One after breakfast, per Dr Rao on 28 October 2026.', usedRecordIds: ['d1'], model: m.LOCAL_MODELS.large, ms: expect.any(Number) });
    expect(result.ms).toBeGreaterThanOrEqual(0);
    expect(web.engine.chat.completions.create).toHaveBeenCalledWith({
      messages: [
        { role: 'system', content: ASK_INSTRUCTION },
        { role: 'user', content: askPrompt('How do I take metformin?', records) },
      ],
      temperature: 0,
      max_tokens: 360,
      response_format: { type: 'json_object', schema: JSON.stringify(ASK_SCHEMA) },
      stream: false,
    });
  });

  it('passes the model’s safety check on with its answer, and keeps a flagged reply that has no answer', async () => {
    const m = await ready();
    web.engine.chat.completions.create.mockResolvedValue(reply('{"triage":{"urgent":false,"forDoctor":true,"reason":"dose decision"},"answer":"One after breakfast.","usedRecordIds":["d1"]}'));
    expect(await m.answerLocally('How do I take metformin?', records)).toMatchObject({ answer: 'One after breakfast.', usedRecordIds: ['d1'], triage: { urgent: false, forDoctor: true, reason: 'dose decision' } });
    web.engine.chat.completions.create.mockResolvedValue(reply('{"triage":{"urgent":true,"forDoctor":false,"reason":"overdose or poisoning"},"answer":""}'));
    expect(await m.answerLocally('He took the whole strip', records)).toMatchObject({ answer: '', usedRecordIds: [], triage: { urgent: true, reason: 'overdose or poisoning' } });
  });

  it('throws a clear error for an unreadable reply', async () => {
    const m = await ready();
    web.engine.chat.completions.create.mockResolvedValue(reply('{"answer": "One after'));
    await expect(m.answerLocally('Dose?', records)).rejects.toThrow('could not read');
  });

  it('stops generating when the signal aborts', async () => {
    const m = await ready();
    let finish: (v: unknown) => void = () => {};
    web.engine.chat.completions.create.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    web.engine.interruptGenerate.mockImplementation(() => finish(reply('{"answer":"One', 'abort')));
    const controller = new AbortController();
    const asked = m.answerLocally('Dose?', records, controller.signal);
    await vi.waitFor(() => expect(web.engine.chat.completions.create).toHaveBeenCalled());
    controller.abort();
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
    expect(web.engine.interruptGenerate).toHaveBeenCalled();
  });

  it('does nothing for a signal already aborted', async () => {
    const m = await ready();
    const controller = new AbortController();
    controller.abort();
    await expect(m.answerLocally('Dose?', records, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(web.create).not.toHaveBeenCalled();
  });

  it('answers one question at a time', async () => {
    const m = await ready();
    let active = 0;
    let most = 0;
    web.engine.chat.completions.create.mockImplementation(async () => {
      most = Math.max(most, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return reply('{"answer":"Yes.","usedRecordIds":[]}');
    });
    await Promise.all([m.answerLocally('A?', records), m.answerLocally('B?', records)]);
    expect(most).toBe(1);
  });

  it('fails an answer in progress when turned off', async () => {
    const m = await ready();
    web.engine.chat.completions.create.mockImplementation(() => new Promise(() => {}));
    const asked = m.answerLocally('Dose?', records);
    await vi.waitFor(() => expect(web.engine.chat.completions.create).toHaveBeenCalled());
    m.setLocalModelEnabled(false);
    await expect(asked).rejects.toThrow('turned off');
  });

  it('needs a question and records', async () => {
    const m = await ready();
    await expect(m.answerLocally('  ', records)).rejects.toThrow('Type a question');
    await expect(m.answerLocally('Dose?', [])).rejects.toThrow('no records');
  });
});

describe('removing the model', () => {
  it('turns it off and deletes every downloaded file from this browser', async () => {
    const m = await fresh();
    const deleted: string[] = [];
    vi.stubGlobal('caches', {
      keys: async () => ['webllm/model', 'webllm/config', 'webllm/wasm', 'carevault-ocr', 'carevault-local-model', 'workbox-precache-v2'],
      delete: async (name: string) => deleted.push(name),
    });
    web.create.mockResolvedValue(web.engine);
    m.setLocalModelEnabled(true);
    await m.loadLocalModel();
    await m.removeLocalModel();
    expect(m.localModelEnabled()).toBe(false);
    expect(localStorage.getItem('cv.localModel.model')).toBeNull();
    expect(web.remove.mock.calls.map((c) => c[0]).sort()).toEqual(Object.values(m.LOCAL_MODELS).sort());
    expect(deleted).toEqual(['webllm/model', 'webllm/config', 'webllm/wasm', 'carevault-local-model']);
    expect(m.getLocalModelState()).toEqual({ kind: 'off' });
  });

  it('knows whether a model is kept in this browser', async () => {
    const m = await fresh();
    expect(await m.localModelDownloaded()).toBe(false); // no Cache API in jsdom
    vi.stubGlobal('caches', {
      keys: async () => ['carevault-ocr', 'webllm/model'],
      open: async (name: string) => ({ keys: async () => (name === 'webllm/model' ? ['shard'] : []) }),
    });
    expect(await m.localModelDownloaded()).toBe(true);
  });
});
