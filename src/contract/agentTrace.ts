// What ran to produce an Ask answer, step by step, for the "How this answer was found" panel.
// Pure: plain data in, plain data out. Each step names the part of CareVault that ran (a guardrail,
// the router, a tool) and what it did, in counts and labels only. The trace is built on the device
// from the answer itself and is never sent anywhere or stored.
//
// The order is the order the services run in (core/v2/createRealServicesV2.ts records.ask and the
// mock): the two safety checks in the screen, the question asked back, the bundled library, the
// question parser, one record tool, then the lab values and the library cards added to the answer.
import type { CheckReason, CheckSummary } from './answerCheck';
import type { GeneralAnswer, MaskCounts, ModelTriage, ServerRoute } from './askCloud';
import { maskedText } from './askMask';
import { attemptsText, formatDuration, type RouteDecision } from './askRouter';
import type { AskAnswer, AssistantAnswer } from './types';

export type TraceAgent = 'guardrail' | 'router' | 'route' | 'library' | 'records' | 'labs' | 'medicines' | 'visit' | 'model' | 'checker' | 'quotes' | 'device';

export interface TraceStep {
  agent: TraceAgent;
  title: string;
  detail: string;
  /** passed: a check let the question through; stopped: the run ended here; used: a tool gave part of the answer; skipped: not needed; flagged: a check held something back. */
  outcome: 'passed' | 'stopped' | 'used' | 'skipped' | 'flagged';
}

