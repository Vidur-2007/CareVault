// Ask's privacy router: where a question is answered, and why, in plain words. Pure: plain data
// in, a decision out. The two safety checks (contract/askSafety.ts: a possible emergency, a request
// for the doctor's judgement) and a question asked back (askClarify.ts) run before it and stop
// everything; only a question that passed them is routed here.
//
//  - A question about this person's records: the model on this device when it was turned on and
//    is ready (nothing leaves the device); otherwise the private model on Modal, with the records
//    masked, when the server has one and AI is on; otherwise the search on this device.
//  - A general health question (about a condition, test or medicine in general): Gemini, with only
//    the masked question and never a record, when the server has it and AI is on; otherwise the
//    library bundled with the app, when it has an answer; otherwise it says so.
import type { RouteAttempt, ServerRoute } from './askCloud';
import type { AskAnswer } from './types';

export type QuestionKind = 'record' | 'general';

/** The on-device model's state (ui/lib/localModel.ts), by kind. */
export type OnDeviceKind = 'unsupported' | 'off' | 'downloading' | 'ready' | 'error';

export type Route =
  /** The model in this browser answered from the records. Nothing was sent. */
  | 'device-model'
  /** Masked records went to the server's private model (Modal), or Gemini on an older server. */
  | 'server-records'
  /** The search on this device answered. Nothing was sent. */
  | 'device-search'
  /** Only the masked question went to Gemini. No records. */
  | 'gemini'
  /** The library bundled with the app answered. Nothing was sent. */
  | 'library'
  /** A general question nothing here can answer. Nothing was sent. */
  | 'general-unavailable';

export interface RouteInput {
  kind: QuestionKind;
  /** downloaded: its files are already in this browser, so it loads in seconds when asked. */
  onDevice: { enabled: boolean; state: OnDeviceKind; downloaded?: boolean };
  server: {
    /** POST /api/ask answers (health.assistant). */
    records: boolean;
    /** POST /api/ask/general answers (health.general). */
    general: boolean;
    /** Which model answers record questions: 'qwen' on Modal, or 'gemini' on an older server. */
    model: 'qwen' | 'gemini' | null;
    /** The site wants its AI access code first. */
    signInNeeded: boolean;
  };
  /** The family turned AI on (settings.assistantAllowed). */
  allowed: boolean;
  /** "Search this device only" was chosen for now. */
  deviceOnly?: boolean;
  /** The bundled library has cards for this general question. */
  library: boolean;
  /**
   * The search on this device has the whole answer: the questions saved for the visit. A list the
   * family wrote needs no model, and a model's safety flag must not hide it.
   */
  savedQuestions?: boolean;
}

export interface RouteDecision {
  kind: QuestionKind;
  route: Route;
  /** Why, in plain words, as said once it is done ("…went to…"). */
  reason: string;
  /** Why, before anything is sent ("…will go to…"). The same as reason when nothing is sent. */
  plan: string;
  /** What leaves the device. */
  sends: 'nothing' | 'masked-records' | 'masked-question';
  /** AI could answer once it is allowed (or signed in): the offer to show, if any. */
  offer: QuestionKind | null;
}

// ---------- which kind of question ----------

