// Possible conflicts (/passport/conflicts): first every safety finding Home shows (a medicine under a
// recorded allergy, the same ingredient in two medicines with its daily total), then where two sources
// say different things about the same medicine, test or report, and what is not checked at all. Both sources are shown and linked; the user decides. "Looked at" is
// remembered on this device only and never changes the records.
import { ArrowLeft, Check, CircleCheck, TriangleAlert, Undo2 } from 'lucide-react';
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
import type { AttentionItem, IngredientTotal, RoutineMedicine } from '../../contract/types';
import { formatNumber } from '../lib/format';
import { DUPLICATE_SENTENCE } from './passport/passportText';
import { INTERACTIONS_NOT_CHECKED } from '../../contract/medicineSafety';
import { CHECKED_RULES, findConflicts, NOT_CHECKED, seenKey, type Conflict } from './insights/conflicts';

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
  const totals = useServiceQuery((s) => s.routine.ingredientTotals(pid), [pid]);
  const attention = useServiceQuery((s) => s.attention.list(pid), [pid]);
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

  const loading = routine.loading || documents.loading || labs.loading || lines.loading || totals.loading || attention.loading;
  const error = routine.error ?? documents.error ?? labs.error ?? lines.error ?? totals.error ?? attention.error;
  const allergyFindings = (attention.data ?? []).filter((a) => a.kind === 'allergy_match');
  const cautions = (attention.data ?? []).filter((a) => a.kind === 'medicine_caution');
  const unknown = (routine.data ?? []).filter((m) => (m.status === 'taking' || m.status === 'uncertain') && m.ingredients.length === 0);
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
        Safety findings from the medicine list, then places where two sources say different things. CareVault shows both and does
        not choose: check the originals, and ask the pharmacist or the prescriber when in doubt.
      </p>

      <div className="mt-8 flex max-w-3xl flex-col gap-4">
        {loading ? <SkeletonList count={2} label="Checking the records" /> : error ? (
          <ErrorPanel title="The records could not be checked" message={error.message} onRetry={() => { routine.reload(); documents.reload(); labs.reload(); totals.reload(); attention.reload(); }} />
        ) : (
          <SafetyFindings allergies={allergyFindings} totals={totals.data ?? []} cautions={cautions} names={new Map((routine.data ?? []).map((m) => [m.id, m.productName]))} />
        )}
        {!loading && !error && (conflicts.length === 0 ? (
          <EmptyState level={2} icon={<CircleCheck aria-hidden />} title="No records that disagree">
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
        ))}
        {!loading && !error && <NotChecked unknown={unknown} />}
      </div>
    </div>
  );
}

/**
 * Every safety finding Home shows: a medicine under a recorded allergy, the same ingredient in two
 * medicines, and the medicine cautions, each with the source it comes from.
 */
