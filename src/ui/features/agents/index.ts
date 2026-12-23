// "How CareVault works" (/agents): a map of CareVault's agents and how a record and a question pass
// through them, a demo that runs the device-side checks on a question, and the measured numbers.
// To remove it: delete this folder and its line in ../registry.ts.
import { Workflow } from 'lucide-react';
import { createElement, lazy, Suspense } from 'react';
import { ScreenFallback } from '../../components/ScreenFallback';
import type { FeatureModule } from '../types';

const AgentsScreen = lazy(async () => ({ default: (await import('./AgentsScreen')).AgentsScreen }));

export const agentsFeature: FeatureModule = {
  id: 'agents',
  title: 'How CareVault works',
  summary: 'A map of the checks and helpers behind reading a record and answering a question, with a safe demo that sends nothing.',
  defaultOn: true,
  routes: [{ path: '/agents', element: createElement(Suspense, { fallback: createElement(ScreenFallback) }, createElement(AgentsScreen)) }],
  home: { to: '/agents', label: 'How CareVault works', detail: 'See each step, where it runs, and try one safely', icon: Workflow },
};
