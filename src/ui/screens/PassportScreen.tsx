// Passport: the week's medicines first; everything else folded below it, each fold showing a count
// so nothing that needs an answer is hidden. Print and Share with QR always go through a snapshot.
import { Printer, QrCode as QrIcon, Save } from 'lucide-react';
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
import { CHANGE_LABEL, changeDates, changeText } from '../lib/changes';
import { ageFrom, formatShortDate } from '../lib/format';
import { allergyLine } from './home/homeText';
import { ActiveLinks } from './passport/ActiveLinks';
import { completenessChecks, completenessSummary } from './passport/completeness';
import { CompletenessCard } from './passport/CompletenessCard';
import { DuplicateCard } from './passport/DuplicateCard';
import { HealthSection } from './passport/HealthSection';
import { UnconfirmedList, UnresolvedList, WeekSection } from './passport/MedicinesSection';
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
    <header className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-page-sm md:text-page">Passport</h1>
        <p className="mt-2 text-[18px] text-ink">
          <span className="font-semibold">{p.name}</span>
          {age !== null && <span className="text-ink-2"> · {age} years</span>}
          <span className="text-ink-2"> · {p.relation}</span>
        </p>
        <p className="mt-1 text-ink-2">
          Emergency contact: {p.emergencyContact ?? 'not added'}
          {live.data && <span className={live.data.allergies.state === 'listed' ? 'font-semibold text-red-ink' : undefined}> · {allergyLine(live.data.allergies)}</span>}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button icon={<Printer aria-hidden className="size-5" />} onClick={() => void outputs.print()} loading={outputs.pending}>Print</Button>
        <Button variant="secondary" icon={<QrIcon aria-hidden className="size-5" />} onClick={() => void outputs.share()}>Share with QR</Button>
      </div>
    </header>
  );

  if (loading) {
    return (
      <div className="page-gutter py-6 md:py-12">
        {header}
        <Skeleton className="mt-8 h-64 w-full rounded-card" />
        <div className="mt-6"><SkeletonList count={3} label="Loading the passport" /></div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="page-gutter py-6 md:py-12">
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
  const checks = live.data
    ? completenessChecks({ profile: p, passport: live.data, routine: meds, documents: documents.data ?? [], attention: attention.data ?? [], labs: labs.data ?? [], visit: visit.data ?? null, today })
    : null;
  const activeLinks = (links.data ?? []).filter((l) => isActive(l));
  const v = visit.data ?? null;

  return (
    <div className="page-gutter py-6 md:py-12">
      {header}

      <div className="mt-10">
        <WeekSection profile={p} current={currentOrder(meds, v, prescribers)} today={today} />
      </div>

      <div className="mt-12 border-t border-line">
        <Fold id="unconfirmed" title="Use not confirmed" badge={<Count n={unconfirmed.length} tone={unconfirmed.length ? 'alert' : 'plain'} />}>
          <UnconfirmedList profile={p} routine={meds} />
        </Fold>
        <Fold id="unresolved" title="On a prescription, not settled" badge={<Count n={unresolved.length} tone={unresolved.length ? 'alert' : 'plain'} />}>
          <UnresolvedList passport={live.data ?? null} />
        </Fold>
        <Fold id="duplicates" title="Possible duplicate ingredients" badge={<Count n={duplicates.length} tone={duplicates.length ? 'alert' : 'plain'} />}>
          {duplicates.length === 0 ? <p className="text-ink-3">None found.</p> : (
            <div className="flex flex-col gap-4">{duplicates.map((t) => <DuplicateCard key={t.ingredient} total={t} medicines={meds} />)}</div>
          )}
        </Fold>
        <Fold id="health" title="Allergies and history">
          <HealthSection profile={p} health={health.data ?? []} />
        </Fold>
        <Fold id="visit" title="Next visit and questions" badge={v ? <Pill tone="grey">{formatShortDate(v.at)}</Pill> : undefined}>
          <VisitSection profile={p} visit={v} prescribers={prescribers} documents={documents.data ?? []} />
        </Fold>
        <Fold id="recent" title="Recent changes" badge={<Count n={recent.length} />}>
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
        {checks && (
          <Fold id="completeness" title="How complete it is" badge={<Pill tone="grey">{completenessSummary(checks).percent}%</Pill>}>
            <CompletenessCard checks={checks} />
          </Fold>
        )}
        <Fold id="copies" title="Links and saved copies" badge={activeLinks.length ? <Count n={activeLinks.length} /> : undefined}>
          <div className="flex flex-col gap-6">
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
                <h3 id="earlier-title" className="font-sans font-semibold">Earlier passports</h3>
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
          </div>
        </Fold>
        <Fold id="tools" title="More pages from these records">
          <PassportTools />
        </Fold>
      </div>
      {outputs.dialog}
    </div>
  );
}
