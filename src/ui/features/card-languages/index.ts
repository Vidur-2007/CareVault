// Emergency card in other languages: the emergency card with its labels in an Indian language,
// each over the English. To remove it: delete this folder and its line in ../registry.ts.
import { Languages } from 'lucide-react';
import { createElement, lazy, Suspense } from 'react';
import { ScreenFallback } from '../../components/ScreenFallback';
import type { FeatureModule } from '../types';
import { forgetLanguage } from './language';

/** Its own chunk, loaded when the page is opened. */
const Screen = lazy(async () => ({ default: (await import('./CardLanguagesScreen')).CardLanguagesScreen }));

export const CARD_LANGUAGES_PATH = '/passport/emergency/languages';

export const cardLanguagesFeature: FeatureModule = {
  id: 'card-languages',
  title: 'Emergency card in other languages',
  summary: 'The emergency card with its labels in Hindi, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi or Gujarati, next to English. Medical details stay as recorded.',
  defaultOn: true,
  routes: [{ path: CARD_LANGUAGES_PATH, element: createElement(Suspense, { fallback: createElement(ScreenFallback) }, createElement(Screen)) }],
  forget: forgetLanguage,
  home: { to: CARD_LANGUAGES_PATH, label: 'Emergency card in Hindi, Tamil…', detail: 'The card’s labels in another language, next to English, to show or print', icon: Languages },
};
