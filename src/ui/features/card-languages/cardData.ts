// What the card shows, from the same live passport and profile as the emergency card. Each row has
// a fixed label (translated) and either what was recorded (never translated) or a fixed sentence
// such as "No known allergies" (translated).
import { COMPOSITION_UNKNOWN } from '../../../contract/review';
import { allergyFindings, passportFindings } from '../../../contract/safetyFindings';
import type { Passport, Prescriber, Profile } from '../../../contract/types';
import type { CardStringKey } from './strings';

export type CardValue =
  | { kind: 'recorded'; items: string[] }
  | { kind: 'fixed'; key: CardStringKey };

export interface CardRow {
  label: CardStringKey;
  value: CardValue;
  /** Shown on a red tint (allergies). */
  alert?: boolean;
}

const recorded = (...items: string[]): CardValue => ({ kind: 'recorded', items });
const fixed = (key: CardStringKey): CardValue => ({ kind: 'fixed', key });
const listOr = (items: string[], empty: CardStringKey) => (items.length ? recorded(...items) : fixed(empty));

/** 'Dolo 650 (Paracetamol 650 mg): 1 tablet, three times a day', as recorded. */
export function medicineText(m: Passport['currentMedicines'][number]): string {
  const name = m.productName.trim();
  const ingredients = m.ingredientsText.trim();
  const withStrength = ingredients && ingredients !== COMPOSITION_UNKNOWN && ingredients.toLowerCase() !== name.toLowerCase()
    ? `${name} (${ingredients})` : name;
  return m.instruction.trim() ? `${withStrength}: ${m.instruction.trim()}` : withStrength;
}

export function cardRows(profile: Profile, passport: Passport, prescribers: readonly Prescriber[], age: number | null): CardRow[] {
  const allergies = passport.allergies.state === 'listed' ? recorded(...passport.allergies.items)
    : fixed(passport.allergies.state === 'none_known' ? 'noKnownAllergies' : 'notRecorded');
  const contact = profile.emergencyContact?.trim();
  const blood = profile.bloodGroup?.trim();
  const rows: CardRow[] = [
    { label: 'name', value: recorded(profile.name) },
    { label: 'age', value: age !== null ? recorded(String(age)) : fixed('notRecorded') },
    { label: 'bloodGroup', value: blood ? recorded(blood) : fixed('notRecorded') },
    { label: 'allergies', value: allergies, alert: true },
  ];
  // As on the emergency card: an allergy conflict in full (the shared rules' words, as written), the
  // other findings counted. They are on the passport.
  const findings = passportFindings(passport);
  const conflicts = allergyFindings(findings);
  if (conflicts.length) rows.push({ label: 'allergyConflict', value: recorded(...conflicts.map((f) => `${f.title}. ${f.body}`)), alert: true });
  if (findings.length > conflicts.length) rows.push({ label: 'otherFindings', value: recorded(String(findings.length - conflicts.length)) });
  rows.push(
    { label: 'emergencyContact', value: contact ? recorded(contact) : fixed('notAdded') },
    { label: 'medicinesNow', value: listOr(passport.currentMedicines.map(medicineText), 'noneRecorded') },
  );
  if (passport.unconfirmed.length) rows.push({ label: 'notConfirmed', value: recorded(...passport.unconfirmed.map((u) => u.productName)) });
  rows.push(
    { label: 'conditions', value: listOr(passport.conditions, 'noneRecorded') },
    { label: 'doctors', value: listOr(prescribers.map((d) => [d.name, d.specialty].filter(Boolean).join(', ')), 'noneRecorded') },
  );
  return rows;
}
