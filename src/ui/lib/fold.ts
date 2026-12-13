// Opening the folds (components/Fold.tsx) around an element, so a link to it shows it.

/** Opens the folds around an element, so a link to it shows it. Returns the element. */
export function openFoldFor(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  for (let d = el?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
  return el;
}
