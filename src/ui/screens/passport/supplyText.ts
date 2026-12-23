import type { SupplyEstimate } from '../../../contract/doses';
import { formatDate } from '../../lib/format';

/** 'About 12 left today · the last one around 26 Nov 2026', or what is not known. */
export function supplyText(e: SupplyEstimate): string {
  if (e.leftToday === null || e.runsOutOn === null) return e.basis;
  return `About ${e.leftToday} left today · the last one around ${formatDate(e.runsOutOn)}`;
}
