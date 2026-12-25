// Ask without AI: the questions a family asks most about one person, answered from the profile on
// this device, by fixed patterns. Allergies, blood group, the next visit, and the medicines marked
// as stopped. Short, factual sentences that say "in CareVault"; never advice, and nothing is sent.
// Shared by the real services and the mock, so both answer the same way.
import type { AskAnswer, HealthEntry, Prescriber, RoutineEvent, RoutineMedicine, Visit } from './types';

export interface AskFactsData {
  bloodGroup: string | null | undefined;
  health: readonly HealthEntry[];
  nextVisit: Visit | null;
  prescribers: readonly Prescriber[];
  routine: readonly RoutineMedicine[];
  events: readonly RoutineEvent[];
}

const normalize = (q: string) => q.toLowerCase().replace(/[^a-z0-9+\s-]/g, ' ').replace(/\s+/g, ' ').trim();

/** A question about what to do is not a question about what was recorded. */
const ASKS_WHAT_TO_DO = /\b(?:should|can|could|may|must|is it ok|is it safe|safe to|okay to|ok to)\b/;
const STOPPED = /\b(?:stopped|discontinued|no longer (?:takes?|taking|on)|not taking any ?more|stopped taking|old medicines?|past medicines?|previous medicines?)\b/;
const ALLERGY = /\ballerg(?:y|ies|ic)\b/;
/** "Allergy test report" is a record to find, not the recorded allergies. */
const ALLERGY_RECORD = /\b(?:tests?|reports?|results?|panel|ige|documents?|records?)\b/;
const BLOOD_GROUP = /\bblood (?:group|type)\b/;
const NEXT_VISIT = /\b(?:next|upcoming|coming)\s+(?:visit|appointment|review|consultation|check ?-?up|follow ?-?up)\b|\bwhen is (?:the |his |her |my )?(?:visit|appointment|review)\b/;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-08-05…' → '5 Aug 2026'. */
const day = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

const answer = (interpretedAs: string, text: string, medicines: RoutineMedicine[] = []): AskAnswer => ({
  understood: true, kind: 'facts', interpretedAs, query: null, documents: [], questions: [], medicines, text,
});

function stoppedAnswer(question: string, data: AskFactsData): AskAnswer {
  const named = data.routine.filter((m) => {
    const first = m.productName.toLowerCase().split(/\s+/)[0];
    return (first.length >= 4 && new RegExp(`\\b${first}\\b`).test(question))
      || m.ingredients.some((i) => i.name.length >= 4 && question.includes(i.name.toLowerCase()));
  });
  const stopped = data.routine
    .filter((m) => m.status === 'stopped' && (named.length === 0 || named.some((n) => n.id === m.id)))
    .sort((a, b) => a.productName.localeCompare(b.productName));
  const when = (m: RoutineMedicine) => data.events
    .filter((e) => e.medicineId === m.id && e.type === 'stopped')
    .map((e) => e.at)
    .sort()
    .at(-1);
  if (stopped.length === 0) {
    return answer('Medicines recorded as stopped', named.length
      ? `${named.map((m) => m.productName).join(', ')}: not recorded as stopped in CareVault.`
      : 'No medicine is recorded as stopped in CareVault.');
  }
  const list = stopped.map((m) => { const at = when(m); return at ? `${m.productName} (stopped ${day(at)})` : m.productName; });
  return answer('Medicines recorded as stopped', `Recorded as stopped in CareVault: ${list.join(', ')}.`, stopped);
}

/**
 * The answer to a question about the person's allergies, blood group, next visit or stopped
 * medicines, from what is recorded on this device; null for any other question.
 */
export function factAnswer(question: string, data: AskFactsData): AskAnswer | null {
  const q = normalize(question);
  if (!q || ASKS_WHAT_TO_DO.test(q)) return null;
  // The questions saved for a visit have their own answer.
  if (/\bquestions?\b/.test(q)) return null;

  if (STOPPED.test(q)) return stoppedAnswer(q, data);

  if (ALLERGY.test(q) && !ALLERGY_RECORD.test(q)) {
    const allergies = data.health.filter((h) => h.kind === 'allergy');
    const listed = allergies.filter((h) => !h.noneKnown && h.text.trim()).map((h) => h.text.trim());
    if (listed.length) return answer('Allergies recorded', `Allergies recorded in CareVault: ${listed.join('; ')}.`);
    if (allergies.some((h) => h.noneKnown)) return answer('Allergies recorded', 'Recorded in CareVault: no known allergies.');
    return answer('Allergies recorded', 'No allergy is recorded in CareVault.');
  }

  if (BLOOD_GROUP.test(q)) {
    const group = data.bloodGroup?.trim();
    return answer('Blood group recorded', group ? `Blood group recorded in CareVault: ${group}.` : 'No blood group is recorded in CareVault.');
  }

  if (NEXT_VISIT.test(q)) {
    const visit = data.nextVisit;
    if (!visit) return answer('The next visit saved', 'No upcoming visit is saved in CareVault.');
    // The time as it was saved, on the visit's own clock.
    const time = /T(\d{2}:\d{2})/.exec(visit.at)?.[1];
    const doctor = data.prescribers.find((p) => p.id === visit.prescriberId)?.name;
    return answer('The next visit saved', `Next visit saved in CareVault: ${day(visit.at)}${time ? ` at ${time}` : ''}${doctor ? `, with ${doctor}` : ''}.`);
  }
  return null;
}
