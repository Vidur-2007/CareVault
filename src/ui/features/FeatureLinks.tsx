// "More" on Home: a link to each feature module that is on and has a Home entry.
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { useFeatureOn } from './flags';
import { FEATURES } from './registry';
import type { FeatureModule } from './types';

function FeatureLink({ feature }: { feature: FeatureModule }) {
  const on = useFeatureOn(feature);
  const home = feature.home;
  if (!on || !home) return null;
  const Icon = home.icon;
  return (
    <li>
      <Link to={home.to} className="flex min-h-12 items-center gap-3 rounded-panel border border-line bg-surface-muted p-4 hover:border-teal">
        <Icon aria-hidden className="size-[22px] shrink-0 text-teal" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">{home.label}</span>
          <span className="block text-secondary text-ink-3">{home.detail}</span>
        </span>
        <ChevronRight aria-hidden className="size-5 text-ink-3" />
      </Link>
    </li>
  );
}

export function FeatureLinks({ features = FEATURES }: { features?: readonly FeatureModule[] }) {
  const withHome = features.filter((f) => f.home);
  if (withHome.length === 0) return null;
  return (
    <section aria-labelledby="more-title" className="rounded-card border border-line bg-surface px-5 py-4 shadow-card md:px-6">
      <h2 id="more-title" className="font-sans text-card-sm font-semibold md:text-card">More</h2>
      <ul className="mt-3 grid gap-3">
        {withHome.map((f) => <FeatureLink key={f.id} feature={f} />)}
      </ul>
    </section>
  );
}