function SafetyFindings({ allergies, totals, cautions, names }: { allergies: AttentionItem[]; totals: IngredientTotal[]; cautions: AttentionItem[]; names: Map<string, string> }) {
  return (
    <section aria-labelledby="safety-title" className="flex scroll-mt-24 flex-col gap-4">
      <h2 id="safety-title" className="font-sans text-card-sm font-semibold">Safety findings</h2>
      <p className="text-ink-2">{INTERACTIONS_NOT_CHECKED}</p>
      {allergies.length === 0 && totals.length === 0 && cautions.length === 0 ? (
        <p className="text-ink-2">
          No medicine on the list matches a recorded allergy, no two medicines on it share an ingredient that is known, and none of the
          cautions CareVault knows applies.
        </p>
      ) : (
        <ul aria-label="Safety findings" className="flex flex-col gap-4">
          {allergies.map((a) => (
            <li key={a.id}>
              <Card as="article" tone="action" aria-labelledby={`finding-allergy-${a.medicineIds.join('-').replace(/\W+/g, '-')}`}>
                <h3 id={`finding-allergy-${a.medicineIds.join('-').replace(/\W+/g, '-')}`} className="flex items-center gap-2 font-sans text-card-sm font-semibold text-red-ink">
                  <TriangleAlert aria-hidden className="size-5" />{a.title}
                </h3>
                <p className="mt-1 text-ink-2">{a.body}</p>
                {a.medicineIds[0] && <Link to={`/passport/medicines/${a.medicineIds[0]}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">Open the medicine</Link>}
              </Card>
            </li>
          ))}
          {totals.map((t) => (
            <li key={t.ingredient}>
              <Card as="article" tone="action" aria-labelledby={`finding-dup-${t.ingredient.replace(/\W+/g, '-')}`}>
                <h3 id={`finding-dup-${t.ingredient.replace(/\W+/g, '-')}`} className="flex items-center gap-2 font-sans text-card-sm font-semibold text-red-ink">
                  <TriangleAlert aria-hidden className="size-5" />
                  {t.ingredient.charAt(0).toUpperCase() + t.ingredient.slice(1)} in {t.parts.map((p) => p.productName).join(' and ')}
                </h3>
                <p className="mt-1 font-semibold text-ink">
                  {t.complete
                    ? `If all are taken as entered: ${formatNumber(t.perDay)} ${t.unit} a day (${t.parts.map((p) => `${formatNumber(p.perDay)} ${t.unit}`).join(' + ')}).`
                    : 'No daily total: how often each is taken is not known for all of them.'}
                </p>
                <p className="mt-1 text-ink-2">{DUPLICATE_SENTENCE}</p>
                <Link to="/#attention" className="mt-2 inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">Review on Home</Link>
              </Card>
            </li>
          ))}
          {cautions.map((c) => <li key={c.id}><CautionCard caution={c} names={names} /></li>)}
        </ul>
      )}
    </section>
  );
}

const CAUTION_LABEL = {
  same_class: 'Same kind of medicine',
  interaction: 'Medicines taken together',
  older_adult: 'For older adults',
  kidney: 'Kidney function',
} as const;

function CautionCard({ caution: c, names }: { caution: AttentionItem; names: Map<string, string> }) {
  const headingId = `finding-${c.id.replace(/\W+/g, '-')}`;
  const strong = c.caution === 'interaction' || c.caution === 'same_class';
  return (
    <Card as="article" tone="action" aria-labelledby={headingId}>
      {c.caution && <p className="text-sm font-semibold uppercase tracking-wide text-ink-2">{CAUTION_LABEL[c.caution]}</p>}
      <h3 id={headingId} className={`mt-1 flex items-center gap-2 font-sans text-card-sm font-semibold ${strong ? 'text-red-ink' : 'text-amber-ink'}`}>
        <TriangleAlert aria-hidden className="size-5" />{c.title}
      </h3>
      <p className="mt-1 text-ink-2">{c.body}</p>
      {c.source && (
        <p className="mt-2 text-ink-2">
          Source:{' '}
          <a href={c.source.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal underline underline-offset-4">{c.source.name}</a>
        </p>
      )}
      {c.medicineIds.length > 0 && (
        <ul aria-label="Medicines" className="mt-1 flex flex-wrap gap-x-4">
          {c.medicineIds.map((id) => (
            <li key={id}>
              <Link to={`/passport/medicines/${id}`} className="inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">
                Open {names.get(id) ?? 'the medicine'}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function NotChecked({ unknown }: { unknown: RoutineMedicine[] }) {
  return (
    <section aria-labelledby="not-checked-title" className="rounded-panel bg-surface-muted p-4">
      <h2 id="not-checked-title" className="font-sans text-card-sm font-semibold">Not checked here</h2>
      <ul className="mt-2 list-disc pl-5 text-ink-2">{NOT_CHECKED.map((r) => <li key={r}>{r}</li>)}</ul>
      {unknown.length > 0 && (
        <p className="mt-2 text-ink-2">
          What these contain is not known, so they are left out of every check above: {unknown.map((m) => m.productName).join(', ')}.
        </p>
      )}
    </section>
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
