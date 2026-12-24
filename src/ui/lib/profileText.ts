// Short descriptions of a profile, shared by the profile menu and the profile chooser.
import type { Profile } from '../../contract/types';
import { ageFrom } from './format';
import { todayForProfile } from './today';

/** "Father, 68". The age uses the device date (todayFor), as for every profile. */
export function profileSubtitle(p: Profile): string {
  const age = ageFrom(p.birthYear, todayForProfile(p.id));
  return age === null ? p.relation : `${p.relation}, ${age}`;
}

/** "Looked after by Anjali (daughter)", or null when the person keeps their own records. */
export function caregiverLine(p: Profile): string | null {
  if (!p.caregiverName.trim()) return null;
  const relation = p.caregiverRelation.trim();
  return `Looked after by ${p.caregiverName.trim()}${relation ? ` (${relation})` : ''}`;
}
