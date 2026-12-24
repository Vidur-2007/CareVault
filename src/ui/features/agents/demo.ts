// "Try it": runs the device-side steps of Ask on a question, with the same pure functions Ask uses,
// and says which agents ran and where the run stopped. Read-only: no record is read, no service is
// called, no model is asked and nothing is sent. The person, doctors and places are a pretend
// family that exists only on this page.
import { clarifyQuestion } from '../../../contract/askClarify';
import { generalAnswer } from '../../../contract/askLibrary';
import { deidentify, maskedText, maskGeneralQuestion, type AskIdentity } from '../../../contract/askMask';
import { classifyQuestion, decideRoute, libraryAnswers, type QuestionKind, type RouteDecision, type RouteInput } from '../../../contract/askRouter';
import { EMERGENCY_CALL_TEXT, needsDoctor, URGENT_TEXT, urgentTopic, type UrgentTopic } from '../../../contract/askSafety';
import type { AskAnswer } from '../../../contract/types';
import type { ServerFeatures } from '../../lib/serverFeatures';
import type { AgentId } from './agents';

/** The pretend family: one person, a caregiver, two doctors, a relative and a place. */
export const PRETEND = {
  name: 'Ramesh Iyer',
  caregiverName: 'Anjali Iyer',
  prescribers: [
    { name: 'Dr. Kavita Rao', specialty: 'Cardiology' },
    { name: 'Dr. Suresh Menon', specialty: 'Diabetology' },
  ],
  otherProfiles: [{ id: 'pretend-lakshmi', name: 'Lakshmi Iyer' }],
  facilities: ['Sunrise Heart and Diabetes Clinic'],
  today: '2026-11-14',
} as const;

const identity: AskIdentity = {
  name: PRETEND.name,
  caregiverName: PRETEND.caregiverName,
  otherNames: PRETEND.otherProfiles.map((p) => p.name),
  facilities: PRETEND.facilities,
  prescribers: PRETEND.prescribers.map((p) => p.name),
};
const firstName = PRETEND.name.split(' ')[0];

/** What the pretend device has, for the router. this-server: what this site's server said it has. */
export type Setup = 'this-server' | 'ai-on' | 'on-device' | 'ai-off';

export const SETUPS: { value: Setup; label: string; detail: string }[] = [
  { value: 'this-server', label: 'This server now', detail: 'What this site’s server said it has a moment ago, with the family having turned AI on and no on-device model.' },
  { value: 'ai-on', label: 'AI turned on', detail: 'An example, not this server: a server with Qwen 7B on Modal and Gemini, the family turned AI on, and the on-device model is not set up.' },
  { value: 'on-device', label: 'On-device model ready', detail: 'An example: the family turned on the on-device model and it has loaded; AI on the server is on too.' },
  { value: 'ai-off', label: 'AI off', detail: 'An example: the server has its models, but the family has not turned AI on.' },
];

type Available = Omit<RouteInput, 'kind' | 'library'>;
const EXAMPLE_SERVER: Available['server'] = { records: true, general: true, model: 'qwen', signInNeeded: false };
const AVAILABLE: Record<Exclude<Setup, 'this-server'>, Available> = {
  'ai-on': { onDevice: { enabled: false, state: 'unsupported' }, server: EXAMPLE_SERVER, allowed: true },
  'on-device': { onDevice: { enabled: true, state: 'ready', downloaded: true }, server: EXAMPLE_SERVER, allowed: true },
  'ai-off': { onDevice: { enabled: false, state: 'off' }, server: EXAMPLE_SERVER, allowed: false },
};

/** The router's view of a server, from what GET /api/health said. */
export function serverInput(f: Pick<ServerFeatures, 'assistant' | 'general' | 'assistantModel' | 'aiSignInNeeded'>): Available['server'] {
  return { records: f.assistant, general: f.general, model: f.assistant ? f.assistantModel : null, signInNeeded: f.aiSignInNeeded };
}

const availableFor = (setup: Setup, live: Available['server'] | null): Available =>
  setup === 'this-server'
    ? { onDevice: { enabled: false, state: 'unsupported' }, server: live ?? { records: false, general: false, model: null, signInNeeded: false }, allowed: true }
    : AVAILABLE[setup];

export const SAMPLE_QUESTIONS = [
  'Should he stop amlodipine?',
  'What is HbA1c?',
  'Chest pain and sweating',
  'Latest lipid profile',
  'What was his sugar last month?',
  'What is a lipid profile? Dr. Rao at Sunrise Clinic, Chennai asked for one',
];

/**
 * ran: it ran and let the question through; stopped: the run ended here; would: it would run next
 * in Ask, but this page does not run it (it needs saved records, a model, or the family's Send);
 * skipped: not on this route.
 */
export type DemoStatus = 'ran' | 'stopped' | 'would' | 'skipped';

export const STATUS_TEXT: Record<DemoStatus, string> = {
  ran: 'Ran in the demo',
  stopped: 'The demo stopped here',
  would: 'Would run next in Ask',
  skipped: 'Not reached in the demo',
};

export interface DemoStep {
  agent: AgentId;
  status: DemoStatus;
  detail: string;
}

export interface DemoRun {
  question: string;
  steps: DemoStep[];
  /** The agent the run ended at on this page. */
  stoppedAt: AgentId;
  emergency?: { topic: UrgentTopic; text: string; call: string };
  kind?: QuestionKind;
  decision?: RouteDecision;
  /** What would be sent, masked on this device: only for the routes that send. */
  masked?: { to: 'Gemini' | 'Qwen 7B on Modal'; question: string; counts: string; withRecords: boolean };
}

