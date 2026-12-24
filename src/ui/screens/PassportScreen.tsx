// Passport: who it is, with Print, Share and the emergency card at the top; then the daily medicine
// schedule; below it, folded: allergies and history, the next visit,
// recent changes, and "More" (how complete it is, links and saved copies, other pages). What needs
// an answer is on Home's "Needs attention", with a link from here. Print and Share go through a snapshot.
import { CalendarDays, HeartPulse, History, LayoutGrid, Printer, QrCode as QrIcon, Save, Siren } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '../components/Button';
import { ErrorPanel } from '../components/ErrorPanel';
import { Count, Fold } from '../components/Fold';
import { openFoldFor } from '../lib/fold';
import { Pill } from '../components/Pill';
import { Skeleton, SkeletonList } from '../components/Skeleton';
import { useProfile, useToast } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { cx } from '../lib/cx';
import { CHANGE_LABEL, changeDates, changeText } from '../lib/changes';
import { ageFrom, formatShortDate } from '../lib/format';
import { ActiveLinks } from './passport/ActiveLinks';
import { completenessChecks, completenessSummary } from './passport/completeness';
import { CompletenessCard } from './passport/CompletenessCard';
import { HealthSection } from './passport/HealthSection';
import { MedicinesSection } from './passport/MedicinesSection';
import { orderFindings } from '../../contract/safetyFindings';
import { recordedAllergies } from '../../contract/allergy';
import { PassportTools } from './passport/PassportTools';
import { currentOrder, snapshotLine, unconfirmedOf } from './passport/passportText';
import { isActive } from './passport/shareLinks';
import { usePassportOutputs } from './passport/usePassportOutputs';
import { VisitSection } from './passport/VisitSection';

const RECENT_TONE = { started: 'blue', changed: 'amber', stopped: 'grey', not_started: 'grey' } as const;

