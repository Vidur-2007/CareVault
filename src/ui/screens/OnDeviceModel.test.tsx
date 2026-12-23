// Settings › Answer on this device, with WebLLM mocked: no model is downloaded.
import '../test/configureTesting';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const web = vi.hoisted(() => ({
  engine: { chat: { completions: { create: vi.fn() } }, interruptGenerate: vi.fn(), unload: vi.fn(async () => {}) },
  create: vi.fn(),
  remove: vi.fn<(model: string) => Promise<void>>(async () => {}),
}));

vi.mock('@mlc-ai/web-llm', () => ({
  CreateWebWorkerMLCEngine: (...args: unknown[]) => web.create(...args),
  deleteModelAllInfoInCache: (model: string) => web.remove(model),
}));

class FakeWorker {
  terminate = vi.fn();
}

function setGpu(gpu: unknown) {
  if (gpu === null) Reflect.deleteProperty(navigator, 'gpu');
  else Object.defineProperty(navigator, 'gpu', { value: gpu, configurable: true });
}

async function renderSection(gpu: unknown) {
  setGpu(gpu);
  vi.resetModules();
  const { OnDeviceModelSection } = await import('./settings/OnDeviceModelSection');
  render(<OnDeviceModelSection />);
}

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
  web.create.mockReset();
  web.remove.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  setGpu(null);
});

describe('Settings › Answer on this device', () => {
  it('explains the download before anything is downloaded', async () => {
    await renderSection({ requestAdapter: async () => ({ features: new Set(['shader-f16']) }) });
    expect(screen.getByRole('heading', { name: 'Answer on this device' })).toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'Answer on this device' });
    expect(section).toHaveTextContent('About 1 GB is downloaded once, from Hugging Face, and kept in this browser.');
    expect(section).toHaveTextContent('a current Chrome or Edge on a laptop');
    expect(section).toHaveTextContent('Phones and older laptops may be slow or unable to run it.');
    expect(section).toHaveTextContent('the question and the records never leave this device');
    expect(section).toHaveTextContent('The first load takes a few minutes.');
    expect(screen.getByRole('checkbox', { name: 'Answer record questions on this device' })).not.toBeChecked();
    expect(screen.queryByRole('button', { name: 'Remove the downloaded model' })).not.toBeInTheDocument();
    expect(web.create).not.toHaveBeenCalled();
  });

  it('says so in a browser without WebGPU, with nothing to turn on', async () => {
    await renderSection(null);
    expect(screen.getByText('This browser cannot answer on this device.')).toBeInTheDocument();
    expect(screen.getByText(/This browser has no WebGPU\. Use a current Chrome or Edge/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('says so when WebGPU finds no graphics processor', async () => {
    await renderSection({ requestAdapter: async () => null });
    expect(await screen.findByText('This browser cannot answer on this device.')).toBeInTheDocument();
    expect(screen.getByText(/found no graphics processor/)).toBeInTheDocument();
  });

  it('turns on, shows the download, is ready, and removes the model', async () => {
    let finish: (engine: unknown) => void = () => {};
    let progress: (r: unknown) => void = () => {};
    web.create.mockImplementation((_w: unknown, _model: string, config: { initProgressCallback: (r: unknown) => void }) => {
      progress = config.initProgressCallback;
      return new Promise((resolve) => (finish = resolve));
    });
    await renderSection({ requestAdapter: async () => ({ features: new Set(['shader-f16']) }) });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Answer record questions on this device' }));
    expect(localStorage.getItem('cv.localModel')).toBe('1');
    await waitFor(() => expect(web.create).toHaveBeenCalledWith(expect.any(FakeWorker), 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', expect.anything()));

    progress({ progress: 0.42, timeElapsed: 3, text: 'Fetching param cache[5/20]: 400MB fetched. 42% completed' });
    expect(await screen.findByText('Downloading the model: 42%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Getting the model ready' })).toHaveAttribute('aria-valuenow', '42');

    finish(web.engine);
    expect(await screen.findByText('Ready: Qwen2.5 1.5B answers on this device.')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Remove the downloaded model' }));
    expect(await screen.findByText(/The model was removed from this browser/)).toBeInTheDocument();
    expect(web.remove).toHaveBeenCalledWith('Qwen2.5-1.5B-Instruct-q4f16_1-MLC');
    expect(web.engine.unload).toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'Answer record questions on this device' })).not.toBeChecked();
    expect(localStorage.getItem('cv.localModel')).toBeNull();
    expect(screen.queryByText(/^Ready:/)).not.toBeInTheDocument();
  });

  it('shows an error with a way to try again', async () => {
    web.create.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(web.engine);
    await renderSection({ requestAdapter: async () => ({ features: new Set(['shader-f16']) }) });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Answer record questions on this device' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The download stopped.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Ready: Qwen2.5 1.5B answers on this device.')).toBeInTheDocument();
  });

  it('when on but not loaded yet, offers to load it now', async () => {
    localStorage.setItem('cv.localModel', '1');
    web.create.mockResolvedValue(web.engine);
    await renderSection({ requestAdapter: async () => ({ features: new Set(['shader-f16']) }) });
    expect(screen.getByRole('checkbox', { name: 'Answer record questions on this device' })).toBeChecked();
    expect(screen.getByText('On. The model loads when a question is asked.')).toBeInTheDocument();
    expect(web.create).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Load it now' }));
    expect(await screen.findByText('Ready: Qwen2.5 1.5B answers on this device.')).toBeInTheDocument();
  });
});
