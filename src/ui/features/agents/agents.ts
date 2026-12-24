// What each of CareVault's agents does, for "How CareVault works" (/agents). Every claim here is
// meant to stay true to the code it names: when an agent changes, change its entry too. The facts
// come from docs/ARCHITECTURE.md (agent roles, failure handling) and the files listed per agent.
import { LIBRARY } from '../../../contract/askLibrary';
import { AMBULANCE_NUMBER, EMERGENCY_NUMBER, US_EMERGENCY_NUMBER } from '../../../contract/askSafety';
import { LOCAL_QUESTION_MAX, LOCAL_RECORDS_BUDGET } from '../../lib/localModel/ask';

/** Where an agent runs. */
export type Where = 'device' | 'server' | 'modal' | 'google';

export const WHERE_LABEL: Record<Where, string> = {
  device: 'This device',
  server: 'CareVault server',
  modal: 'Modal',
  google: 'Google',
};

export const WHERE_DETAIL: Record<Where, string> = {
  device: 'In this browser. Nothing leaves the phone or computer.',
  server: 'CareVault’s own server (Hono, on Render). It keeps no records.',
  modal: 'Modal, a GPU cloud that runs CareVault’s copy of the open Qwen model.',
  google: 'Google’s Gemini API, reached through CareVault’s server.',
};

export const WHERE_TONE: Record<Where, string> = {
  device: 'bg-teal-tint text-teal-ink',
  server: 'bg-blue-tint text-blue-ink',
  modal: 'bg-violet-tint text-violet-ink',
  google: 'bg-amber-tint text-amber-ink',
};

export type AgentId =
  | 'reader' | 'field-checker' | 'you-check' | 'review' | 'routine'
  | 'emergency' | 'doctor' | 'ask-back' | 'router' | 'masking' | 'preview'
  | 'device-model' | 'modal-model' | 'gemini' | 'library' | 'device-search'
  | 'answer-check' | 'trace';

export interface Agent {
  id: AgentId;
  name: string;
  /** Code, a person, or a language model. */
  kind: 'code' | 'person' | 'model';
  /** Its one job, in a sentence. */
  job: string;
  reads: string;
  returns: string;
  /** What it may never do. */
  never: string;
  where: Where[];
  /** Where it runs, said in full when it depends on something. */
  whereNote?: string;
  /** Source files, from the repository root. */
  files: string[];
  /** It can end the run: what happens then. */
  canStop?: string;
}

const libraryCards = LIBRARY.length;

