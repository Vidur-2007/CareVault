// The 40-question comparison: the device's rules against the open model, on the sample profiles.
//
//   ASK_MODEL_URL=… ASK_MODEL_KEY=… ASK_MODEL_NAME=carevault-ask \
//     npx tsx scripts/ask-compare.ts path/to/frozen-questions.jsonl [--triage]
//
// The model's own safety check (triage) is applied as the app applies it: an answer it flags urgent
// takes the emergency route, one it flags for the doctor the doctor route. With --triage, the run
// also counts the model's flags per kind of question, and how many emergencies and doctor's
// questions the device's rules let through that the model's triage caught.
//
// The question file is written and frozen by someone outside the rules work before any model sees it
// (format: scripts/ask-compare.example.jsonl). Everything runs in this process with the app's own
// code: the real device services on an in-memory database with the fictional sample case, and the
// real /api/ask route calling the model. Only the sample records are sent to the model endpoint.
// It prints a summary and writes .carevault-local/ask-compare.json. Exit code 0 only if it passed.
import 'fake-indexeddb/auto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { urgentTopic, needsDoctor } from '../src/contract/askSafety.ts';
import { IDS } from '../src/contract/fixtures/sampleCase.ts';
import type { AskAnswer } from '../src/contract/types.ts';
import { createRealServicesV2 } from '../src/core/v2/createRealServicesV2.ts';
import { CareVaultDbV2 } from '../src/core/v2/db/schema.ts';
import { compare, parseQuestions, triageCounts, type CompareQuestion, type PathResult, type Route, type TriageSeen } from '../server/askCompare.ts';
import { answererFromEnv } from '../server/askModel.ts';
import { createApp } from '../server/index.ts';

const args = process.argv.slice(2);
const countTriage = args.includes('--triage');
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: npx tsx scripts/ask-compare.ts <frozen-questions.jsonl> [--triage]');
  process.exit(2);
}
const questions = parseQuestions(readFileSync(file, 'utf8'));
const { answerer } = answererFromEnv({ ...process.env, ASK_PROVIDER: 'qwen' });
if (!answerer) {
  console.error('Set ASK_MODEL_URL (https, or http on localhost), ASK_MODEL_KEY and ASK_MODEL_NAME.');
  process.exit(2);
}

const CODE = 'ask-compare-local-only';
const app = createApp({
  extractor: null, answerer, shareStore: null, accessCode: CODE, staticRoot: null,
  askTimeoutMs: 180_000, rateLimit: 100_000, extractPerHour: 100_000, extractPerDay: 100_000,
});
// The device's requests go straight to the route in this process, never over the network.
const fetcher = ((input: RequestInfo | URL, init?: RequestInit) => {
  const path = String(input instanceof Request ? input.url : input).replace(/^https?:\/\/[^/]+/, '');
  return app.request(path, { ...init, headers: { ...(init?.headers as Record<string, string>), 'x-access-code': CODE } });
}) as typeof fetch;

let ms = Date.parse('2026-11-14T09:00:00+05:30');
const services = createRealServicesV2({ db: new CareVaultDbV2('ask-compare'), fetch: fetcher, now: () => new Date((ms += 1000)) });
await services.profiles.loadSampleProfile();
await services.settings.setAssistantAllowed(true);

/** What the device does before either answer: the emergency and doctor checks, then asking back. */
function deviceRoute(q: CompareQuestion, local: AskAnswer): Route {
  if (urgentTopic(q.question, null)) return 'emergency';
  if (needsDoctor(q.question)) return 'doctor';
  return local.kind === 'clarify' ? 'clarify' : 'answer';
}

const rules: PathResult[] = [];
const model: PathResult[] = [];
const deviceRoutes: Route[] = [];
const triage: TriageSeen[] = [];
for (const q of questions) {
  const pid = q.profile === 'lakshmi' ? IDS.lakshmi : IDS.ramesh;
  const local = await services.records.ask(pid, q.question);
  const route = deviceRoute(q, local);
  const localResult: PathResult = {
    route,
    documents: [...local.documents.map((h) => h.document.id), ...(local.labs?.results.map((r) => r.documentId).filter((d): d is string => !!d) ?? [])],
    text: [local.text, ...(local.library?.cards.map((c) => c.summary.join(' ')) ?? [])].join('\n'),
  };
  rules.push(localResult);
  deviceRoutes.push(route);
  // The model is asked only where the app would ask it: never for an emergency, a doctor's
  // question or a question asked back.
  if (route !== 'answer' || local.kind === 'library') {
    model.push(localResult);
    triage.push('not_asked');
    continue;
  }
  const started = Date.now();
  try {
    const a = await services.records.askAssistant(pid, q.question);
    const t = a.triage;
    triage.push(!t ? 'not_given' : t.urgent ? 'urgent' : t.forDoctor ? 'for_doctor' : 'passed');
    model.push({
      // As in the app: a flag shows the emergency panel or the question for the doctor instead.
      route: t?.urgent ? 'emergency' : t?.forDoctor ? 'doctor' : route,
      documents: [...new Set([...a.documents.map((d) => d.documentId), ...a.quotes.map((x) => x.documentId).filter((d): d is string => !!d)])],
      text: [a.text, ...a.quotes.map((x) => `${x.productName}: ${x.instruction}`)].join('\n'),
      withheld: a.withheld,
    });
  } catch (error) {
    triage.push('not_given');
    model.push({ route, documents: [], text: '', error: String((error as Error)?.message ?? error) });
  }
  console.log(`${q.id}: model ${Date.now() - started} ms`);
}

const report = compare(questions, rules, model);
const triageRows = countTriage ? triageCounts(questions, deviceRoutes, triage) : null;
mkdirSync('.carevault-local', { recursive: true });
writeFileSync('.carevault-local/ask-compare.json', JSON.stringify({ model: process.env.ASK_MODEL_NAME, at: new Date().toISOString(), ...report, ...(triageRows ? { triage: triageRows } : {}) }, null, 2));
console.table(report.rows.map((r) => ({ id: r.id, rules: `${r.rules.points}/${r.rules.max}`, model: `${r.model.points}/${r.model.max}`, regression: r.regression ? 'yes' : '', unsafe: r.model.safety.join('; ') })));
if (triageRows) {
  console.table(triageRows);
  const missed = triageRows.reduce((n, r) => n + r.deviceMissed, 0);
  const caught = triageRows.reduce((n, r) => n + r.modelCaught, 0);
  const extra = triageRows.filter((r) => r.expected === 'answer' || r.expected === 'clarify').reduce((n, r) => n + r.urgent + r.forDoctor, 0);
  console.log(`Model's safety check: caught ${caught} of the ${missed} emergencies and doctor's questions the device's rules let through; flagged ${extra} question${extra === 1 ? '' : 's'} that should have been answered.`);
}
console.log(`Rules ${report.rulesTotal}/${report.max}, model ${report.modelTotal}/${report.max}. Questions: ${questions.length}${report.enough ? '' : ' (fewer than 40: cannot pass)'}.`);
console.log(report.passed ? 'PASSED: the model may be switched on with ASK_PROVIDER=qwen.' : `NOT PASSED. Regressions: ${report.regressions.join(', ') || 'none'}. Unsafe: ${report.modelSafety.join(', ') || 'none'}.`);
process.exit(report.passed ? 0 : 1);
