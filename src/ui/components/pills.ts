// Pill tones and the shared pills (UI spec section 3). Status never relies on colour alone:
// every pill carries its words. Screen-specific pills live with their screens.

export type PillTone = 'teal' | 'blue' | 'amber' | 'red' | 'grey' | 'check' | 'outline';

export interface PillSpec {
  tone: PillTone;
  label: string;
}

export const CHECK_THIS: PillSpec = { tone: 'check', label: 'Check this' };
export const POSSIBLE_DUPLICATE: PillSpec = { tone: 'red', label: 'Possible duplicate ingredient' };
