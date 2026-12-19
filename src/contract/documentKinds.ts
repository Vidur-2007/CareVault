// Which kinds of record carry a list of medicines that can be saved, checked and compared with the
// current medicine list: a prescription, and the medicines on discharge of a discharge summary.
import type { DocumentKind } from './types';

export const holdsMedicines = (kind: DocumentKind): boolean => kind === 'prescription' || kind === 'discharge_summary';