// "What is…", "Tell me about…", "Side effects of…", "How does … work": about a condition, a test
// or a medicine in general, with the topic after the opening words.
const GENERAL_LEAD = /^(?:what is|whats|what s|what are|what does|what do|what causes|what can cause|how does|how do|explain|tell me about|define|meaning of|information about|info on|side effects of|symptoms of|signs of|causes of|risk factors (?:for|of))\b\s*(.+)$/;
// "How is dengue treated?", "Is TB contagious?", "Can diabetes be cured?": the topic inside.
const GENERAL_ABOUT = /^(?:how (?:is|are) (.+) (?:treated|diagnosed|spread|caused|prevented|managed|transmitted|passed on)|(?:is|are) (.+) (?:contagious|infectious|hereditary|genetic|curable|preventable)|can (.+) be (?:cured|prevented|treated|reversed|controlled|managed|avoided))$/;
// Forms that only ever ask how a condition behaves, never for anyone's own value: a test found in
// the records ("can high cholesterol be prevented") does not make them about this person.
const ABOUT_A_CONDITION = /^(?:what causes|what can cause|symptoms of|signs of|causes of|risk factors (?:for|of))\b/;
// About this person: their own results, reports and medicines, a pronoun or a relation, in English
// or Hinglish ("uski", "papa", "mera").
const PERSONAL = /\b(?:my|his|her|their|our|me|him|he|she|they|i|we|us|dad|mom|mum|father|mother|papa|mummy|amma|appa|nana|nani|dada|dadi|son|daughter|wife|husband|grandma|grandpa|patient|uska|uski|uske|unka|unki|unke|mera|meri|mere|hamara|hamari|hamare|iska|iski|iske|inka|inki|inke|apna|apni|apne|aapka|aapki|aapke|last|latest|recent|previous|current|result|results|report|reports|record|records|value|values|reading|readings|was|were|prescriptions?|prescribed|saved|visit|visits|say|says|said|taking|taken|took)\b/;
const normalize = (text: string) => text.toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Texting spellings of the opening words, and the Hinglish "BP kya hota hai" ("what is BP").
const OPENING_SPELLINGS: readonly [RegExp, string][] = [
  [/^(?:wat|wht|whta|waht|wut) (?=is|are|does|do|causes)/, 'what '],
  [/^(?:wats|whts) /, 'whats '],
  [/^(?:hw|hou) (?=is|are|does|do)/, 'how '],
];
const HINGLISH_DEFINITION = /^(.+?) (?:kya|kyaa|kia) (?:hota|hoti|hote) (?:hai|he|h|hain|hai\?)$|^(.+?) (?:ka|ki|ke) (?:matlab|meaning) (?:kya|kyaa) (?:hai|he|h|hota hai)$|^(.+?) (?:kise|kisko) (?:kehte|kahte) (?:hain|hai|he)$/;

/**
 * The question in the general form the device knows, when it is one: "wat is hba1c" → "what is
 * hba1c", "BP kya hota hai" → "what is bp". Anything else is returned as it was (normalised).
 */
export function asGeneralQuestion(question: string): string {
  let text = normalize(question);
  for (const [pattern, by] of OPENING_SPELLINGS) text = text.replace(pattern, by);
  const hinglish = HINGLISH_DEFINITION.exec(text);
  const topic = hinglish ? (hinglish[1] ?? hinglish[2] ?? hinglish[3]) : null;
  return topic ? `what is ${topic}` : text;
}

/** Worded as a general health question, with nothing that points at this person. */
export function looksGeneral(question: string, ctx: { firstName?: string } = {}): boolean {
  const text = asGeneralQuestion(question);
  const lead = GENERAL_LEAD.exec(text);
  const about = lead ? null : GENERAL_ABOUT.exec(text);
  const topic = lead?.[1] ?? about?.slice(1).find(Boolean);
  if (!topic?.trim()) return false;
  // "Tell me about…" is not about "me".
  if (PERSONAL.test(text.replace(/^tell me about\b/, ''))) return false;
  return !(ctx.firstName && normalize(ctx.firstName) && new RegExp(`\\b${escape(normalize(ctx.firstName))}\\b`).test(text));
}

/** The search on this device found something in this person's records for the question. */
function foundInRecords(local: AskAnswer): boolean {
  if (!local.understood) return false;
  if (local.labs && local.labs.results.length > 0) return true;
  if (local.kind === 'documents') return local.documents.length > 0;
  if (local.kind === 'routine') return local.medicines.length > 0;
  if (local.kind === 'questions') return local.questions.length > 0;
  // Allergies, blood group, the next visit, the stopped medicines: about this person, recorded or not.
  if (local.kind === 'facts') return true;
  return false;
}

/**
 * A record question or a general one. A question that names something on this person's records (a
 * medicine on the list, taken or stopped, a saved doctor, a place on a record: the device search
 * says so in onRecords) is a record question however it is worded: "what is pantoprazole" says
 * what the person took. Then the wording: only a general form with nothing pointing at the person
 * is general, and the library's answer on this device counts only then. A general "what is…" the
 * search found in the records ("what is the hba1c") stays with them, unless it only asks how a
 * condition behaves ("how is dengue treated", "can high cholesterol be prevented"). Anything
 * unclear is a record question: it stays with this person's own records and is never sent to Gemini.
 */
export function classifyQuestion(question: string, local: AskAnswer | null | undefined, ctx: { firstName?: string } = {}): QuestionKind {
  if (local?.onRecords?.length) return 'record';
  if (!looksGeneral(question, ctx)) return 'record';
  if (local?.kind === 'library') return 'general';
  if (!local || !foundInRecords(local)) return 'general';
  const text = asGeneralQuestion(question);
  return GENERAL_ABOUT.test(text) || ABOUT_A_CONDITION.test(text) ? 'general' : 'record';
}

