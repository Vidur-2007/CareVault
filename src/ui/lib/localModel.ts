// The on-device model (Qwen in the browser, on WebGPU). Placeholder with the engine's API only:
// it never loads a model, so Ask treats it as off (or unsupported without WebGPU). The real engine
// replaces this file.

export type LocalModelState =
  | { kind: 'unsupported'; reason: string }
  | { kind: 'off' }
  | { kind: 'downloading'; progress: number; text: string }
  | { kind: 'ready'; model: string }
  | { kind: 'error'; message: string };

export interface LocalRecord { id: string; text: string }
export interface LocalAnswer { answer: string; usedRecordIds: string[]; model: string; ms: number }

const hasGpu = () => typeof navigator !== 'undefined' && 'gpu' in navigator;
const OFF: LocalModelState = { kind: 'off' };
const UNSUPPORTED: LocalModelState = { kind: 'unsupported', reason: 'This browser cannot run the on-device model (no WebGPU).' };

export async function webGpuAvailable(): Promise<boolean> {
  return hasGpu();
}

export function localModelEnabled(): boolean {
  return false;
}

/** The model's files are already in this browser, so loading it takes seconds, not a download. */
export function localModelDownloaded(): boolean {
  return false;
}

export function setLocalModelEnabled(on: boolean): void {
  void on;
}

export function getLocalModelState(): LocalModelState {
  return hasGpu() ? OFF : UNSUPPORTED;
}

export function subscribeLocalModel(listener: (s: LocalModelState) => void): () => void {
  void listener;
  return () => {};
}

export async function loadLocalModel(): Promise<void> {
  throw new Error('The on-device model is not available.');
}

export async function answerLocally(question: string, records: LocalRecord[], signal?: AbortSignal): Promise<LocalAnswer> {
  void question;
  void records;
  void signal;
  throw new Error('The on-device model is not available.');
}

export async function removeLocalModel(): Promise<void> {}
