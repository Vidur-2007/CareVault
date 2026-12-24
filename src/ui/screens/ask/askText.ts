// Wording for Ask (UI spec 4.12). Pure. Answers come from records.ask, which parses the question
// with fixed rules: there is no model and no chat history.
import type { DocumentRecord, Prescriber, Profile } from '../../../contract/types';
import { formatDate } from '../../lib/format';
import { KIND_LABEL, sourceLabel } from '../../lib/labels';
import { pronounsFor } from '../../lib/pronouns';

export const NOT_UNDERSTOOD = 'CareVault can search your records by test, doctor, place and date. Try:';

/** The example chips, with the medicines question in the profile's words. */
export function examples(profile: Pick<Profile, 'relation'>): string[] {
  let medicines: string;
  if (profile.relation === 'Myself') medicines = 'What medicines do I take?';
  else {
    const p = pronounsFor(profile.relation);
    medicines = p.subject === 'they' ? 'What medicines do they take?' : `What medicines does ${p.subject} take?`;
  }
  return [
    'Latest lipid profile',
    'Prescriptions from the cardiologist',
    'Last three HbA1c reports',
    'What questions did I save?',
    medicines,
  ];
}

/** For a person with no records yet: what CareVault's library can explain on this device. */
export const GENERAL_EXAMPLES = ['What is HbA1c?', 'What is a lipid profile?', 'What does TSH stand for?'];

/** "Looking for: latest report with Lipid profile". */
export function lookingFor(interpretedAs: string): string {
  const s = interpretedAs.trim();
  return s ? `Looking for: ${s[0].toLowerCase()}${s.slice(1)}` : '';
}

/** Date, facility (or doctor) and source of a result: "12 Nov 2026 · Lakeside Diagnostics · uploaded PDF". */
export function resultMeta(doc: DocumentRecord, prescribers: Pick<Prescriber, 'id' | 'name'>[]): string {
  const when = doc.clinicalDate ? formatDate(doc.clinicalDate) : 'Date not known';
  const where = doc.facility ?? prescribers.find((p) => p.id === doc.prescriberId)?.name ?? null;
  return [when, where, sourceLabel(doc)].filter(Boolean).join(' · ');
}

export const kindLabel = (doc: Pick<DocumentRecord, 'kind'>) => KIND_LABEL[doc.kind];

/** The banner while the matching records are with the assistant's AI model. */
export const ASSISTANT_SENDING = 'Sending the matching records to the AI model';
/** The banner while only the masked question is with Gemini. */
export const GENERAL_SENDING = 'Sending the masked question to Gemini';
/** After this long without an answer, the model is probably starting up. */
export const ASSISTANT_SLOW_MS = 10_000;
/** The private model on Modal scales to zero: its first answer waits for it to start. */
export const ASSISTANT_STARTING = 'Starting the private model — the first answer can take up to a few minutes. Your question is kept.';
/** Any other slow answer. */
export const ASSISTANT_WAITING = 'Still waiting for the answer. Your question is kept.';

/** "0:42", "3:05": how long the answer has been awaited. */
export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Public health sources a general answer may link to. A model writes its sources (server/ask.ts
// asks for names, never addresses), so an address it writes is a link only on one of these sites.
const SOURCE_HOSTS = [
  'who.int', 'nhs.uk', 'nice.org.uk', 'medlineplus.gov', 'nih.gov', 'cdc.gov', 'fda.gov', 'cancer.gov', 'mohfw.gov.in', 'icmr.gov.in',
  'nhp.gov.in', 'healthdirect.gov.au', 'ema.europa.eu', 'mayoclinic.org', 'clevelandclinic.org',
];

/**
 * A source the model named, as a link when it is an https address on a public health site above,
 * with no name, password or port in it; otherwise null, and the source is shown as plain text.
 */
export function sourceLink(text: string): URL | null {
  if (!/^https:\/\//i.test(text.trim())) return null;
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return SOURCE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? url : null;
}

/** A phone number someone typed, as a tel: link, or null when it is not one. */
export function telHref(text: string | null): string | null {
  const digits = (text ?? '').replace(/[^\d+]/g, '');
  return /^\+?\d{6,15}$/.test(digits) ? `tel:${digits}` : null;
}

/** Said first when the model's own safety check (triage), not the device's, raised the flag. */
export const MODEL_URGENT = 'The assistant thinks this may be an emergency.';
export const MODEL_FOR_DOCTOR = 'The assistant thinks this needs a doctor’s judgement, so its answer is not shown.';
