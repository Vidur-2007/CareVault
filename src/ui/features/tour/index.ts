// Guided tour: a step-by-step walk-through for judges and first-time visitors, on the sample family.
// To remove it: delete this folder and its lines in ../registry.ts.
import { Compass } from 'lucide-react';
import { createElement } from 'react';
import type { FeatureModule } from '../types';
import { TOUR_FLAG } from './meta';
import { TourBar } from './TourBar';
import { TourPage } from './TourRoute';

export const tourFeature: FeatureModule = {
  ...TOUR_FLAG,
  title: 'Guided tour',
  summary: 'A step-by-step walk-through of CareVault with the invented sample family, for first-time visitors.',
  routes: [{ path: '/tour', element: createElement(TourPage) }],
  overlay: TourBar,
  home: { to: '/tour', label: 'Take the 3-minute tour', detail: 'Eight steps through the sample family’s records', icon: Compass },
};
