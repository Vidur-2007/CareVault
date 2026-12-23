// "Don't show again" for the "what the cloud sees" preview, one choice for each destination
// (records to the private model, a question to Gemini), kept in this browser's localStorage.
// Only the choice is kept: never the question or what was sent. Until it is ticked on a preview
// that was shown, every question that leaves the device waits for Send.
export type PreviewTo = 'records' | 'general';

export const PREVIEW_KEYS: Record<PreviewTo, string> = {
  records: 'cv.ask.previewSkip.records',
  general: 'cv.ask.previewSkip.general',
};

export function previewSkipped(to: PreviewTo): boolean {
  try {
    return globalThis.localStorage?.getItem(PREVIEW_KEYS[to]) === '1';
  } catch {
    return false;
  }
}

export function skipPreview(to: PreviewTo, skip: boolean): void {
  try {
    if (skip) globalThis.localStorage?.setItem(PREVIEW_KEYS[to], '1');
    else globalThis.localStorage?.removeItem(PREVIEW_KEYS[to]);
  } catch {
    // Storage unavailable: the preview is shown again next time.
  }
}
