// Possible conflicts (/passport/conflicts): where two sources say different things about the same
// medicine, test or report. Both sources are shown and linked; the user decides. "Looked at" is
// remembered on this device only and never changes the records.
import { ArrowLeft, Check, CircleCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { ErrorPanel } from '../components/ErrorPanel';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { CHECKED_RULES, findConflicts, seenKey, type Conflict } from './insights/conflicts';

function loadSeen(profileId: string): string[] {
  try {
    const raw = localStorage.getItem(seenKey(profileId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveSeen(profileId: string, ids: string[]) {
  try {
    localStorage.setItem(seenKey(profileId), JSON.stringify(ids));
  } catch {
    // Remembered for this visit only.
  }
}


export function ConflictsScreen() {
  useDocumentTitle('Possible conflicts');
  const { profile, prescribers } = useProfile();
  const pid = profile!.id;
  const routine = useServiceQuery((s) => s.routine.list(pid), [pid]);
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const labs = useServiceQuery((s) => s.labs.list(pid), [pid]);
  const rxIds = (documents.data ?? []).filter((d) => d.kind === 'prescription').map((d) => d.id);
  const lines = useServiceQuery(
    async (s) => Object.fromEntries(await Promise.all(rxIds.map(async (id) => [id, await s.prescriptions.lines(id)] as const))),
    [pid, rxIds.join(',')],
    { enabled: documents.data !== undefined },
  );
  const [seen, setSeen] = useState<string[]>(() => loadSeen(pid));
  const mark = (id: string, on: boolean) => {
    const next = on ? [...new Set([...seen, id])] : seen.filter((x) => x !== id);
    setSeen(next);
    saveSeen(pid, next);
  };

  const loading = routine.loading || documents.loading || labs.loading || lines.loading;
  const error = routine.error ?? documents.error ?? labs.error ?? lines.error;
  const conflicts = loading || error ? [] : findConflicts({
    routine: routine.data ?? [], documents: documents.data ?? [], lines: lines.data ?? {}, labs: labs.data ?? [], prescribers,
  });
  const open = conflicts.filter((c) => !seen.includes(c.id));
  const lookedAt = conflicts.filter((c) => seen.includes(c.id));

  return (
    <div className="page-gutter py-6 md:py-12">
      <Link to="/passport" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Passport
      </Link>
      <h1 className="mt-2 text-page-sm md:text-page">Possible conflicts</h1>
      <p className="mt-3 max-w-2xl text-ink-2">
        Places where two sources say different things. CareVault shows both and does not choose: check the originals, and ask the
        pharmacist or the prescriber when in doubt.
      </p>

      <div className="mt-8 flex max-w-3xl flex-col gap-4">
        {loading ? <SkeletonList count={2} label="Checking the records" /> : error ? (
          <ErrorPanel title="The records could not be checked" message={error.message} onRetry={() => { routine.reload(); documents.reload(); labs.reload(); }} />
        ) : conflicts.length === 0 ? (
          <EmptyState level={2} icon={<CircleCheck aria-hidden />} title="No possible conflicts found">
            <p>Checked for:</p>
            <ul className="mt-1 list-disc pl-5 text-left">{CHECKED_RULES.map((r) => <li key={r}>{r}</li>)}</ul>
          </EmptyState>
        ) : (
          <>
            {open.length === 0 && <p className="text-ink-2">Every possible conflict has been looked at.</p>}
            <ul aria-label="To look at" className="flex flex-col gap-4">
              {open.map((c) => <li key={c.id}><ConflictCard conflict={c} onMark={() => mark(c.id, true)} /></li>)}
            </ul>
            {lookedAt.length > 0 && (
              <section aria-labelledby="looked-at-title" className="mt-4">
                <h2 id="looked-at-title" className="font-sans text-card-sm font-semibold">Looked at</h2>
                <ul aria-label="Looked at" className="mt-3 flex flex-col gap-2">
                  {lookedAt.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-panel bg-surface-muted px-4 py-2">
                      <span className="text-ink-2">{c.title}</span>
                      <Button size="sm" variant="quiet" icon={<Undo2 aria-hidden className="size-4" />} aria-label={`Show again: ${c.title}`} onClick={() => mark(c.id, false)}>Show again</Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ConflictCard({ conflict: c, onMark }: { conflict: Conflict; onMark: () => void }) {
  return (
    <Card as="article" aria-labelledby={`conflict-${c.id}`}>
      <h2 id={`conflict-${c.id}`} className="font-sans text-card-sm font-semibold">{c.title}</h2>
      <p className="mt-1 text-ink-2">{c.detail}</p>
      <ul aria-label="Sources" className="mt-3 flex flex-col gap-1">
        {c.sources.map((s) => (
          <li key={s.to + s.label}><Link to={s.to} className="inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">{s.label}</Link></li>
        ))}
      </ul>
      <Button size="sm" variant="secondary" className="mt-3" icon={<Check aria-hidden className="size-4" />} aria-label={`Looked at: ${c.title}`} onClick={onMark}>Looked at</Button>
    </Card>
  );
}
