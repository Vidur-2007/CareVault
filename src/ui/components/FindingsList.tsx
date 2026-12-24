// The safety findings of a passport (contract/safetyFindings.ts), as every passport-shaped output
// shows them: the passport, print, saved snapshots, the shared page, the visit brief, the
// second-opinion package and the handover note. Allergy conflicts first; each caution with its
// published source; always followed by the line that most interactions are not checked.
import { TriangleAlert } from 'lucide-react';
import { INTERACTIONS_NOT_CHECKED } from '../../contract/medicineSafety';
import type { PassportFinding } from '../../contract/types';
import { cx } from '../lib/cx';

const KIND_LABEL: Record<PassportFinding['kind'], string> = {
  allergy: 'Allergy',
  duplicate: 'Same ingredient',
  caution: 'Caution',
  not_checked: 'Not checked',
  flag: '',
};

/** sourceLinks: false in frozen passports (print, snapshots, the shared page), which link to nothing. */
export function FindingsList({ findings, label = 'Safety findings', className, sourceLinks = true }: {
  findings: readonly PassportFinding[]; label?: string; className?: string; sourceLinks?: boolean;
}) {
  return (
    <div className={cx('flex flex-col gap-2', className)}>
      {findings.length === 0 ? (
        <p className="text-ink">No medicine matches a recorded allergy, no ingredient is in two medicines, and none of the cautions CareVault checks applies.</p>
      ) : (
        <ul aria-label={label} className="flex flex-col gap-3">
          {findings.map((f, i) => (
            <li key={`${f.kind}-${i}-${f.title}`} className="break-inside-avoid">
              <p className={cx('flex items-start gap-2 font-semibold', f.kind === 'allergy' ? 'text-red-ink' : 'text-ink')}>
                {f.kind === 'allergy' && <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 print:hidden" />}
                <span>
                  {KIND_LABEL[f.kind] && <span>{KIND_LABEL[f.kind]}: </span>}
                  {f.kind === 'not_checked' ? f.body : f.title}
                </span>
              </p>
              {f.body && f.kind !== 'not_checked' && <p className="mt-0.5 text-ink-2">{f.body}</p>}
              {f.source && (
                <p className="mt-0.5 text-secondary text-ink-3">
                  Source:{' '}
                  {sourceLinks ? (
                    <a href={f.source.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal underline underline-offset-4 print:text-ink print:no-underline">
                      {f.source.name}
                    </a>
                  ) : <span className="font-semibold">{f.source.name}</span>}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-secondary text-ink-3">{INTERACTIONS_NOT_CHECKED}</p>
    </div>
  );
}
