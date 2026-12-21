// What ran to produce an Ask answer, step by step, for the "How this answer was found" panel.
// Pure: plain data in, plain data out. Each step names the part of CareVault that ran (a guardrail,
// the router, a tool) and what it did, in counts and labels only. The trace is built on the device
// from the answer itself and is never sent anywhere or stored.
//
// The order is the order the services run in (core/v2/createRealServicesV2.ts records.ask and the
// mock): the two safety checks in the screen, the question asked back, the bundled library, the
// question parser, one record tool, then the lab values and the library cards added to the answer.
import type { AskAnswer, AssistantAnswer } from './types';

export type TraceAgent = 'guardrail' | 'router' | 'library' | 'records' | 'labs' | 'medicines' | 'visit' | 'model' | 'checker' | 'device';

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
  library: 'Health library',
  records: 'Record search',
  labs: 'Lab values',
  medicines: 'Medicine list',
  visit: 'Visit questions',
  model: 'AI model',
  checker: 'Answer checker',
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
    return [...steps, onDevice(false)];
  }
  steps.push({ agent: 'library', title: 'General question', detail: 'About this person’s own records, so the records were searched.', outcome: 'skipped' });
  if (!a.understood) {
    steps.push({ agent: 'router', title: 'Understanding', detail: 'The question did not match a pattern CareVault knows, so nothing was guessed.', outcome: 'stopped' });
  } else {
    steps.push({ agent: 'router', title: 'Understanding', detail: `Read as: ${a.interpretedAs}.`, outcome: 'passed' });
  }
  if (a.kind === 'documents') steps.push({ agent: 'records', title: 'Record search', detail: `${plural(a.documents.length, 'record')} matched.`, outcome: a.documents.length ? 'used' : 'skipped' });
  if (a.kind === 'routine') steps.push({ agent: 'medicines', title: 'Medicine list', detail: `${plural(a.medicines.length, 'medicine')} recorded as taken.`, outcome: a.medicines.length ? 'used' : 'skipped' });
  if (a.kind === 'questions') steps.push({ agent: 'visit', title: 'Visit questions', detail: `${plural(a.questions.length, 'question')} saved for the next visit.`, outcome: a.questions.length ? 'used' : 'skipped' });
  if (a.labs) {
    const shown = a.labs.results.length;
    const held = a.labs.unchecked > 0 ? ` ${plural(a.labs.unchecked, 'result')} read from a report but not yet checked ${a.labs.unchecked === 1 ? 'is' : 'are'} counted, not shown.` : '';
    steps.push({ agent: 'labs', title: `${a.labs.analyte} values`, detail: `${plural(shown, 'checked result')} shown, each with its date and report.${held}`, outcome: a.labs.unchecked > 0 ? 'flagged' : 'used' });
  }
  if (a.library && a.library.cards.length > 0) {
    steps.push({ agent: 'library', title: 'About the test, in general', detail: `${plural(a.library.cards.length, 'library card')} added, kept apart from this person’s results.`, outcome: 'used' });
  }
  return [...steps, onDevice(false)];
}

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
    a.withheld
      ? { agent: 'checker', title: 'Advice check', detail: 'The model’s words read like advice to change a medicine, so they are not shown.', outcome: 'flagged' }
      : { agent: 'checker', title: 'Advice check', detail: 'The model’s words were checked for advice to start, stop or change a medicine. None was found.', outcome: 'passed' },
    { agent: 'checker', title: 'Quotes and links', detail: `${plural(a.quotes.length, 'prescription quote')} and ${plural(a.documents.length, 'record link')} were added from the records themselves, not written by the model.`, outcome: 'used' },
  ];
  if (a.duplicates.length > 0) {
    steps.push({ agent: 'checker', title: 'Same ingredient twice', detail: `${plural(a.duplicates.length, 'ingredient')} found in more than one medicine. Shown for the family to ask about.`, outcome: 'flagged' });
  }
  return [...steps, onDevice(true)];
}