/** The library has something to show for this general question: at least one card. */
export const libraryAnswers = (local: AskAnswer | null | undefined) => local?.kind === 'library' && (local.library?.cards.length ?? 0) > 0;

// ---------- where it goes ----------

const RECORDS = 'About this person’s records';
const GENERAL = 'A general health question';
const NOTHING = 'nothing was sent';

/** Why the model on this device did not answer, as a clause: "this browser can’t run the on-device model". */
function whyNotOnDevice(onDevice: RouteInput['onDevice']): string {
  if (onDevice.state === 'unsupported') return 'this browser can’t run the on-device model';
  if (!onDevice.enabled) return 'the on-device model is off';
  if (onDevice.state === 'off') return 'the on-device model isn’t downloaded yet';
  if (onDevice.state === 'downloading') return 'the on-device model is still downloading';
  if (onDevice.state === 'error') return 'the on-device model could not start';
  return 'the on-device model is not ready';
}

/** Where masked records go: the private model on Modal, or Gemini on an older server. */
const recordsTo = (model: RouteInput['server']['model']) => (model === 'gemini' ? 'Google Gemini' : 'the private model on Modal');

/** Why AI was not asked, as a clause. */
function whyNoAi(input: RouteInput, available: boolean): string {
  if (!available) return 'there is no AI model to ask here';
  if (input.deviceOnly) return 'you chose this device only';
  if (input.server.signInNeeded) return 'the AI access code is needed first';
  return 'AI is not turned on';
}

const same = (d: Omit<RouteDecision, 'plan'>): RouteDecision => ({ ...d, plan: d.reason });

/** Where the question goes, and why. Pure: the screen gives it what it knows now. */
export function decideRoute(input: RouteInput): RouteDecision {
  const canAsk = input.allowed && !input.server.signInNeeded && !input.deviceOnly;
  if (input.kind === 'record') {
    if (input.savedQuestions) {
      return same({ kind: 'record', route: 'device-search', sends: 'nothing', offer: null, reason: `${RECORDS}: the questions saved for the visit are on this device, so ${NOTHING}.` });
    }
    // Turned on and ready, or turned on with its files already here: it loads in seconds, and
    // the question waits for it with the progress shown.
    const loads = input.onDevice.downloaded === true && (input.onDevice.state === 'off' || input.onDevice.state === 'downloading');
    if (input.onDevice.enabled && (input.onDevice.state === 'ready' || loads)) {
      return same({ kind: 'record', route: 'device-model', sends: 'nothing', offer: null, reason: `${RECORDS}, answered on this device: ${NOTHING}.` });
    }
    const offer = input.server.records && !canAsk ? 'record' : null;
    if (input.server.records && canAsk) {
      const to = recordsTo(input.server.model);
      const why = whyNotOnDevice(input.onDevice);
      return {
        kind: 'record', route: 'server-records', sends: 'masked-records', offer: null,
        reason: `${RECORDS}; ${why}, so masked records went to ${to}.`,
        plan: `${RECORDS}; ${why}, so masked records will go to ${to} once you send them.`,
      };
    }
    return same({ kind: 'record', route: 'device-search', sends: 'nothing', offer, reason: `${RECORDS}, searched on this device: ${whyNoAi(input, input.server.records)}, so ${NOTHING}.` });
  }

  const offer = input.server.general && !canAsk ? 'general' : null;
  if (input.server.general && canAsk) {
    return {
      kind: 'general', route: 'gemini', sends: 'masked-question', offer: null,
      reason: `${GENERAL}, so only the masked question went to Gemini, with no records.`,
      plan: `${GENERAL}, so only the masked question will go to Gemini once you send it, with no records.`,
    };
  }
  const why = !input.server.general ? 'Gemini isn’t set up here' : whyNoAi(input, true);
  if (input.library) {
    return same({ kind: 'general', route: 'library', sends: 'nothing', offer, reason: `${GENERAL}; ${why}, so it was answered from the library bundled with the app: ${NOTHING}.` });
  }
  return same({ kind: 'general', route: 'general-unavailable', sends: 'nothing', offer, reason: `${GENERAL}; ${why} and the bundled library has nothing on it, so ${NOTHING}.` });
}

