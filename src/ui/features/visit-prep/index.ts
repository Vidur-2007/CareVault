// Get ready for the visit: one button runs CareVault's own checks as a plan, several at the same
// time, shows each step live, and makes a checklist for the visit. Everything runs on this device.
// To remove it: delete this folder and its line in ../registry.ts.
import { ClipboardCheck } from 'lucide-react';
import { createElement, lazy, Suspense } from 'react';
import { ScreenFallback } from '../../components/ScreenFallback';
import type { FeatureModule } from '../types';

/** Its own chunk, loaded when the page is opened. */
const Screen = lazy(async () => ({ default: (await import('./VisitPrepScreen')).VisitPrepScreen }));

export const VISIT_PREP_PATH = '/passport/visit-prep';

export const visitPrep: FeatureModule = {
  id: 'visit-prep',
  title: 'Get ready for the visit',
  summary: 'One button runs the checks of the records on this device and makes a checklist for the next visit.',
  defaultOn: true,
  routes: [{ path: VISIT_PREP_PATH, element: createElement(Suspense, { fallback: createElement(ScreenFallback) }, createElement(Screen)) }],
  home: { to: VISIT_PREP_PATH, label: 'Get ready for the visit', detail: 'Runs the checks and makes a checklist, on this device', icon: ClipboardCheck },
};
