// Settings › Extra features: an on/off switch for each feature module, kept in this browser.
import { Puzzle } from 'lucide-react';
import { Checkbox } from '../components/Checkbox';
import { offInBuild, setFeatureOn, useFeatureOn } from './flags';
import { FEATURES } from './registry';
import type { FeatureModule } from './types';

function FeatureSwitch({ feature }: { feature: FeatureModule }) {
  const on = useFeatureOn(feature);
  return <Checkbox label={feature.title} description={feature.summary} checked={on} onChange={(e) => setFeatureOn(feature.id, e.currentTarget.checked)} />;
}

export function FeaturesSection({ features = FEATURES }: { features?: readonly FeatureModule[] }) {
  const offered = features.filter((f) => !offInBuild(f.id));
  if (offered.length === 0) return null;
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-24">
      <h2 id="features-title" className="flex items-center gap-2.5 font-sans text-card-sm font-semibold md:text-card">
        <Puzzle aria-hidden className="size-[22px] text-teal" />
        Extra features
      </h2>
      <p className="mt-2 text-ink-2">Optional parts of CareVault. Turning one off hides it in this browser and keeps your records as they are.</p>
      <div className="mt-2">
        {offered.map((f) => <FeatureSwitch key={f.id} feature={f} />)}
      </div>
    </section>
  );
}
