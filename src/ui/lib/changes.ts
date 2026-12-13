// Recent changes on the passport (overview 9.6). The kind is shown as a pill, so a text that starts
// with the same words ("Reported taking Dolo 650") drops them: the pill says them, the text is "Dolo 650".
import type { Passport } from '../../contract/types';
import { formatDate } from './format';

type Change = Passport['recentChanges'][number];

export const CHANGE_LABEL: Record<Change['kind'], string> = {
  started: 'Reported taking', changed: 'Changed', stopped: 'Stopped', not_started: 'Not started',
};

export function changeText(c: Pick<Change, 'kind' | 'text'>): string {
  // Passports saved before "Reported taking" say "Started Dolo 650": that word is dropped too.
  const labels = c.kind === 'started' ? [CHANGE_LABEL.started, 'Started'] : [CHANGE_LABEL[c.kind]];
  const label = labels.find((l) => c.text.startsWith(`${l} `));
  return (label ? c.text.slice(label.length + 1).trim() : '') || c.text;
}

/** "Reported on 9 Dec 2026 · prescription dated 13 Nov 2026": the day it was said is not the day it was prescribed. */
export const changeDates = (c: Pick<Change, 'on' | 'prescribedOn'>): string =>
  [`Reported on ${formatDate(c.on)}`, c.prescribedOn ? `prescription dated ${formatDate(c.prescribedOn)}` : null].filter(Boolean).join(' · ');

/** "Aspirin · strength unclear", and where it is written. */
export const unresolvedText = (u: Pick<NonNullable<Passport['unresolved']>[number], 'label' | 'reason'>) => `${u.label} · ${u.reason}`;
export const unresolvedSource = (u: Pick<NonNullable<Passport['unresolved']>[number], 'documentTitle' | 'documentDate'>) =>
  `${u.documentTitle}, ${u.documentDate ? formatDate(u.documentDate) : 'date not known'}`;
