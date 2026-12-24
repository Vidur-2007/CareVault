// Hand over care: a one-page handover note for whoever looks after the person next. To remove the
// feature, delete this folder and its line in ../registry.ts.
import { HeartHandshake } from 'lucide-react';
import { createElement, lazy, Suspense } from 'react';
import { ScreenFallback } from '../../components/ScreenFallback';
import type { FeatureModule } from '../types';
import { forgetNotes, NOTES_PREFIX } from './notes';

const HandoffScreen = lazy(async () => ({ default: (await import('./HandoffScreen')).HandoffScreen }));

export const handoff: FeatureModule = {
  id: 'handoff',
  title: 'Hand over care',
  summary: 'A one-page note, made on this device from the records, for whoever looks after the person next: medicines by time of day, what changed and what is open.',
  defaultOn: true,
  routes: [{ path: '/passport/handoff', element: createElement(Suspense, { fallback: createElement(ScreenFallback) }, createElement(HandoffScreen)) }],
  forget: forgetNotes,
  stored: NOTES_PREFIX,
  home: { to: '/passport/handoff', label: 'Hand over care', detail: 'A one-page note for whoever looks after them next', icon: HeartHandshake },
};
