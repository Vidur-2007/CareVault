// The routes of every feature module, each behind its on/off switch.
import type { RouteObject } from 'react-router';
import { FeatureGate } from './FeatureGate';
import { FEATURES } from './registry';
import type { FeatureModule } from './types';

export function featureRoutes(features: readonly FeatureModule[] = FEATURES): RouteObject[] {
  return features.flatMap((f) => f.routes.map((r) => ({ path: r.path, element: <FeatureGate feature={f}>{r.element}</FeatureGate> })));
}
