// The profile chooser: the main page each visit starts on. Rendered without the navigation.
// CareVault has no accounts: choosing a profile opens its records on this device, with no password.
import { ArrowRight, Plus, Smartphone } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import type { Profile } from '../../contract/types';
import { sectionAfterSwitch } from '../app/navItems';
import { ErrorPanel } from '../components/ErrorPanel';
import { Logo } from '../components/Logo';
import { Skeleton } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { initials } from '../lib/format';
import { caregiverLine, profileSubtitle } from '../lib/profileText';

interface Counts {
  medicines: number;
  records: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Where to go after choosing: the page that was asked for, unless it belongs to another profile. */
function destination(from: string | undefined, chosen: string, previous: string | undefined): string {
  if (!from || from.startsWith('/profiles') || from.startsWith('/welcome')) return '/';
  return chosen === previous ? from : sectionAfterSwitch(from.split('?')[0]);
}

export function ProfilesScreen() {
  useDocumentTitle('Choose a profile');
  const navigate = useNavigate();
  const location = useLocation();
  const { profiles, profile, sessionOpen, setProfileId, loading, error, reload } = useProfile();
  const ids = profiles.map((p) => p.id).join(',');
  const counts = useServiceQuery(
    async (s) => {
      const entries = await Promise.all(
        profiles.map(async (p): Promise<[string, Counts]> => {
          const [routine, documents] = await Promise.all([s.routine.list(p.id), s.documents.list(p.id)]);
          return [p.id, {
            medicines: routine.filter((m) => m.status === 'taking').length,
            records: documents.filter((d) => d.state === 'filed').length,
          }];
        }),
      );
      return new Map(entries);
    },
    [ids],
    { enabled: profiles.length > 0 },
  );

  if (!loading && !error && profiles.length === 0) return <Navigate to="/welcome" replace />;

  const from = (location.state as { from?: string } | null)?.from;
  const open = (p: Profile) => {
    const previous = profile?.id;
    setProfileId(p.id);
    navigate(destination(from, p.id, previous), { replace: true });
  };

  return (
    <div className="min-h-dvh bg-ground">
      <main className="mx-auto flex min-h-dvh w-full max-w-[1040px] flex-col px-5 py-10 md:py-16">
        <Logo />

        <p className="mt-10 font-semibold text-teal-ink md:mt-14">Choose a profile</p>
        <h1 className="mt-2 text-page-sm md:text-page">Who are you looking after today?</h1>
        <p className="mt-3 max-w-2xl text-[18px] leading-[1.5] text-ink-2">
          Each person&rsquo;s medicines and records are kept separately. Choose whose records to open.
        </p>

        {loading ? (
          <ul aria-label="Loading the profiles" className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1].map((i) => <li key={i}><Skeleton className="h-56 w-full rounded-card" /></li>)}
          </ul>
        ) : error ? (
          <ErrorPanel className="mt-8" title="Your profiles could not be loaded" message={error.message} onRetry={reload} />
        ) : (
          <ul aria-label="Profiles on this device" className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {profiles.map((p) => {
              const c = counts.data?.get(p.id);
              const caregiver = caregiverLine(p);
              const badge = p.id === profile?.id ? (sessionOpen ? 'Open now' : 'Last opened') : null;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-label={`Open ${p.name}, ${profileSubtitle(p)}`}
                    onClick={() => open(p)}
                    className="group flex h-full min-h-56 w-full flex-col gap-4 rounded-card border border-line bg-surface p-6 text-left shadow-card transition-colors hover:border-teal"
                  >
                    <span className="flex w-full items-start justify-between gap-3">
                      <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-full bg-blue-tint text-[18px] font-bold text-blue-ink">
                        {initials(p.name)}
                      </span>
                      {badge && <span className="rounded-full bg-teal-tint px-3 py-1 text-secondary font-semibold text-teal-ink">{badge}</span>}
                    </span>
                    <span className="flex flex-col gap-1">
                      <span className="text-[22px] font-semibold leading-tight text-ink">{p.name}</span>
                      <span className="text-ink-2">{profileSubtitle(p)}</span>
                      {caregiver && <span className="text-secondary text-ink-3">{caregiver}</span>}
                    </span>
                    <span className="text-secondary text-ink-2">
                      {c ? `${plural(c.medicines, 'medicine', 'medicines')} taken · ${plural(c.records, 'record', 'records')}`
                        : counts.loading ? <span aria-hidden className="inline-block h-5 w-40 animate-skeleton rounded-[8px] bg-grey-tint" /> : null}
                    </span>
                    <span className="mt-auto inline-flex items-center gap-1 font-semibold text-teal group-hover:text-teal-ink">
                      Open
                      <ArrowRight aria-hidden className="size-5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </button>
                </li>
              );
            })}
            <li>
              <Link
                to="/welcome?new=profile"
                className="flex h-full min-h-56 w-full flex-col items-center justify-center gap-3 rounded-card border-2 border-dashed border-line-strong p-6 text-center hover:border-teal hover:bg-surface"
              >
                <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-teal-tint text-teal-ink">
                  <Plus className="size-7" />
                </span>
                <span className="text-[20px] font-semibold text-ink">Add a profile</span>
                <span className="text-secondary text-ink-3">For someone you look after, or for yourself.</span>
              </Link>
            </li>
          </ul>
        )}

        <p className="mt-8 flex max-w-2xl items-start gap-3 rounded-panel bg-teal-tint px-4 py-3 text-teal-ink">
          <Smartphone aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>
            Everything stays on this device. CareVault has no accounts or passwords, so anyone using this device can open
            these profiles.
          </span>
        </p>

        <p className="mt-auto pt-12 text-secondary text-ink-3">CareVault lists what you enter and confirm. It does not give medical advice.</p>
      </main>
    </div>
  );
}
