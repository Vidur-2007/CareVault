// The steps of the guided tour: the README's first release story and the strongest features, in
// the order a first-time visitor would meet them, against the invented sample family.

export interface TourStep {
  title: string;
  /** One short line for the tour bar: what to notice on the screen. */
  notice: string;
  /** One or two plain sentences: what to look at, and why it matters. */
  body: string;
  /** The real screen this step is about. */
  go: { to: string; label: string; state?: unknown };
  /** A second place worth a look. */
  more?: { to: string; label: string };
  /** A sample file to add in this step. */
  file?: { href: string; name: string };
  /**
   * The step carries on in the screen the previous step opened (the review follows the check), so
   * Next in the tour bar does not open another screen. Back still opens `go`.
   */
  continues?: boolean;
  /** Said only when this site's server reports that links can open once only (GET /api/health). */
  whenOpenOnce?: string;
}

/** The step's text, with the once-only sentence only when the server offers such links. */
export function stepBody(step: TourStep, openOnce: boolean): string {
  return openOnce && step.whenOpenOnce ? `${step.body} ${step.whenOpenOnce}` : step.body;
}

/** The record question and the question for the doctor, as typed in Ask. */
export const RECORD_QUESTION = 'Latest lipid profile';
export const DOCTOR_QUESTION = 'Should he stop amlodipine?';

const ask = (q: string) => `/ask?q=${encodeURIComponent(q)}`;

export const TOUR_STEPS: readonly TourStep[] = [
  {
    title: 'Meet the sample family',
    notice: 'Two invented people, kept apart: choose Ramesh.',
    body: 'Each visit starts with “Who are you looking after today?”. Ramesh (71) and Lakshmi (68) are invented, and their records, medicines and share links never mix.',
    go: { to: '/profiles', label: 'Choose a profile', state: { from: '/tour' } },
  },
  {
    title: 'Add a prescription that is hard to read',
    notice: 'The strength “7? mg” is flagged beside the original: correct it to 75 mg.',
    body: 'Add Dr. Rao’s prescription of 13 November. The Aspirin strength reads “7? mg”, so it is shown beside the original for you to check, and nothing unchecked reaches the medicines.',
    go: { to: '/records/add', label: 'Add a record' },
    file: { href: '/sample-docs/rx-rao-2026-11-13.pdf', name: 'rx-rao-2026-11-13.pdf' },
  },
  {
    title: 'Review what the prescription changes',
    notice: 'Answer “Yes” for Telmisartan and skip the rest: only Telmisartan changes.',
    body: 'The prescription is compared with what Ramesh actually takes, one question per difference. Answer that he has started Telmisartan 80 mg and skip the other two: only Telmisartan changes, and it can be undone.',
    go: { to: '/records', label: 'Open Records' },
    continues: true,
  },
  {
    title: 'The passport and the emergency card',
    notice: 'Opens without a connection, with 112, 108 and 911 one tap away.',
    body: 'The passport lists each medicine with where it came from and when it was last confirmed. The emergency card puts the essentials on one small card, with 112 and 108 (India) and 911 (US and Canada), and opens without a connection.',
    go: { to: '/passport/emergency', label: 'Open the emergency card' },
    more: { to: '/passport', label: 'Open the passport' },
  },
  {
    title: 'Ask about the records',
    notice: `Ask “${RECORD_QUESTION}”, then open “How this answer was found”.`,
    body: `Ask “${RECORD_QUESTION}”: the answer links to the report itself. “How this answer was found” shows each step as it runs, and with AI on, Ask first shows the exact text that would leave the device, with Ramesh written as Patient A.`,
    go: { to: ask(RECORD_QUESTION), label: 'Open Ask' },
  },
  {
    title: 'Ask what only a doctor can answer',
    notice: `Ask “${DOCTOR_QUESTION}”: it is saved for the doctor, never answered.`,
    body: `Ask “${DOCTOR_QUESTION}”. CareVault never answers whether to start, stop or change a medicine: the question is caught on this device, nothing is sent, and one tap saves it for the next visit with Dr. Rao.`,
    go: { to: ask(DOCTOR_QUESTION), label: 'Open Ask' },
  },
  {
    title: 'Share by QR, for a limited time',
    notice: 'Press Share with QR: you choose how long the link lasts.',
    body: 'On the passport, Share with QR saves a numbered snapshot and makes a link that lasts from 10 minutes to 1 day; you choose. Everything is encrypted on the phone first, and the key is only in the link.',
    whenOpenOnce: 'This server can also make a link that opens once only.',
    go: { to: '/passport', label: 'Open the passport' },
  },
  {
    title: 'What left the device, and a backup',
    notice: 'Every send is listed with its time and counts, never a medical value.',
    body: 'Privacy activity lists each time something left this device (Ask, cloud reading, share links) with counts and times, never a medical value. Backup saves everything in one file locked with your passphrase, and Lock and encrypt (Settings) keeps the records on this device encrypted.',
    go: { to: '/settings/activity', label: 'Open Privacy activity' },
    more: { to: '/settings#backup', label: 'Open Backup' },
  },
];
