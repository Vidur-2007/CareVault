// Settings › Display: the text size, kept in this browser (localStorage). Every text size in the
// app (except the chart labels and the logo) is a multiple of --text-scale (src/ui/styles/index.css), which the root's data-text-size sets.
// Only text grows: spacing and the page layout stay as they are.

export type TextSize = 'standard' | 'large' | 'larger';

export const TEXT_SIZES: readonly TextSize[] = ['standard', 'large', 'larger'];
export const TEXT_SIZE_LABEL: Record<TextSize, string> = { standard: 'Standard', large: 'Large', larger: 'Larger' };
/** Kept in step with the --text-scale rules in index.css. */
export const TEXT_SCALE: Record<TextSize, number> = { standard: 1, large: 1.15, larger: 1.3 };
export const TEXT_SIZE_KEY = 'cv.textSize';

export function loadTextSize(storage: Storage | undefined = globalThis.localStorage): TextSize {
  try {
    const raw = storage?.getItem(TEXT_SIZE_KEY);
    return TEXT_SIZES.includes(raw as TextSize) ? (raw as TextSize) : 'standard';
  } catch {
    return 'standard';
  }
}

export function applyTextSize(size: TextSize, root: HTMLElement = document.documentElement) {
  if (size === 'standard') delete root.dataset.textSize;
  else root.dataset.textSize = size;
}

export function saveTextSize(size: TextSize, storage: Storage | undefined = globalThis.localStorage) {
  try {
    if (size === 'standard') storage?.removeItem(TEXT_SIZE_KEY);
    else storage?.setItem(TEXT_SIZE_KEY, size);
  } catch {
    // Private browsing may refuse storage; the size still applies until the page is closed.
  }
  applyTextSize(size);
}