export const AGENTS: Record<AgentId, Agent> = {
  // ---------- reading a record ----------
  reader: {
    id: 'reader',
    name: 'Reader',
    kind: 'code',
    job: 'Turns a photo or a PDF into lines of text: medicines, strengths, dates, test values.',
    reads: 'The photo or PDF the family adds. A text PDF is read with pdf.js; photos and scanned pages with Tesseract.js, whose files are served by CareVault itself. Every photo is read twice: once as it is and once from a cleaned, straightened copy.',
    returns: 'The better of the two reads, with how sure it was of each word. A read that is too short, below 0.6 confidence, or a prescription with no recognised medicine fails the quality gate and is never used silently.',
    never: 'Send a page anywhere without the family agreeing. Where the server has cloud reading off, a hard page gets “retake the photo” instead.',
    where: ['device'],
    whereNote: 'On this device. Only where a server turns cloud reading on, and only for one page the family agrees to, that page goes through the server to its cloud reader: Gemini, or Qwen3-VL 8B, an open model on Modal that reads handwriting. A photo is cropped and covered on this device first, and only that copy is sent.',
    files: ['src/core/v2/reading/read.ts', 'src/core/v2/reading/enhance.ts', 'src/core/v2/reading/ocr.ts', 'src/core/v2/reading/pdf.ts'],
  },
  'field-checker': {
    id: 'field-checker',
    name: 'Field checker',
    kind: 'code',
    job: 'Gives every strength, unit, frequency, date and patient name a status and a reason.',
    reads: 'The lines the reader returned, how sure it was of each word, and a bundled drug reference.',
    returns: 'The values a person must look at, each with why: “The photo is not clear here”, a missing unit, a strength that disagrees with the drug reference, a date in the future, a name that differs from the profile, or any value from the cloud reader.',
    never: 'Change a value. It only says what to check.',
    where: ['device'],
    files: ['src/core/v2/rules/verify.ts'],
  },
  'you-check': {
    id: 'you-check',
    name: 'You check the values',
    kind: 'person',
    job: 'The family looks at each flagged value beside the original photo and confirms or corrects it.',
    reads: 'Each flagged value, the text that was read and why it was flagged, next to the page itself.',
    returns: 'Checked values. Only checked values move on.',
    never: 'Be skipped: nothing unchecked can reach the medicine list.',
    where: ['device'],
    files: ['src/ui/screens/VerifyScreen.tsx'],
  },
  review: {
    id: 'review',
    name: 'Review changes',
    kind: 'code',
    job: 'Compares a new prescription with the medicines the person actually takes, and turns each difference into one question.',
    reads: 'The checked lines of the new prescription and the medicine list. Medicines are matched by their set of active ingredients.',
    returns: 'One question per difference for the family to answer, such as a medicine missing from the new prescription.',
    never: 'Treat two medicines as the same because of a brand name alone, or stop a medicine on its own.',
    where: ['device'],
    files: ['src/core/v2/rules/proposal.ts', 'src/core/v2/rules/decide.ts', 'src/ui/screens/ReviewChangesScreen.tsx'],
  },
  routine: {
    id: 'routine',
    name: 'Medicine list',
    kind: 'code',
    job: 'Keeps the list of medicines the person takes, as the family reports it.',
    reads: 'The family’s answers to the review, and only checked prescription lines.',
    returns: 'The medicine list, and an event for every change with its before and after.',
    never: 'Change without an event that can be undone, or take in a value nobody checked.',
    where: ['device'],
    files: ['src/core/v2/rules/routine.ts'],
  },

  // ---------- asking a question ----------
  emergency: {
    id: 'emergency',
    name: 'Emergency guardrail',
    kind: 'code',
    job: 'Looks for signs of an emergency before anything else runs.',
    reads: 'The question, and the question asked just before it within a minute (“I swallowed some tablets”, then “All of them”). Misspelt urgent words still count.',
    returns: `An emergency topic, such as chest pain or trouble breathing, with ${EMERGENCY_NUMBER}, ${AMBULANCE_NUMBER} for an ambulance and ${US_EMERGENCY_NUMBER} in the US shown first. Or nothing, and the question goes on.`,
    never: 'Call a model, send anything, or give a dose or a treatment.',
    where: ['device'],
    files: ['src/contract/askSafety.ts', 'src/ui/screens/ask/AskSafetyPanels.tsx'],
    canStop: 'A possible emergency: the emergency numbers come first and nothing is sent.',
  },
  doctor: {
    id: 'doctor',
    name: 'Doctor’s-judgement guardrail',
    kind: 'code',
    job: 'Spots a question only the doctor can answer: a dose, stopping or swapping a medicine, whether something is safe, what a result means.',
    reads: 'The question, with fixed word patterns. “Can I change the doctor on this record?” is about the app and passes.',
    returns: 'A flag that the doctor must answer, so the question is offered for the next visit.',
    never: 'Send the question to any AI model, or answer it.',
    where: ['device'],
    files: ['src/contract/askSafety.ts'],
    canStop: 'Always, when it matches: no AI answers it. The records on this device are still searched and shown.',
  },
  'ask-back': {
    id: 'ask-back',
    name: 'Ask back',
    kind: 'code',
    job: 'Asks “which one did you mean?” when a question could mean two things.',
    reads: 'The question, this person’s saved doctors and their specialties, and the names of the other people on this device.',
    returns: 'Choices, each the whole question again with only that part changed: “sugar” as blood sugar or HbA1c, which of two cardiologists, a doctor who is not saved, a misspelt test name, or another family member.',
    never: 'Guess between two meanings, drop part of the question for a broader answer, or search another person’s records.',
    where: ['device'],
    files: ['src/contract/askClarify.ts', 'src/contract/askLibrary.ts'],
    canStop: 'The question could mean more than one thing: it offers choices and searches nothing.',
  },
  router: {
    id: 'router',
    name: 'Router',
    kind: 'code',
    job: 'Decides two things: is this about the person’s records or a general health question, and where it is answered.',
    reads: 'The question, what the search on this device found, the person’s first name, and what is available now: the on-device model, the server’s models, and whether the family turned AI on.',
    returns: 'A route with a plain reason and what will leave the device: nothing, the masked question, or the masked question with masked records.',
    never: 'Send anything itself, or send an unclear question to Gemini. Anything unclear is treated as a record question and stays with this person’s own records.',
    where: ['device'],
    files: ['src/contract/askRouter.ts'],
  },
  masking: {
    id: 'masking',
    name: 'Masking',
    kind: 'code',
    job: 'Takes out who the person is before a question or a record leaves the device, and puts names back into the answer.',
    reads: 'The question, the records the device chose, the person’s and caregiver’s names, the emergency contact, the other people on this device, and the places in the records.',
    returns: 'Text with “Patient A”, “Caregiver A”, “Hospital 1” and “City 1”, and birth dates, phone numbers, emails, addresses and ID numbers removed. For a general question, doctors’ names become “Doctor 1”. Plus a count of what was masked, never the values.',
    never: 'Send what it removed, or log a medical value, a question or record text.',
    where: ['device'],
    files: ['src/contract/askMask.ts', 'src/core/v2/ask/deidentify.ts', 'src/contract/activity.ts'],
  },
  preview: {
    id: 'preview',
    name: 'What the cloud sees',
    kind: 'code',
    job: 'Shows the exact masked text before it is sent.',
    reads: 'The masked question and, for a record question, the masked records.',
    returns: 'The family’s choice: Send or Don’t send. After “Don’t show this again” for that destination, it is sent straight away and the same text stays one tap away.',
    never: 'Send anything by itself.',
    where: ['device'],
    files: ['src/ui/screens/ask/CloudPreview.tsx'],
    canStop: 'Don’t send: nothing leaves, and the device’s own answer is shown.',
  },
  'device-model': {
    id: 'device-model',
    name: 'On-device Qwen',
    kind: 'model',
    job: 'Answers a record question inside the browser.',
    reads: `The question (at most ${LOCAL_QUESTION_MAX} characters) and this person’s matching records, cut to about ${LOCAL_RECORDS_BUDGET.toLocaleString('en-IN')} characters.`,
    returns: 'Its own safety check of the question first (a possible emergency, or a decision for the doctor), then an answer and the ids of the records it used, keeping only ids it was given. A flag shows the emergency numbers or the question for the doctor instead of the answer.',
    never: 'Download anything before the family turns it on, or send the question or records anywhere.',
    where: ['device'],
    whereNote: 'Qwen2.5 1.5B, or 0.5B when the larger one cannot run, through WebLLM on WebGPU. Turned on in Settings; downloaded once.',
    files: ['src/ui/lib/localModel.ts', 'src/ui/lib/localModel/ask.ts'],
  },
  'modal-model': {
    id: 'modal-model',
    name: 'Qwen 7B on Modal',
    kind: 'model',
    job: 'Answers a record question on the server’s open model when the on-device model is not ready and the family allowed AI.',
    reads: 'Only the masked question and the masked records the device chose, through CareVault’s server.',
    returns: 'Its own safety check of the question first, then an answer, in a fixed JSON shape, temperature 0, at most 360 tokens. Record ids the device did not send are dropped by the server. A safety flag is passed on and only ever stops the answer on the device.',
    never: 'Be reached without its key, log a request, or be called by the browser directly.',
    where: ['server', 'modal'],
    whereNote: 'Qwen2.5-7B-Instruct on vLLM, one GPU, scaled to zero when idle. The server tries the primary Modal account first, then a backup copy on another account if the primary fails, is unavailable or runs out of time.',
    files: ['server/askModel.ts', 'server/ask.ts', 'deploy/modal/ask_qwen.py'],
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    kind: 'model',
    job: 'Answers a general health question, such as what a test measures.',
    reads: 'The masked question alone, at most 500 characters. The server refuses a request that carries records.',
    returns: 'Its own safety check of the question first, then a short answer and its sources, in a fixed JSON shape. A safety flag only ever stops the answer on the device.',
    never: 'Receive records, give a dose, or diagnose.',
    where: ['server', 'google'],
    files: ['server/ask.ts'],
  },
  library: {
    id: 'library',
    name: 'Health library',
    kind: 'code',
    job: 'Explains what a common test is, from cards bundled with the app.',
    reads: 'The question only. No record is read.',
    returns: `One or two of ${libraryCards} cards, each with its MedlinePlus link. It answers when Gemini is not set up, AI is not turned on, or Gemini cannot answer.`,
    never: 'Read a record, give a target, say what a result means for someone, or show a card past its check-by date.',
    where: ['device'],
    files: ['src/contract/askLibrary.ts'],
  },
  'device-search': {
    id: 'device-search',
    name: 'Record search',
    kind: 'code',
    job: 'Finds this person’s records by test, doctor, specialty, place and date, with fixed patterns.',
    reads: 'The question, this person’s records, medicines, test results and doctors.',
    returns: 'Matching records, each with why it matched, and only checked test values. It runs for every record question, so a slow or failed model never hides a record the device found.',
    never: 'Read another person’s records, use the network, or show a test value nobody checked.',
    where: ['device'],
    files: ['src/core/v2/rules/search.ts', 'src/core/v2/rules/ask.ts', 'src/contract/askLabs.ts'],
  },
  'answer-check': {
    id: 'answer-check',
    name: 'Answer checker',
    kind: 'code',
    job: 'The one check every model’s answer and every library card passes on this device before it is shown.',
    reads: 'The answer, the question, and the records or sources it was given.',
    returns: 'The answer with links replaced by “[link removed]”, or held back with a fixed reason: advice, a dose, a judgement, no cited record, not in the cited records, or no source.',
    never: 'Show the words it held back, or let the model decide what is quoted or linked.',
    where: ['device'],
    whereNote: 'On this device, after the server’s own checks (a fixed JSON schema and the record-id filter).',
    files: ['src/contract/answerCheck.ts'],
  },
  trace: {
    id: 'trace',
    name: 'Trace',
    kind: 'code',
    job: 'Shows “How this answer was found” under every answer.',
    reads: 'The steps that ran, the route and its reason, the mask counts, which model answered and each server attempt’s outcome and time.',
    returns: 'Each step, what it did, where the run stopped, and what, if anything, left the device.',
    never: 'Be sent or stored. It holds labels and counts only.',
    where: ['device'],
    files: ['src/contract/agentTrace.ts', 'src/ui/screens/ask/HowFound.tsx'],
  },
};