const ANSWERERS: AgentId[] = ['device-model', 'modal-model', 'gemini', 'library', 'device-search'];
const ANSWERER_OF: Record<RouteDecision['route'], AgentId | null> = {
  'device-model': 'device-model',
  'server-records': 'modal-model',
  'device-search': 'device-search',
  gemini: 'gemini',
  library: 'library',
  'general-unavailable': null,
};

/** The steps after `from`, none of them run. */
function rest(from: AgentId, steps: DemoStep[]): DemoStep[] {
  const order: AgentId[] = ['emergency', 'doctor', 'ask-back', 'router', 'masking', 'preview', ...ANSWERERS, 'answer-check', 'trace'];
  const done = new Set(steps.map((s) => s.agent));
  return [...steps, ...order.slice(order.indexOf(from) + 1).filter((a) => !done.has(a)).map((agent) => ({ agent, status: 'skipped' as const, detail: 'Not reached.' }))];
}

/** Runs the device-side steps of Ask on `raw`, as the Ask screen orders them. Pure. */
/** live: this server's answer, for the this-server setup. */
export function runDemo(raw: string, setup: Setup, live: Available['server'] | null = null): DemoRun {
  const question = raw.trim().slice(0, 500);
  const steps: DemoStep[] = [];

  const topic = urgentTopic(question, null);
  if (topic) {
    steps.push({ agent: 'emergency', status: 'stopped', detail: `Possible emergency: ${URGENT_TEXT[topic]} Ask shows the emergency numbers first. Nothing is searched or sent.` });
    return { question, steps: rest('emergency', steps), stoppedAt: 'emergency', emergency: { topic, text: URGENT_TEXT[topic], call: EMERGENCY_CALL_TEXT } };
  }
  steps.push({ agent: 'emergency', status: 'ran', detail: 'No sign of an emergency.' });

  if (needsDoctor(question)) {
    steps.push({ agent: 'doctor', status: 'stopped', detail: 'This asks for the doctor’s judgement, so Ask offers it as a question for the next visit. No AI model is asked. Ask still searches the records on the device and shows what they say.' });
    return { question, steps: rest('doctor', steps), stoppedAt: 'doctor' };
  }
  steps.push({ agent: 'doctor', status: 'ran', detail: 'Not a request for the doctor’s judgement.' });

  // Asked back before anything is searched (records.ask): the pretend family's doctors and people.
  const clarification = clarifyQuestion(question, { profileName: PRETEND.name, prescribers: PRETEND.prescribers, otherProfiles: PRETEND.otherProfiles });
  // The bundled library: a general question about a test is answered from it, before any record.
  const library: AskAnswer | null = clarification ? null : generalAnswer(question, { today: PRETEND.today, firstName });
  const askedBack = clarification?.text ?? (library?.kind === 'clarify' ? library.text : null);
  if (askedBack) {
    const choices = clarification?.choices ?? library?.choices ?? [];
    steps.push({ agent: 'ask-back', status: 'stopped', detail: `${askedBack}${choices.length ? ` Choices: ${choices.map((c) => c.label).join('; ')}.` : ''} Nothing is searched until one is picked.` });
    return { question, steps: rest('ask-back', steps), stoppedAt: 'ask-back' };
  }
  steps.push({ agent: 'ask-back', status: 'ran', detail: 'The question has one meaning.' });

  const kind = classifyQuestion(question, library, { firstName });
  const decision = decideRoute({ kind, ...availableFor(setup, live), library: libraryAnswers(library) });
  steps.push({ agent: 'router', status: 'ran', detail: decision.plan });

  const sends = decision.sends !== 'nothing';
  let masked: DemoRun['masked'];
  if (sends) {
    const general = decision.sends === 'masked-question';
    const m = general ? maskGeneralQuestion(question, identity) : deidentify(question, [], identity);
    const counts = maskedText(m.masked);
    masked = { to: general ? 'Gemini' : 'Qwen 7B on Modal', question: m.question, counts, withRecords: !general };
    steps.push({
      agent: 'masking',
      status: 'ran',
      detail: `${counts ? `Masked on this device: ${counts}.` : 'Nothing in the question needed masking.'}${general ? '' : ' In Ask, the records the device chooses are masked the same way; this page has no records.'}`,
    });
    steps.push({ agent: 'preview', status: 'stopped', detail: 'Ask would show you this exact text and wait for Send. This page stops here.' });
  } else {
    steps.push({ agent: 'masking', status: 'skipped', detail: 'Nothing leaves the device on this route, so nothing is masked.' });
    steps.push({ agent: 'preview', status: 'skipped', detail: 'Nothing to preview: nothing would be sent.' });
  }

  const answerer = ANSWERER_OF[decision.route];
  for (const agent of ANSWERERS) {
    if (agent === answerer) steps.push({ agent, status: 'would', detail: 'Would answer, in Ask. This page calls no model and reads no records.' });
    else if (agent === 'device-search' && kind === 'record') steps.push({ agent, status: 'would', detail: 'Ask runs the record search for every record question, so a slow or failed model never hides a record. This page has no records.' });
    else steps.push({ agent, status: 'skipped', detail: 'Not on this route.' });
  }
  steps.push({ agent: 'answer-check', status: answerer ? 'would' : 'skipped', detail: answerer ? 'Would check the answer before it is shown.' : 'No answer to check: nothing here can answer it.' });
  steps.push({ agent: 'trace', status: 'would', detail: 'Would list these steps under the answer.' });

  return { question, steps, stoppedAt: sends ? 'preview' : 'router', kind, decision, masked };
}
