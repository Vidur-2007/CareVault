// Medicines whose active ingredient is not known. They keep their printed name, are never counted
// in a total or a duplicate check, and every output says that overlap could not be checked.
import type { RoutineMedicine } from '../../../contract/types';
import { isKnownIngredient } from '../../drugref/lookup';
import { normalizeIngredientName } from '../../rules/normalize';

/**
 * No ingredient, or a brand name stored as if it were one by an earlier version of the reader.
 * An ingredient the user typed is always taken at their word.
 */
export function compositionUnknown(m: Pick<RoutineMedicine, 'ingredients' | 'productName' | 'source'>): boolean {
  if (m.ingredients.length === 0) return true;
  if (m.source !== 'from_prescription' && m.source !== 'from_pack') return false;
  return m.ingredients.length === 1 && readAsBrand(m.ingredients[0].name, m.productName);
}

/** A name the reference does not know, taken from the start of the product name. */
export function readAsBrand(ingredient: string, productName: string): boolean {
  const name = normalizeIngredientName(ingredient);
  // Nothing readable is not a brand: it stays a value to check.
  return name !== '' && !isKnownIngredient(ingredient) && normalizeIngredientName(productName).startsWith(name);
}