export function PassportScreen() {
  useDocumentTitle('Passport');
  const { profile, prescribers, today } = useProfile();
  const toast = useToast();
  const p = profile!;
  const pid = p.id;

  const routine = useServiceQuery((s) => s.routine.list(pid), [pid]);
  const totals = useServiceQuery((s) => s.routine.ingredientTotals(pid), [pid]);
  const health = useServiceQuery((s) => s.health.list(pid), [pid]);
  const visit = useServiceQuery((s) => s.visits.next(pid), [pid]);
  const live = useServiceQuery((s) => s.passport.live(pid), [pid]);
  const snapshots = useServiceQuery((s) => s.passport.snapshots(pid), [pid]);
  const documents = useServiceQuery((s) => s.documents.list(pid), [pid]);
  const links = useServiceQuery((s) => s.sharing.list(pid), [pid]);
  const labs = useServiceQuery((s) => s.labs.list(pid), [pid]);
  const attention = useServiceQuery((s) => s.attention.list(pid), [pid]);
  const outputs = usePassportOutputs({ profileId: pid });

  const save = useServiceAction((s) => s.passport.snapshot(pid, 'manual'), { errorPrefix: 'The copy could not be saved' });

  const age = ageFrom(p.birthYear, today);
  const loading = routine.loading || health.loading || visit.loading;

  // "/passport#questions", "#duplicates" and the like open the fold around that part first.
  const { hash } = useLocation();
  useEffect(() => {
    if (loading || !hash) return;
    openFoldFor(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.({ block: 'start' });
  }, [loading, hash]);
  const error = routine.error ?? health.error ?? visit.error;

  const header = (
    <header className="grid items-center gap-x-2 gap-y-3 min-[360px]:grid-cols-[1fr_auto] md:grid-cols-[1fr_auto_auto] md:gap-4">
      <h1 className="section-title max-sm:text-[length:calc(31px*var(--text-scale))]">Passport</h1>
      <div className="col-span-full flex flex-col gap-x-8 gap-y-1.5 rounded-card border border-line bg-surface p-4 shadow-card min-[360px]:row-start-2 sm:flex-row sm:flex-wrap sm:items-baseline md:px-6">
        <p className="text-body-sm text-ink md:text-[length:calc(17px*var(--text-scale))]">
          <span className="font-semibold">{p.name}</span>
          {age !== null && <span className="text-ink-2"> · {age} years</span>}
          <span className="text-ink-2"> · {p.relation}</span>
        </p>
        <dl aria-label="Blood group and allergies" className="flex flex-wrap gap-x-5 gap-y-1 text-secondary text-ink md:text-[length:calc(15px*var(--text-scale))]">
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            <dt className="text-ink-3">Blood group</dt>
            <dd>{p.bloodGroup ? <span className="font-semibold">{p.bloodGroup}</span> : <NotRecorded to="/settings#profiles-title" label="Add the blood group" />}</dd>
          </div>
          {live.data && (
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <dt className="text-ink-3">Allergies</dt>
              <dd>
                {live.data.allergies.state === 'listed' ? <span className="font-semibold text-red-ink">{live.data.allergies.items.join(', ')}</span>
                  : live.data.allergies.state === 'none_known' ? <span className="font-semibold">None known</span>
                    : <NotRecorded to="/passport#allergies-title" label="Add allergies" />}
              </dd>
            </div>
          )}
        </dl>
        <p className="text-secondary text-ink-2 md:text-[length:calc(15px*var(--text-scale))]">Emergency contact: {p.emergencyContact ?? 'not added'}</p>
      </div>
      {/* The emergency card is one tap from the top, without opening More: under who it is on
          phones and tablets, beside Print and Share from md up. */}
      <Link
        to="/passport/emergency"
        className="col-span-full inline-flex min-h-11 items-center justify-center gap-2 rounded-button border border-red-line bg-red-tint px-4 py-2 font-semibold text-red-ink transition-[filter] hover:brightness-[0.97] min-[360px]:row-start-3 md:col-span-1 md:col-start-2 md:row-start-1 md:min-h-12 md:px-5 md:text-[length:calc(15px*var(--text-scale))] print:hidden"
      >
        <Siren aria-hidden className="size-5 shrink-0" />
        Emergency card
      </Link>
      <div className="flex flex-wrap gap-2 min-[360px]:col-start-2 min-[360px]:row-start-1 md:col-start-3 max-sm:[&>button]:min-h-11 max-sm:[&>button]:px-2.5 max-sm:[&>button]:text-secondary max-sm:[&>button>svg:not(.animate-spin)]:hidden">
        <Button icon={<Printer aria-hidden className="size-5" />} onClick={() => void outputs.print()} loading={outputs.pending}>Print</Button>
        <Button variant="secondary" icon={<QrIcon aria-hidden className="size-5" />} onClick={() => void outputs.share()}>Share with QR</Button>
      </div>
    </header>
  );

  if (loading) {
    return (
      <div className="page-gutter py-4 md:py-7">
        {header}
        <Skeleton className="mt-8 h-64 w-full rounded-card" />
        <div className="mt-6"><SkeletonList count={3} label="Loading the passport" /></div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="page-gutter py-4 md:py-7">
        {header}
        <ErrorPanel className="mt-8" title="The passport could not be loaded" message={error.message} onRetry={() => { routine.reload(); health.reload(); visit.reload(); }} />
      </div>
    );
  }

  const meds = routine.data ?? [];
  const recent = live.data?.recentChanges ?? [];
  const unconfirmed = unconfirmedOf(meds);
  const unresolved = live.data?.unresolved ?? [];
  const duplicates = totals.data ?? [];
  // What moved to Home's "Needs attention": counted here, answered there.
  const needs = unconfirmed.length + unresolved.length + duplicates.length;
  const checks = live.data
    ? completenessChecks({ profile: p, passport: live.data, routine: meds, documents: documents.data ?? [], attention: attention.data ?? [], labs: labs.data ?? [], visit: visit.data ?? null, today })
    : null;
  const activeLinks = (links.data ?? []).filter((l) => isActive(l));
  const v = visit.data ?? null;

  return (
    <div className="page-gutter py-4 md:py-7">
      {header}

      <div className="mt-4 md:mt-5">
        <MedicinesSection profile={p} findings={orderFindings(attention.data ?? [])} current={currentOrder(meds, v, prescribers)} allergies={recordedAllergies(health.data ?? [])} />
      </div>

      {needs > 0 && (
        <p className="mt-5 flex flex-wrap items-center gap-x-2 rounded-panel bg-amber-tint px-5 py-1 text-secondary text-ink md:text-[length:calc(15px*var(--text-scale))]">
          <span>{needs === 1 ? '1 item needs an answer.' : `${needs} items need an answer.`}</span>
          <Link to="/#attention" className="inline-flex min-h-11 items-center font-semibold text-teal underline-offset-4 hover:underline">See Needs attention on Home</Link>
        </p>
      )}

      <div className={cx(needs > 0 ? 'mt-4' : 'mt-6', 'rounded-card border border-line bg-surface px-5 shadow-card md:px-6')}>
        <Fold id="health" icon={<HeartPulse aria-hidden className="size-5 text-teal" />} title="Allergies and history">
          <HealthSection profile={p} health={health.data ?? []} />
        </Fold>
        <Fold id="visit" icon={<CalendarDays aria-hidden className="size-5 text-teal" />} title="Next visit and questions" badge={v ? <Pill tone="grey">{formatShortDate(v.at)}</Pill> : undefined}>
          <VisitSection profile={p} visit={v} prescribers={prescribers} documents={documents.data ?? []} />
        </Fold>
        <Fold id="recent" icon={<History aria-hidden className="size-5 text-teal" />} title="Recent changes" badge={<Count n={recent.length} />}>
          {live.loading ? <SkeletonList count={1} label="Loading recent changes" /> : recent.length === 0 ? (
            <p className="text-ink-3">None in the last 90 days.</p>
          ) : (
            <ul aria-label="Recent changes" className="flex flex-col divide-y divide-line">
              {recent.map((c, i) => (
                <li key={`${c.on}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
                  <span className="flex flex-wrap items-center gap-2 text-ink"><Pill tone={RECENT_TONE[c.kind]}>{CHANGE_LABEL[c.kind]}</Pill>{changeText(c)}</span>
                  <span className="text-secondary text-ink-3">{changeDates(c)}</span>
                </li>
              ))}
            </ul>
          )}
        </Fold>
        <Fold id="more" icon={<LayoutGrid aria-hidden className="size-5 text-teal" />} title="More">
          <div className="flex flex-col gap-8">
            {checks && (
              <section id="completeness" aria-labelledby="completeness-title" className="scroll-mt-24">
                <h3 id="completeness-title" className="font-sans font-semibold">How complete it is · {completenessSummary(checks).percent}%</h3>
                <div className="mt-3"><CompletenessCard checks={checks} /></div>
              </section>
            )}
            <section id="copies" aria-labelledby="copies-title" className="flex scroll-mt-24 flex-col gap-6">
              <h3 id="copies-title" className="font-sans font-semibold">Links and saved copies</h3>
              <ActiveLinks
                links={activeLinks}
                labelFor={(id) => {
                  const r = snapshots.data?.find((x) => x.id === id)?.revision;
                  return r ? `Passport ${r}` : 'Passport';
                }}
                onChanged={links.reload}
              />
              <section aria-labelledby="earlier-title">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 id="earlier-title" className="font-sans font-semibold">Earlier passports</h4>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Save aria-hidden className="size-4" />}
                    loading={save.pending}
                    onClick={async () => {
                      const before = snapshots.data?.[0]?.id;
                      const snapshot = await save.run();
                      if (!snapshot) return;
                      toast.show({
                        message: snapshot.id === before ? `Nothing changed since passport ${snapshot.revision}. It is kept as it is.` : `Saved as passport ${snapshot.revision}`,
                        tone: 'success',
                      });
                    }}
                  >
                    Save a copy
                  </Button>
                </div>
                {snapshots.loading ? <SkeletonList count={1} label="Loading earlier passports" /> : (snapshots.data ?? []).length === 0 ? (
                  <p className="mt-2 text-ink-3">None yet. One is kept each time you print or share.</p>
                ) : (
                  <ul className="mt-2 flex flex-col">
                    {snapshots.data!.map((s) => (
                      <li key={s.id}>
                        <Link to={`/passport/snapshots/${s.id}`} className="flex min-h-11 items-center rounded-button px-2 text-teal-ink hover:bg-teal-tint">
                          {snapshotLine(s)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </section>
            <section id="tools" aria-labelledby="tools-title" className="scroll-mt-24">
              <h3 id="tools-title" className="font-sans font-semibold">More pages from these records</h3>
              <div className="mt-3"><PassportTools /></div>
            </section>
          </div>
        </Fold>
      </div>
      {outputs.dialog}
    </div>
  );
}

/** "Not recorded" in the header, with a link to where it is added. */
function NotRecorded({ to, label }: { to: string; label: string }) {
  return (
    <span className="text-ink-2">
      Not recorded ·{' '}
      <Link to={to} aria-label={label} className="font-semibold text-teal underline-offset-4 hover:underline">Add</Link>
    </span>
  );
}
