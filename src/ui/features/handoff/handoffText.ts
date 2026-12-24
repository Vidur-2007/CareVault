// The handover note as plain text, for pasting into a chat. It carries this person's details only:
// names of the other people on this device are taken out, even from the typed notes.
import { EMERGENCY_NUMBERS } from '../../../contract/askSafety';
import { INTERACTIONS_NOT_CHECKED } from '../../../contract/medicineSafety';
import type { PassportFinding, Profile } from '../../../contract/types';
import { formatDate, formatTime, formatWeekday, formatWeekdayDate } from '../../lib/format';
import type { HandoverNote } from './handoffData';
import { TODAY_LABEL } from './handoffData';

const FINDING_LABEL: Record<PassportFinding['kind'], string> = {
  allergy: 'Allergy: ', duplicate: 'Same ingredient: ', caution: 'Caution: ', not_checked: 'Not checked: ', flag: 'Flag: ',
};

export const HANDOVER_CLOSING = 'Made in CareVault from what the family recorded. It is not a clinical record and gives no medical advice. For questions about the medicines, ask the doctor or a pharmacist.';

export const OTHER_PERSON = 'another family member';

export interface HandoverExtras {
  by: string;
  to: string;
  notes: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Takes the names of the other profiles out of the text: each full name, and each first name that is
 * not also part of this person's name (two people of one family often share the surname).
 */
export function withoutOtherNames(text: string, self: Pick<Profile, 'id' | 'name'>, profiles: readonly Pick<Profile, 'id' | 'name'>[]): string {
  const own = new Set(self.name.toLowerCase().split(/\s+/).filter(Boolean));
  const names = profiles
    .filter((p) => p.id !== self.id && p.name.trim())
    .flatMap((p) => {
      const full = p.name.trim();
      const first = full.split(/\s+/)[0];
      return first.length >= 2 && !own.has(first.toLowerCase()) && first !== full ? [full, first] : [full];
    })
    .filter((n) => n.toLowerCase() !== self.name.trim().toLowerCase())
    // Longer names first, so a full name goes before its first name.
    .sort((a, b) => b.length - a.length);
  return names.reduce((out, n) => out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(n)}(?![\\p{L}\\p{N}])`, 'giu'), OTHER_PERSON), text);
}

const list = (items: string[], none: string) => (items.length ? items.join(', ') : none);

export function handoverText(note: HandoverNote, extras: HandoverExtras): string {
  const lines: string[] = [];
  const add = (...l: string[]) => lines.push(...l);
  const section = (title: string) => add('', `*${title}*`);

  add(`*Handover note: ${note.name}${note.age !== null ? `, ${note.age}` : ''}*`);
  add(`Prepared ${formatDate(note.today)}, from what is recorded.`);
  const by = extras.by.trim();
  const to = extras.to.trim();
  if (by || to) add([by && `Handed over by: ${by}`, to && `To: ${to}`].filter(Boolean).join(' · '));

  section('Who');
  add(`Blood group: ${note.bloodGroup ?? 'Not recorded'}`);
  add(`Allergies: ${note.allergies}`);
  add(`Conditions: ${list(note.conditions, 'None recorded')}`);
  add(`Emergency contact: ${note.emergencyContact ?? 'Not added'}`);
  add(`Doctors: ${note.doctors.length ? note.doctors.join('; ') : 'None recorded'}`);
  add(`Emergency numbers: ${EMERGENCY_NUMBERS.map((n) => `${n.number} (${n.label})`).join(', ')}`);

  section(`Medicines by time of day · today, ${formatWeekdayDate(note.today)}`);
  if (note.routine.length === 0 && note.asNeeded.length === 0 && note.noTime.length === 0) add('No medicine is recorded as taken.');
  for (const part of note.routine) {
    add(`${part.part}:`);
    for (const r of part.rows) {
      const extra = [r.when, r.days, r.timeConfirmed ? null : 'time not confirmed', TODAY_LABEL[r.today].toLowerCase()].filter(Boolean).join(' · ');
      add(`- ${r.productName}: ${r.instruction} (${extra})`);
    }
  }
  if (note.asNeeded.length) {
    add('Only when needed:');
    for (const m of note.asNeeded) add(`- ${m.productName}: ${m.instruction} (${m.loggedToday === 0 ? 'none logged today' : `logged ${m.loggedToday} ${m.loggedToday === 1 ? 'time' : 'times'} today`})`);
  }
  if (note.noTime.length) {
    add('No time set:');
    for (const m of note.noTime) add(`- ${m.productName}: ${m.instruction}`);
  }

  section(`Running out in the next ${note.runningOutDays} days`);
  if (note.runningOut.length === 0) add('Nothing is recorded as running out.');
  for (const r of note.runningOut) add(`- ${r.productName}: ${r.text}`);

  section('What changed recently');
  if (note.changes.length === 0) add('No medicine change recorded in the last 14 days.');
  for (const c of note.changes) add(`- ${c.label}: ${c.text} (${formatDate(c.on)})`);
  if (note.records.length) {
    add('Records from the last 14 days:');
    for (const r of note.records) add(`- ${r.title}, ${r.kind.toLowerCase()}, ${r.date ? formatDate(r.date) : `date not known, added ${formatDate(r.addedOn)}`}`);
  }
  add(note.visit
    ? `Next visit: ${formatWeekday(note.visit.at)}, ${formatDate(note.visit.at)} at ${formatTime(note.visit.at)}${note.visit.doctor ? ` with ${note.visit.doctor}` : ''}`
    : 'Next visit: none planned');

  section('Open items');
  add(`Current use not confirmed: ${list(note.unconfirmed, 'none')}`);
  if (note.findings.length === 0) add('Safety findings: none found by the checks');
  for (const f of note.findings) {
    add(`${FINDING_LABEL[f.kind]}${f.kind === 'not_checked' || !f.body ? (f.kind === 'not_checked' ? f.body : f.title) : `${f.title}. ${f.body}`}`);
    if (f.source) add(`  Source: ${f.source.name}`);
  }
  add(INTERACTIONS_NOT_CHECKED);
  if (note.questions.length) {
    add('Questions saved for the doctor:');
    note.questions.forEach((q, i) => add(`${i + 1}. ${q}`));
  } else add('Questions saved for the doctor: none');

  const notes = extras.notes.trim();
  if (notes) {
    section('Notes from me');
    add(notes);
  }

  add('', HANDOVER_CLOSING);
  return lines.join('\n');
}
