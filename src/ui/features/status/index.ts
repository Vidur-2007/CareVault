// System status: which parts of CareVault work right now, and what it does instead when one does
// not. To remove it: delete this folder and its line in ../registry.ts.
import { Activity } from 'lucide-react';
import { createElement, lazy, Suspense } from 'react';
import { ScreenFallback } from '../../components/ScreenFallback';
import type { FeatureModule } from '../types';

/** Its own chunk, loaded when the page is opened. */
const Screen = lazy(async () => ({ default: (await import('./StatusScreen')).StatusScreen }));

export const STATUS_PATH = '/status';

export const statusFeature: FeatureModule = {
  id: 'status',
  title: 'System status',
  summary: 'Shows which parts of CareVault are working right now, and what it does instead when one is not.',
  defaultOn: true,
  routes: [{ path: STATUS_PATH, element: createElement(Suspense, { fallback: createElement(ScreenFallback) }, createElement(Screen)) }],
  home: { to: STATUS_PATH, label: 'Is everything working?', detail: 'What works right now, and what happens when something does not', icon: Activity },
};
