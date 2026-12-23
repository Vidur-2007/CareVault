// The language chosen for the card: remembered in this browser only (localStorage), the same for
// every profile. Nothing is downloaded: the scripts are drawn with the fonts already on the phone
// or computer.
import { LANGUAGES, type LanguageCode } from './strings';

export const LANGUAGE_KEY = 'carevault.card-languages.v1';
export const DEFAULT_LANGUAGE: LanguageCode = 'hi';

const isCode = (v: unknown): v is LanguageCode => LANGUAGES.some((l) => l.code === v);

export function readLanguage(): LanguageCode {
  try {
    const v = localStorage.getItem(LANGUAGE_KEY);
    return isCode(v) ? v : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function writeLanguage(code: LanguageCode) {
  try {
    localStorage.setItem(LANGUAGE_KEY, code);
  } catch {
    // Private mode or storage full: the choice lasts for this page only.
  }
}

/** The choice is not per profile: it is only removed when the whole device is erased. */
export function forgetLanguage(profileId: string | null) {
  if (profileId !== null) return;
  try {
    localStorage.removeItem(LANGUAGE_KEY);
  } catch {
    // Storage not available: nothing was kept.
  }
}

// The app's own font (Inter) has Latin letters only. The browser would fall back to a system font
// for these scripts anyway; naming the usual system fonts first (Android and ChromeOS: Noto,
// Windows: Nirmala UI, Apple: Kohinoor and Sangam) keeps the result the same on every page and in
// print. Only the translated labels use these; recorded values keep the app's font.
const SYSTEM_FONTS: Record<LanguageCode, string> = {
  hi: '"Noto Sans Devanagari", "Nirmala UI", "Kohinoor Devanagari", "Devanagari Sangam MN", Mangal',
  mr: '"Noto Sans Devanagari", "Nirmala UI", "Kohinoor Devanagari", "Devanagari Sangam MN", Mangal',
  ta: '"Noto Sans Tamil", "Nirmala UI", "Tamil Sangam MN", Latha',
  te: '"Noto Sans Telugu", "Nirmala UI", "Kohinoor Telugu", "Telugu Sangam MN", Gautami',
  kn: '"Noto Sans Kannada", "Nirmala UI", "Kannada Sangam MN", Tunga',
  ml: '"Noto Sans Malayalam", "Nirmala UI", "Malayalam Sangam MN", Kartika',
  bn: '"Noto Sans Bengali", "Nirmala UI", "Kohinoor Bangla", "Bangla Sangam MN", Vrinda',
  gu: '"Noto Sans Gujarati", "Nirmala UI", "Kohinoor Gujarati", "Gujarati Sangam MN", Shruti',
};

export const fontFor = (code: LanguageCode) => `${SYSTEM_FONTS[code]}, var(--font-sans)`;
