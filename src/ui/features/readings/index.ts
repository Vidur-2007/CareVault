// Home readings: blood pressure, sugar, weight and temperature checked at home, kept in this
// browser for each person, with charts and a one-page summary for the visit. To remove the
// feature, delete this folder and its line in ../registry.ts.
import { Activity } from 'lucide-react';
import { createElement, lazy, Suspense } from 'react';
import { ScreenFallback } from '../../components/ScreenFallback';
import type { FeatureModule } from '../types';
import { forgetReadings, READINGS_PREFIX } from './readings';

/** Its own chunk, loaded when the page is opened. */
const Screen = lazy(async () => ({ default: (await import('./ReadingsScreen')).ReadingsScreen }));

export const READINGS_PATH = '/passport/readings';

export const readings: FeatureModule = {
  id: 'readings',
  title: 'Home readings',
  summary: 'Log blood pressure, sugar, weight and temperature taken at home, kept in this browser, with charts and a one-page summary for the doctor.',
  defaultOn: true,
  routes: [{ path: READINGS_PATH, element: createElement(Suspense, { fallback: createElement(ScreenFallback) }, createElement(Screen)) }],
  forget: forgetReadings,
  stored: READINGS_PREFIX,
  home: { to: READINGS_PATH, label: 'Log BP and sugar at home', detail: 'Readings for the doctor, with charts, kept in this browser', icon: Activity },
};