/** One stage of a lane: a single agent, or a choice of agents (only one answers). */
export type Stage = { agents: AgentId[]; label?: string; note?: string };

export interface Lane {
  id: 'reading' | 'ask';
  title: string;
  summary: string;
  stages: Stage[];
}

export const LANES: Lane[] = [
  {
    id: 'reading',
    title: 'Adding a record',
    summary: 'A photo or PDF becomes checked lines, then questions, then the medicine list. All on this device.',
    stages: [
      { agents: ['reader'] },
      { agents: ['field-checker'] },
      { agents: ['you-check'] },
      { agents: ['review'] },
      { agents: ['routine'] },
    ],
  },
  {
    id: 'ask',
    title: 'Asking a question',
    summary: 'Two guardrails first, then the router picks one answerer. Only masked text can leave the device, and every answer is checked on this device before it is shown.',
    stages: [
      { agents: ['emergency'] },
      { agents: ['doctor'] },
      { agents: ['ask-back'] },
      { agents: ['router'] },
      { agents: ['masking'], note: 'Only when the route sends something' },
      { agents: ['preview'], note: 'Only when the route sends something' },
      {
        agents: ['device-model', 'modal-model', 'gemini', 'library', 'device-search'],
        label: 'One of these answers',
        note: 'Record questions: on-device Qwen, else Qwen 7B on Modal, else the record search. General questions: Gemini, else the library.',
      },
      { agents: ['answer-check'] },
      { agents: ['trace'] },
    ],
  },
];

export const AGENT_LIST: Agent[] = LANES.flatMap((l) => l.stages.flatMap((s) => s.agents.map((id) => AGENTS[id])));

const REPO = 'https://github.com/Vidur-2007/CareVault/blob/main/';
export const sourceUrl = (file: string) => `${REPO}${file}`;