export const AGENT_LABEL: Record<TraceAgent, string> = {
  guardrail: 'Safety check',
  router: 'Question reader',
  route: 'Privacy router',
  library: 'Health library',
  records: 'Record search',
  labs: 'Lab values',
  medicines: 'Medicine list',
  visit: 'Visit questions',
  model: 'AI model',
  checker: 'Answer checker',
  quotes: 'From the records',
  device: 'Privacy',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The two checks the screen runs before any search (contract/askSafety.ts). */
export function guardrailSteps(forDoctor: boolean): TraceStep[] {
  return [
    { agent: 'guardrail', title: 'Emergency check', detail: 'No sign of an emergency in the question.', outcome: 'passed' },
    forDoctor
      ? { agent: 'guardrail', title: 'Doctor’s judgement check', detail: 'The question asks for a doctor’s judgement, so it is offered as a question for the next visit. The records were still searched.', outcome: 'flagged' }
      : { agent: 'guardrail', title: 'Doctor’s judgement check', detail: 'Not a request for medical advice.', outcome: 'passed' },
  ];
}

/** The steps behind an answer from records.ask, after the safety checks. */
export function askSteps(a: AskAnswer): TraceStep[] {
  const steps: TraceStep[] = [];
  if (a.kind === 'clarify') {
    steps.push({ agent: 'router', title: 'Asked back', detail: `The question could mean more than one thing, so ${plural(a.choices?.length ?? 0, 'choice')} ${(a.choices?.length ?? 0) === 1 ? 'is' : 'are'} offered. Nothing was searched.`, outcome: 'stopped' });
    return [...steps, onDevice(false)];
  }
  steps.push({ agent: 'router', title: 'Asked back', detail: 'The question has one meaning, so it was not asked back.', outcome: 'skipped' });
  if (a.kind === 'library') {
    const cards = a.library?.cards ?? [];
    steps.push({ agent: 'library', title: 'General question', detail: `A general question about a test, answered from the library bundled with the app (${plural(cards.length, 'card')}, each with its public source). No record was read.`, outcome: 'stopped' });
    return [...steps, libraryChecker(a.library), onDevice(false)];
  }
  steps.push({ agent: 'library', title: 'General question', detail: 'About this person’s own records, so the records were searched.', outcome: 'skipped' });
  if (!a.understood) {
    steps.push({ agent: 'router', title: 'Understanding', detail: 'The question did not match a pattern CareVault knows, so nothing was guessed.', outcome: 'stopped' });
  } else {
    steps.push({ agent: 'router', title: 'Understanding', detail: `Read as: ${a.interpretedAs}.`, outcome: 'passed' });
  }
  if (a.kind === 'documents') steps.push({ agent: 'records', title: 'Record search', detail: `${plural(a.documents.length, 'record')} matched.`, outcome: a.documents.length ? 'used' : 'skipped' });
  if (a.kind === 'routine') steps.push({ agent: 'medicines', title: 'Medicine list', detail: `${plural(a.medicines.length, 'medicine')} recorded as taken.`, outcome: a.medicines.length ? 'used' : 'skipped' });
  if (a.kind === 'facts') steps.push({ agent: 'records', title: 'Profile on this device', detail: a.interpretedAs ? `${a.interpretedAs}.` : 'What is recorded.', outcome: 'used' });
  if (a.kind === 'questions') steps.push({ agent: 'visit', title: 'Visit questions', detail: `${plural(a.questions.length, 'question')} saved for the next visit.`, outcome: a.questions.length ? 'used' : 'skipped' });
  if (a.labs) {
    const shown = a.labs.results.length;
    const held = a.labs.unchecked > 0 ? ` ${plural(a.labs.unchecked, 'result')} read from a report but not yet checked ${a.labs.unchecked === 1 ? 'is' : 'are'} counted, not shown.` : '';
    steps.push({ agent: 'labs', title: `${a.labs.analyte} values`, detail: `${plural(shown, 'checked result')} shown, each with its date and report.${held}`, outcome: a.labs.unchecked > 0 ? 'flagged' : 'used' });
  }
  if (a.library && a.library.cards.length > 0) {
    steps.push({ agent: 'library', title: 'About the test, in general', detail: `${plural(a.library.cards.length, 'library card')} added, kept apart from this person’s results.`, outcome: 'used' });
  }
  if (a.library && (a.library.cards.length > 0 || (a.library.held ?? 0) > 0)) steps.push(libraryChecker(a.library));
  else if (a.understood) steps.push(searchChecker);
  return [...steps, onDevice(false)];
}

// ---------- the answer checker (contract/answerCheck.ts): one step for every route ----------

const CHECKED = 'Checked before it was shown';

/** Why the words were held back, in fixed words. Never the words themselves. */
const HELD: Record<'record' | 'general', Record<CheckReason, string>> = {
  record: {
    advice: 'Held back: the words read like advice to start, stop or change a medicine.',
    dose: 'Held back: the words gave a dose that no cited record gives.',
    judgement: 'Held back: the words read like a diagnosis or a judgement about this person.',
    not_cited: 'Held back: the answer cited no record it was given, so the records found are shown instead.',
    not_in_records: 'Held back: the records it cited don’t say this clearly, so the records found are shown instead.',
    no_source: 'Held back: the answer named no source.',
  },
  general: {
    advice: 'Held back: the words read like advice to start, stop or change a medicine.',
    dose: 'Held back: the words gave a dose or how often to take a medicine.',
    judgement: 'Held back: the words read like a diagnosis or a judgement about the person asking.',
    not_cited: 'Held back: the answer named no source.',
    not_in_records: 'Held back: the answer named no source.',
    no_source: 'Held back: the answer named no source.',
  },
};

/**
 * The answer checker's step for a model's answer: passed or flagged, with the reason in fixed
 * words. Without a reason (an answer from before the check), its withheld flag says advice.
 */
export function checkerStep(kind: 'record' | 'general', checked: CheckSummary | undefined, withheld: boolean): TraceStep {
  const reason: CheckReason | null = checked?.reason ?? (withheld ? 'advice' : null);
  if (reason) return { agent: 'checker', title: CHECKED, detail: HELD[kind][reason], outcome: 'flagged' };
  const cites = checked?.cites;
  const detail = kind === 'record'
    ? `No advice to start, stop or change a medicine, no dose that the records don’t give, and no diagnosis.${cites ? ` It cites ${plural(cites, 'record')} it was given that ${cites === 1 ? 'mentions' : 'mention'} the question.` : ''}`
    : `No advice, no dose and no diagnosis.${cites ? ` It names ${plural(cites, 'source')}.` : ''}`;
  return { agent: 'checker', title: CHECKED, detail, outcome: 'passed' };
}

// ---------- the model's own safety check (triage, contract/askCloud.ts) ----------

export const TRIAGE_TITLE = 'Model’s safety check';

/**
 * The model's own safety check, after the device's: passed, flagged urgent or flagged for the
 * doctor, with its reason from the fixed list (never words the model wrote). Without one (an older
 * server or model), skipped: the device's own checks still applied.
 */
export function triageStep(triage: ModelTriage | undefined): TraceStep {
  if (!triage) return { agent: 'guardrail', title: TRIAGE_TITLE, detail: 'The model sent no safety check of its own (an older server or model), so the device’s own checks above are the ones that applied.', outcome: 'skipped' };
  if (triage.urgent) return { agent: 'guardrail', title: TRIAGE_TITLE, detail: `Flagged urgent: ${triage.reason}. The model’s answer is not shown; the emergency numbers are.`, outcome: 'flagged' };
  if (triage.forDoctor) return { agent: 'guardrail', title: TRIAGE_TITLE, detail: `Flagged for the doctor: ${triage.reason}. The model’s answer is not shown; the question can be saved for the next visit.`, outcome: 'flagged' };
  return { agent: 'guardrail', title: TRIAGE_TITLE, detail: 'Passed: the model found no sign of an emergency and no decision for a doctor.', outcome: 'passed' };
}

/** The checker's step for library cards: each passed, or some were held back. */
function libraryChecker(library: AskAnswer['library']): TraceStep {
  const shown = library?.cards.length ?? 0;
  const held = library?.held ?? 0;
  if (held > 0) return { agent: 'checker', title: CHECKED, detail: `${plural(held, 'library card')} did not pass (advice, a dose, a diagnosis or no source), so ${held === 1 ? 'it is' : 'they are'} not shown.${shown ? ` ${plural(shown, 'card')} passed.` : ''}`, outcome: 'flagged' };
  if (shown === 0) return { agent: 'checker', title: CHECKED, detail: 'No library card to check.', outcome: 'skipped' };
  return { agent: 'checker', title: CHECKED, detail: `${plural(shown, 'library card')} checked: no advice, no dose and no diagnosis, each with its public source.`, outcome: 'passed' };
}

/** The checker's step for the device's own search: nothing a model wrote is shown. */
const searchChecker: TraceStep = { agent: 'checker', title: CHECKED, detail: 'No model wrote this: each item shown is a record on this device, linked to it.', outcome: 'passed' };

function onDevice(model: boolean): TraceStep {
  return model
    ? { agent: 'device', title: 'What left the device', detail: 'The question and the records counted above went to the AI model on the server. Nothing else did.', outcome: 'flagged' }
    : { agent: 'device', title: 'What left the device', detail: 'Nothing. No AI model was used: every step ran on this device.', outcome: 'passed' };
}

/** The steps behind an answer from records.askAssistant. */
export function assistantSteps(a: AssistantAnswer, ms: number | null): TraceStep[] {
  const sent = a.recordsSent ?? null;
  const steps: TraceStep[] = [
    { agent: 'records', title: 'Records chosen on the device', detail: sent === null ? 'The device chose the records that match the question.' : `The device chose ${plural(sent, 'record')} that match the question; the rest stayed here.`, outcome: 'used' },
    { agent: 'model', title: 'AI model', detail: `Answered${ms === null ? '' : ` in ${(ms / 1000).toFixed(1)} s`}, in a fixed JSON shape that the server checks before passing it on.`, outcome: 'used' },
    triageStep(a.triage),
    checkerStep('record', a.checked, a.withheld),
    { agent: 'quotes', title: 'Quotes and links', detail: `${plural(a.quotes.length, 'prescription quote')} and ${plural(a.documents.length, 'record link')} were added from the records themselves, not written by the model.`, outcome: 'used' },
  ];
  if (a.duplicates.length > 0) {
    steps.push({ agent: 'quotes', title: 'Same ingredient twice', detail: `${plural(a.duplicates.length, 'ingredient')} found in more than one medicine. Shown for the family to ask about.`, outcome: 'flagged' });
  }
  return [...steps, onDevice(true)];
}

// ---------- the live trace: each step as it happens, with its time ----------

/** done: finished; pending: running now; waiting: waiting for the family (the preview's Send). */
export type StepStatus = 'done' | 'pending' | 'waiting';

export interface LiveStep extends TraceStep {
  status: StepStatus;
  /** How long the step took, measured on this device (or by the server for its own tries). */
  ms?: number | null;
}

/** What the screen knows about one routed question so far. */
export interface RunState {
  decision: RouteDecision;
  /** The two safety checks, timed on this device. */
  guardMs?: number | null;
  /** The device's own search (records.ask), for the routes that answer from it. */
  search?: { answer: AskAnswer; ms: number | null } | null;
  /** What was masked: null while it is being prepared. Only for the routes that send. */
  masked?: MaskCounts | null;
  maskMs?: number | null;
  /** The "what the cloud sees" preview. */
  preview?: 'loading' | 'waiting' | 'sent' | 'skipped' | 'cancelled';
  /** The model: label as modelLabel gives it; ms measured on this device from send to answer. */
  model?: { label: string; status: 'pending' | 'done' | 'failed'; ms: number | null; route?: ServerRoute; error?: string };
  answer?: AssistantAnswer;
  general?: GeneralAnswer;
  /** How many masked records go with the question (from the preview). */
  sentRecords?: number;
  /** What answered instead when the model could not, or the family chose not to send. */
  fallback?: RouteDecision;
}

const done = (s: TraceStep, ms?: number | null): LiveStep => ({ ...s, status: 'done', ...(ms != null ? { ms } : {}) });

function leftTheDevice(run: RunState): LiveStep {
  const r = run.decision.route;
  if (r === 'device-model') return done({ agent: 'device', title: 'What left the device', detail: 'Nothing. The model ran in this browser.', outcome: 'passed' });
  if (run.preview === 'cancelled' || run.decision.sends === 'nothing' || (run.masked === undefined && !run.model)) {
    return done({ agent: 'device', title: 'What left the device', detail: 'Nothing. No AI model was used: every step ran on this device.', outcome: 'passed' });
  }
  const label = run.model?.label ?? 'the server';
  const detail = run.decision.sends === 'masked-question'
    ? `Only the masked question went to ${label}. No records.`
    : `The masked question and ${plural(run.answer?.recordsSent ?? run.sentRecords ?? 0, 'masked record')} went to ${label}. Nothing else did.`;
  return done({ agent: 'device', title: 'What left the device', detail, outcome: 'flagged' });
}

/** The last steps: what answered instead, if anything, then what left the device. */
const closing = (run: RunState): LiveStep[] => [
  ...(run.fallback ? [done({ agent: 'route', title: 'Answered instead', detail: run.fallback.reason, outcome: 'passed' })] : []),
  leftTheDevice(run),
];

/**
 * The steps for one routed question, in the order they run, each pending, waiting or done with
 * its time. Built on the device from what the screen holds; counts and labels only, never values.
 */
export function liveSteps(run: RunState): LiveStep[] {
  const d = run.decision;
  const steps: LiveStep[] = guardrailSteps(false).map((s, i) => done(s, i === 0 ? run.guardMs : null));
  const sending = d.sends !== 'nothing' && (d.route === 'server-records' || d.route === 'gemini');
  const before = sending && run.preview !== 'sent' && run.preview !== 'skipped';
  steps.push(done({ agent: 'route', title: 'Where it was answered', detail: before ? d.plan : d.reason, outcome: 'passed' }));
  if (d.route === 'device-model') {
    steps.push(done({ agent: 'records', title: 'Records chosen on the device', detail: 'The device chose the records that match the question, for the model in this browser.', outcome: 'used' }));
  } else if (d.route === 'server-records' && run.sentRecords !== undefined) {
    steps.push(done({ agent: 'records', title: 'Records chosen on the device', detail: `The device chose ${plural(run.sentRecords, 'record')} that match the question; the rest stayed here.`, outcome: 'used' }));
  }

  // Answered from the device's own search or the library: its steps, the last one timed.
  if (d.route === 'device-search' || d.route === 'library' || d.route === 'general-unavailable') {
    if (run.search) {
      const own = askSteps(run.search.answer).map((s) => done(s));
      // The search's time goes on its last tool, not on the checker or the privacy line.
      let last = own.length - 2;
      while (last >= 0 && own[last].agent === 'checker') last -= 1;
      if (last >= 0 && run.search.ms != null) own[last] = { ...own[last], ms: run.search.ms };
      steps.push(...own.slice(0, -1));
    }
    return [...steps, ...closing(run)];
  }

  if (sending) {
    steps.push(run.masked === null || run.masked === undefined
      ? { agent: 'device', title: 'Masked before sending', detail: 'Taking out names, places and numbers on this device…', outcome: 'used', status: 'pending' }
      : done({ agent: 'device', title: 'Masked before sending', detail: maskedText(run.masked) ? `Replaced on this device: ${maskedText(run.masked)}. Only these counts are shown; the values never leave.` : 'Nothing in it needed masking.', outcome: 'used' }, run.maskMs));
    if (run.preview === 'waiting' || run.preview === 'loading') {
      steps.push({ agent: 'device', title: 'What the cloud sees', detail: 'Shown to you first: nothing is sent until you press Send.', outcome: 'passed', status: run.preview === 'loading' ? 'pending' : 'waiting' });
      return steps;
    }
    if (run.preview === 'cancelled') {
      steps.push(done({ agent: 'device', title: 'What the cloud sees', detail: 'You chose not to send it.', outcome: 'stopped' }));
      return [...steps, ...closing(run)];
    }
    steps.push(done({ agent: 'device', title: 'What the cloud sees', detail: run.preview === 'skipped' ? 'Sent without asking again, as you chose. What was sent is shown with the answer.' : 'You saw exactly what would be sent, then sent it.', outcome: 'passed' }));
  }

  const m = run.model;
  if (!m) return steps;
  if (m.status === 'pending') {
    steps.push({ agent: 'model', title: m.label, detail: 'Answering…', outcome: 'used', status: 'pending', ms: m.ms });
    return steps;
  }
  if (m.status === 'failed') {
    const tried = attemptsText(m.route);
    const error = m.error ?? 'Could not answer.';
    steps.push(done({ agent: 'model', title: m.label, detail: tried ? `${tried}. ${error}` : error, outcome: 'flagged' }, m.ms));
    return [...steps, ...closing(run)];
  }
  const tries = attemptsText(m.route);
  const server = m.route && !tries ? ` The server took ${formatDuration(m.route.ms)}.` : '';
  const total = m.ms != null ? `Answered in ${formatDuration(m.ms)}` : 'Answered';
  steps.push(done({ agent: 'model', title: m.label, detail: tries ? `${tries}. ${total} in all, on this device’s clock.` : `${total}, in a fixed shape that is checked before it is shown.${server}`, outcome: 'used' }, m.ms));

  if (run.answer) {
    const a = run.answer;
    const asked = a.answeredBy?.check !== 'records_do_not_say';
    // The model's own safety check, when the model was asked: after the device's, before the checker.
    if (asked) steps.push(done(triageStep(a.triage)));
    steps.push(done(asked
      ? checkerStep('record', a.checked, a.withheld)
      : { agent: 'checker', title: CHECKED, detail: 'No record mentions it, so the device said so itself and the model was not asked.', outcome: 'passed' }));
    steps.push(done({ agent: 'quotes', title: 'Quotes and links', detail: `${plural(a.quotes.length, 'prescription quote')} and ${plural(a.documents.length, 'record link')} were added from the records themselves, not written by the model.`, outcome: 'used' }));
    if (a.duplicates.length > 0) {
      steps.push(done({ agent: 'quotes', title: 'Same ingredient twice', detail: `${plural(a.duplicates.length, 'ingredient')} found in more than one medicine. Shown for the family to ask about.`, outcome: 'flagged' }));
    }
  } else if (run.general) {
    steps.push(done(triageStep(run.general.triage)));
    steps.push(done(checkerStep('general', run.general.checked, run.general.withheld)));
  }
  return [...steps, ...closing(run)];
}
