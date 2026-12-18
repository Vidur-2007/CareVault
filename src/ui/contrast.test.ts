// UI spec section 3: text contrast at least 4.5:1. Checks every text/background token pair the UI uses.
import { describe, expect, it } from 'vitest';
import theme from './styles/index.css?raw';

function color(token: string) {
  const value = theme.match(new RegExp(`--color-${token}:\\s*(#[0-9a-f]{6});`, 'i'))?.[1];
  if (!value) throw new Error(`Missing color token: ${token}`);
  return value;
}

const T = {
  paper: color('paper'),
  ground: color('ground'),
  surface: color('surface'),
  surfaceMuted: color('surface-muted'),
  ink: color('ink'),
  ink2: color('ink-2'),
  ink3: color('ink-3'),
  teal: color('teal'),
  tealDark: color('teal-dark'),
  tealTint: color('teal-tint'),
  tealInk: color('teal-ink'),
  blueTint: color('blue-tint'),
  blueInk: color('blue-ink'),
  violetTint: color('violet-tint'),
  violetInk: color('violet-ink'),
  amberTint: color('amber-tint'),
  amberInk: color('amber-ink'),
  redTint: color('red-tint'),
  redInk: color('red-ink'),
  greyTint: color('grey-tint'),
  greyInk: color('grey-ink'),
  white: color('white'),
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const PAIRS: [string, keyof typeof T, keyof typeof T][] = [
  ['welcome page caption', 'ink3', 'paper'],
  ['welcome page accent', 'teal', 'paper'],
  ['secondary text on grey', 'ink3', 'greyTint'],
  ['body text on the page', 'ink2', 'ground'],
  ['headings on the page', 'ink', 'ground'],
  ['secondary text on the page', 'ink3', 'ground'],
  ['secondary text on cards', 'ink3', 'surface'],
  ['secondary text in inner panels', 'ink3', 'surfaceMuted'],
  ['links and quiet buttons', 'teal', 'surface'],
  ['links on the page', 'teal', 'ground'],
  ['primary button text', 'white', 'teal'],
  ['dark panel text', 'white', 'tealDark'],
  ['confirmed pill, active nav', 'tealInk', 'tealTint'],
  ['added pill', 'blueInk', 'blueTint'],
  ['violet calendar event', 'violetInk', 'violetTint'],
  ['changed / needs confirmation pill', 'amberInk', 'amberTint'],
  ['review / duplicate pill', 'redInk', 'redTint'],
  ['stopped / unchanged pill', 'greyInk', 'greyTint'],
  ['"Check this" outline pill on cards', 'amberInk', 'surface'],
  ['error text on cards', 'redInk', 'surface'],
  ['secondary button text', 'tealInk', 'surface'],
];

describe('colour contrast (WCAG AA, 4.5:1)', () => {
  for (const [use, fg, bg] of PAIRS) {
    it(`${use}: ${fg} on ${bg}`, () => {
      expect(contrast(T[fg], T[bg])).toBeGreaterThanOrEqual(4.5);
    });
  }
});
