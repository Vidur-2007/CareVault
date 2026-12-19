// The same offline product reference used by the pack reader. Never prefill a regimen.
import type { RoutineMedicineInput } from '../contract/types';
import { searchProducts } from '../core/drugref/lookup';

export type PackMatch = Pick<RoutineMedicineInput, 'productName' | 'form' | 'ingredients'>;

export function findPacks(query: string): PackMatch[] {
  return searchProducts(query).slice(0, 5).map(({ productName, form, ingredients }) => ({ productName, form, ingredients }));
}
