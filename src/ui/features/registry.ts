// Every optional feature module, one line each. To remove a feature: delete its line here and its
// folder. To hide it without removing it: turn it off in Settings › Extra features, or list its id
// in VITE_FEATURES_OFF (comma-separated) at build time.
import { agentsFeature } from './agents';
import { askFollowUps } from './ask-followups';
import { cardLanguagesFeature } from './card-languages';
import { handoff } from './handoff';
import { readings } from './readings';
import { statusFeature } from './status';
import { tourFeature } from './tour';
import type { FeatureModule } from './types';
import { visitPrep } from './visit-prep';

export const FEATURES: FeatureModule[] = [
  tourFeature,
  visitPrep,
  agentsFeature,
  handoff,
  statusFeature,
  readings,
  cardLanguagesFeature,
  askFollowUps,
];
