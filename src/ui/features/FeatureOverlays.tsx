// The overlays of the feature modules that are on, mounted once by the app shell.
import { useFeatureOn } from './flags';
import { FEATURES } from './registry';
import type { FeatureModule } from './types';

function Overlay({ feature }: { feature: FeatureModule }) {
  const on = useFeatureOn(feature);
  const Shown = feature.overlay;
  return on && Shown ? <Shown /> : null;
}

export function FeatureOverlays({ features = FEATURES }: { features?: readonly FeatureModule[] }) {
  return <>{features.filter((f) => f.overlay).map((f) => <Overlay key={f.id} feature={f} />)}</>;
}