/** When the server could not answer: what is shown instead, and why. */
export function afterFailure(decision: RouteDecision, cause: 'off' | 'error' | 'cancelled' | 'empty', library: boolean): RouteDecision {
  const why = cause === 'cancelled' ? 'you chose not to send it' : cause === 'empty' ? 'there are no records to answer from yet' : decision.kind === 'record'
    ? (cause === 'off' ? 'the server’s AI model isn’t set up' : 'the server’s AI model couldn’t answer')
    : (cause === 'off' ? 'Gemini isn’t set up on this server' : 'Gemini couldn’t answer');
  if (decision.kind === 'record') {
    return same({ kind: 'record', route: 'device-search', sends: cause === 'cancelled' || cause === 'empty' ? 'nothing' : decision.sends, offer: null, reason: `${RECORDS}; ${why}, so the search on this device answered.` });
  }
  return library
    ? same({ kind: 'general', route: 'library', sends: cause === 'cancelled' ? 'nothing' : decision.sends, offer: null, reason: `${GENERAL}; ${why}, so it was answered from the library bundled with the app.` })
    : same({ kind: 'general', route: 'general-unavailable', sends: cause === 'cancelled' ? 'nothing' : decision.sends, offer: null, reason: `${GENERAL}; ${why}, and the bundled library has nothing on it.` });
}

/** What Ask says when a general question cannot be answered here. */
export const GENERAL_UNAVAILABLE = 'General health questions can’t be answered here, and CareVault’s library has nothing on this one. A doctor or pharmacist can help with it.';

// ---------- which model answered, and how long it took ----------

/** "6.2 s", "40 s", "2 min 5 s". */
export function formatDuration(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toFixed(1).replace(/\.0$/, '')} s`;
  if (s < 60) return `${Math.round(s)} s`;
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)} min${whole % 60 ? ` ${whole % 60} s` : ''}`;
}

/** "Qwen 7B" from "Qwen/Qwen2.5-7B-Instruct"; "Qwen" when the size is not in the name. */
function qwenName(model: string): string {
  const size = /(\d+(?:\.\d+)?)\s*b\b/i.exec(model.replace(/qwen\s*\d+(?:\.\d+)?/i, ''));
  return size ? `Qwen ${size[1]}B` : 'Qwen';
}

/**
 * Which model answered, as the trace names it: "On this device: Qwen2.5-1.5B", "Modal: Qwen 7B",
 * "Modal backup: Qwen 7B", "Gemini: gemini-2.5-flash". Without a route (an older server), the
 * model the server named in its health check.
 */
export function modelLabel(answered: { where: 'device'; model: string } | { where: 'server'; route?: ServerRoute; model?: 'qwen' | 'gemini' | null }): string {
  if (answered.where === 'device') return `On this device: ${answered.model || 'the on-device model'}`;
  const r = answered.route;
  if (r?.provider === 'qwen') return `Modal: ${qwenName(r.model)}`;
  if (r?.provider === 'qwen-backup') return `Modal backup: ${qwenName(r.model)}`;
  if (r?.provider === 'gemini') return r.model ? `Gemini: ${r.model}` : 'Gemini';
  if (answered.model === 'qwen') return 'Modal: Qwen 7B';
  if (answered.model === 'gemini') return 'Gemini';
  return 'The server’s AI model';
}

const ENDPOINT: Record<RouteAttempt['endpoint'], [string, string]> = {
  primary: ['Primary model', 'the primary model'],
  backup: ['Backup model', 'the backup'],
  gemini: ['Gemini', 'Gemini'],
};

/** "Primary model timed out after 40 s; answered by the backup in 6 s". '' without attempts. */
export function attemptsText(route: ServerRoute | undefined): string {
  const attempts = route?.attempts ?? [];
  if (attempts.length === 0) return '';
  const failed = attempts.filter((a) => a.outcome !== 'ok');
  const parts = failed.map((a) => {
    const [name] = ENDPOINT[a.endpoint];
    if (a.outcome === 'timeout') return `${name} timed out after ${formatDuration(a.ms)}`;
    if (a.outcome === 'unavailable') return `${name} was unavailable`;
    return `${name} failed after ${formatDuration(a.ms)}`;
  });
  const ok = attempts.find((a) => a.outcome === 'ok');
  if (ok) parts.push(failed.length ? `answered by ${ENDPOINT[ok.endpoint][1]} in ${formatDuration(ok.ms)}` : `Answered in ${formatDuration(ok.ms)}`);
  return parts.join('; ');
}
