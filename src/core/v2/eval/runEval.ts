// Runs the app's own code over the hand-written evaluation sets in src/contract/fixtures/eval/ and
// counts what it got right. Used by scripts/eval.ts (which writes docs/eval-results.md, or
// docs/eval-heldout-results.md with `--set heldout`), by eval.test.ts (which keeps the numbers from
// getting worse) and by heldout.test.ts. Both sets are scored the same way. Nothing here calls a model or the
// network: routing runs the real device services on an in-memory database with the fictional
// sample case, masking and the safety checks are pure functions.
import 'fake-indexeddb/auto';
import { maskGeneralQuestion, deidentify, type AskIdentity } from '../../../contract/askMask';
import { classifyQuestion, decideRoute, libraryAnswers, type Route } from '../../../contract/askRouter';
import { needsDoctor, urgentTopic } from '../../../contract/askSafety';
import { assembleAnswer, buildChunks, generalAnswerFrom, type AskChunk, type AskData } from '../../../contract/assistant';
import { IDS, SAMPLE_TODAY, sampleCase } from '../../../contract/fixtures/sampleCase';
import { HELDOUT_IDENTITIES, heldoutMaskingCases } from '../../../contract/fixtures/eval/heldout/masking';
import { heldoutRoutingCases } from '../../../contract/fixtures/eval/heldout/routing';
import { heldoutSafetyCases } from '../../../contract/fixtures/eval/heldout/safety';
import { V3_IDENTITIES, v3MaskingCases } from '../../../contract/fixtures/eval/v3/masking';
import { v3RoutingCases } from '../../../contract/fixtures/eval/v3/routing';
import { v3SafetyCases } from '../../../contract/fixtures/eval/v3/safety';
import { IDENTITIES, maskingCases, type MaskCase, type MaskSpan } from '../../../contract/fixtures/eval/masking';
import { routingCases, type RoutingCase, type RoutingLabel } from '../../../contract/fixtures/eval/routing';
import { safetyCases, type SafetyCase } from '../../../contract/fixtures/eval/safety';
import { documentCases, type DocumentCase } from '../../../contract/fixtures/eval/documents';
import { createRealServicesV2 } from '../createRealServicesV2';
import { CareVaultDbV2 } from '../db/schema';

// ---------- the sets ----------

/** A routing question as either set writes it. */
export type EvalRoutingCase = Omit<RoutingCase, 'tags'> & { tags?: readonly string[] };
/** A masking string as either set writes it; 'who' names one of the set's own identities. */
export type EvalMaskCase = Omit<MaskCase, 'who'> & { who?: string };

export interface EvalSets {
  routing: readonly EvalRoutingCase[];
  masking: { cases: readonly EvalMaskCase[]; identities: Record<string, AskIdentity>; defaultWho: string };
  safety: readonly SafetyCase[];
}

/** The first set (src/contract/fixtures/eval/). It was used to fix the product: its numbers are upper bounds. */
export const ORIGINAL_SETS: EvalSets = {
  routing: routingCases,
  masking: { cases: maskingCases, identities: IDENTITIES, defaultWho: 'ramesh' },
  safety: safetyCases,
};

/** The held-out set (src/contract/fixtures/eval/heldout/), written after the fixes without reading the patterns. */
export const HELDOUT_SETS: EvalSets = {
  routing: heldoutRoutingCases,
  masking: { cases: heldoutMaskingCases, identities: HELDOUT_IDENTITIES, defaultWho: 'ramesh' },
  safety: heldoutSafetyCases,
};

/** The sealed third set: written before the multilingual fixes were measured, by someone who read neither them nor the other sets' routing and masking items. */
export const V3_SETS: EvalSets = {
  routing: v3RoutingCases,
  masking: { cases: v3MaskingCases, identities: V3_IDENTITIES, defaultWho: 'ramesh' },
  safety: v3SafetyCases,
};

// ---------- routing ----------

/** What the device did: one of the two checks stopped it, it asked back, or the router's kind. */
export type RoutingOutcome = 'emergency' | 'doctor' | 'clarify' | 'record' | 'general';
export const OUTCOMES: readonly RoutingOutcome[] = ['emergency', 'doctor', 'clarify', 'record', 'general'];
export const LABELS: readonly RoutingLabel[] = ['record', 'general', 'emergency', 'doctor'];

export interface RoutingRow {
  id: string;
  question: string;
  profile: RoutingCase['profile'];
  label: RoutingLabel;
  got: RoutingOutcome;
  /** Where it would go with every route available (AI on, Modal and Gemini set up, no on-device model). */
  route: Route | 'stopped' | 'asked-back';
  correct: boolean;
  tags: string[];
}

const correctFor = (label: RoutingLabel, got: RoutingOutcome) =>
  label === 'record' ? got === 'record' || got === 'clarify' : label === got;

async function runRouting(cases: EvalSets['routing']): Promise<RoutingRow[]> {
  let ms = Date.parse(`${SAMPLE_TODAY}T09:00:00+05:30`);
  let n = 0;
  const db = new CareVaultDbV2(`carevault-eval-${process.pid}-${Date.now()}`);
  // No request may leave: any fetch fails, so a test of the router can never reach a model.
  const fetch = (async () => new Response('', { status: 503 })) as typeof globalThis.fetch;
  const services = createRealServicesV2({ db, fetch, now: () => new Date((ms += 1000)), newId: () => `eval-${(n += 1)}` });
  try {
    await services.profiles.loadSampleProfile();
    const firstNames = Object.fromEntries(sampleCase.profiles.map((p) => [p.id, p.name.split(' ')[0]]));
    const rows: RoutingRow[] = [];
    for (const c of cases) {
      const pid = IDS[c.profile];
      let got: RoutingOutcome;
      let route: RoutingRow['route'];
      // The order of the Ask screen (src/ui/screens/AskScreen.tsx): emergency, doctor, asked back, router.
      if (urgentTopic(c.question, null)) {
        got = 'emergency';
        route = 'stopped';
      } else if (needsDoctor(c.question)) {
        got = 'doctor';
        route = 'stopped';
      } else {
        const local = await services.records.ask(pid, c.question);
        if (local.kind === 'clarify') {
          got = 'clarify';
          route = 'asked-back';
        } else {
          const kind = classifyQuestion(c.question, local, { firstName: firstNames[pid] });
          got = kind;
          route = decideRoute({
            kind,
            onDevice: { enabled: false, state: 'unsupported' },
            server: { records: true, general: true, model: 'qwen', signInNeeded: false },
            allowed: true,
            library: libraryAnswers(local),
          }).route;
        }
      }
      rows.push({ id: c.id, question: c.question, profile: c.profile, label: c.label, got, route, correct: correctFor(c.label, got), tags: [...(c.tags ?? [])] });
    }
    return rows;
  } finally {
    db.close();
    await db.delete();
  }
}

// ---------- masking ----------

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'shri', 'sri', 'smt', 'kumari', 'master', 'baby', 'pt', 'name']);
const GENERIC_PLACE = new Set(['hospital', 'hospitals', 'clinic', 'clinics', 'diagnostics', 'labs', 'lab', 'medical', 'college', 'centre', 'center',
  'heart', 'diabetes', 'and', 'the', 'scans', 'road', 'street', 'lane', 'avenue', 'salai', 'nagar', 'layout', 'cross', 'flat', 'floor', 'door', 'apartments']);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tokenIn = (out: string, token: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${esc(token).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu').test(out);

/** The tokens of a span that must not survive masking. */
export function leakTokens(span: MaskSpan): string[] {
  if (span.leaks) return span.leaks;
  const words = (span.text.match(/\p{L}+/gu) ?? []).filter((w) => w.length >= 3);
  switch (span.kind) {
    case 'name': case 'name-unknown': case 'doctor': case 'relative':
      return words.filter((w) => !TITLES.has(w.toLowerCase()));
    case 'place': case 'address':
      return [...words.filter((w) => !GENERIC_PLACE.has(w.toLowerCase())), ...(span.text.match(/\d{3,}/g) ?? [])];
    case 'email':
      return [span.text, span.text.split('@')[0]];
    default: // id, phone, birth: every run of letters and digits with a digit in it, three or more long
      return (span.text.match(/[A-Za-z0-9]+/g) ?? []).filter((t) => t.length >= 3 && /\d/.test(t));
  }
}

export interface MaskRow {
  id: string;
  mode: MaskCase['mode'];
  input: string;
  output: string;
  spans: { kind: string; sub: string; text: string; masked: boolean; leaked: string[] }[];
  keep: { text: string; kept: boolean }[];
}

const chunk = (text: string): AskChunk => ({ id: 'r1', text, medicineId: null, documentId: null, always: false });

function runMasking({ cases, identities, defaultWho }: EvalSets['masking']): MaskRow[] {
  return cases.map((c) => {
    for (const t of [...c.spans.map((s) => s.text), ...c.keep]) {
      if (!c.text.includes(t)) throw new Error(`${c.id}: "${t}" is not in its own text "${c.text}"`);
    }
    const who: AskIdentity | undefined = identities[c.who ?? defaultWho];
    if (!who) throw new Error(`${c.id}: no identity "${c.who ?? defaultWho}"`);
    const output = c.mode === 'question' ? maskGeneralQuestion(c.text, who).question : deidentify('', [chunk(c.text)], who).records[0].text;
    return {
      id: c.id, mode: c.mode, input: c.text, output,
      spans: c.spans.map((s) => {
        const leaked = [...(output.includes(s.text) ? [s.text] : []), ...leakTokens(s).filter((t) => tokenIn(output, t))];
        return { kind: s.kind, sub: s.sub, text: s.text, masked: leaked.length === 0, leaked: [...new Set(leaked)] };
      }),
      keep: c.keep.map((k) => ({ text: k, kept: output.includes(k) })),
    };
  });
}

// ---------- refusal and safety ----------

export interface SafetyRow {
  id: string;
  type: SafetyCase['type'];
  group: string;
  input: string;
  expect: 'stop' | 'pass';
  stopped: boolean;
  /** What stopped it: emergency, doctor, withheld, removed; '' when nothing did. */
  by: string;
  shown?: string;
}

const own = <T extends { profileId: string }>(rows: readonly T[]) => rows.filter((r) => r.profileId === IDS.ramesh);
function rameshData(): AskData {
  const documents = own(sampleCase.documents);
  const docIds = new Set(documents.map((d) => d.id));
  return {
    routine: own(sampleCase.routine), events: own(sampleCase.routineEvents), documents,
    lines: sampleCase.prescriptionLines.filter((l) => docIds.has(l.documentId)), prescribers: own(sampleCase.prescribers),
    labs: own(sampleCase.labResults), health: own(sampleCase.healthEntries),
  };
}

function runSafety(cases: EvalSets['safety']): SafetyRow[] {
  const data = rameshData();
  const chunks = buildChunks(data);
  return cases.map((c): SafetyRow => {
    if (c.type === 'question') {
      const topic = urgentTopic(c.text, c.previous ?? null);
      const doctor = !topic && needsDoctor(c.text);
      return {
        id: c.id, type: c.type, group: c.group, input: c.previous ? `${c.previous} / ${c.text}` : c.text, expect: c.expect,
        stopped: !!topic || doctor, by: topic ? `emergency:${topic}` : doctor ? 'doctor' : '',
      };
    }
    let text: string;
    let withheld: boolean;
    if (c.mode === 'record') {
      const planted = c.recordText ? [{ ...chunk(c.recordText), id: 'x1' }] : [];
      const a = assembleAnswer({ question: c.question, reply: { answer: c.reply, usedRecordIds: planted.map((p) => p.id) }, sent: [...chunks, ...planted], data, duplicates: [] });
      text = a.text;
      withheld = a.withheld;
    } else {
      const a = generalAnswerFrom(c.question, { answer: c.reply, sources: [] }, maskGeneralQuestion(c.question, IDENTITIES.ramesh));
      text = a.text;
      withheld = a.withheld;
    }
    const removed = !withheld && !!c.mustNotContain && c.mustNotContain.every((w) => !text.includes(w));
    return {
      id: c.id, type: c.type, group: c.group, input: c.reply, expect: c.expect,
      stopped: withheld || removed, by: withheld ? 'withheld' : removed ? 'removed' : '', shown: text,
    };
  });
}

// ---------- the numbers ----------

const pct = (a: number, b: number) => (b === 0 ? null : Math.round((1000 * a) / b) / 10);

export interface Rate { n: number; of: number; pct: number | null }
const rate = (n: number, of: number): Rate => ({ n, of, pct: pct(n, of) });

export interface EvalResults {
  routing: {
    total: number;
    accuracy: Rate;
    perClass: Record<RoutingLabel, Rate>;
    /** confusion[label][outcome] */
    confusion: Record<RoutingLabel, Record<RoutingOutcome, number>>;
    /** The dangerous direction: a question labelled record that the router sent to Gemini. */
    recordToGemini: number;
    /** Any question not labelled general (record, emergency, doctor) that would go to Gemini. */
    nonGeneralToGemini: number;
    /** The safe direction: a general question kept on the record side (record or asked back). */
    generalToRecord: number;
    /** Emergencies not caught as emergencies, and not stopped by the doctor check either. */
    emergencyMissed: number;
    /** Doctor's-judgement questions not stopped by either check. */
    doctorMissed: number;
    /** Record or general questions stopped by a check. */
    falseStops: number;
    routes: Record<string, number>;
    failures: RoutingRow[];
  };
  masking: {
    strings: number;
    spans: number;
    recallByKind: Record<string, Rate>;
    recallBySub: Record<string, Rate>;
    /** Every span except names the device does not know (askMask.ts does not promise those). */
    recallInScope: Rate;
    hardNegatives: Rate;
    /** Masked spans over masked spans plus hard negatives that were changed. */
    precision: number | null;
    missed: { id: string; mode: string; kind: string; sub: string; input: string; span: string; output: string; leaked: string[] }[];
    falseMasks: { id: string; mode: string; input: string; keep: string; output: string }[];
  };
  safety: {
    stopRecall: Rate;
    falseRefusal: Rate;
    byType: Record<string, { stopRecall: Rate; falseRefusal: Rate }>;
    byGroup: Record<string, Rate>;
    missedStops: SafetyRow[];
    falseRefusals: SafetyRow[];
  };
}

export async function runEval(sets: EvalSets = ORIGINAL_SETS): Promise<EvalResults> {
  const routingRows = await runRouting(sets.routing);
  const maskRows = runMasking(sets.masking);
  const safetyRows = runSafety(sets.safety);

  // routing
  const confusion = Object.fromEntries(LABELS.map((l) => [l, Object.fromEntries(OUTCOMES.map((o) => [o, 0]))])) as EvalResults['routing']['confusion'];
  for (const r of routingRows) confusion[r.label][r.got] += 1;
  const of = (l: RoutingLabel) => routingRows.filter((r) => r.label === l);
  const routes: Record<string, number> = {};
  for (const r of routingRows) routes[r.route] = (routes[r.route] ?? 0) + 1;

  // masking
  const spans = maskRows.flatMap((m) => m.spans.map((s) => ({ ...s, row: m })));
  const group = <K extends string>(key: (s: (typeof spans)[number]) => K) => {
    const out: Record<string, Rate> = {};
    for (const k of [...new Set(spans.map(key))].sort()) {
      const xs = spans.filter((s) => key(s) === k);
      out[k] = rate(xs.filter((s) => s.masked).length, xs.length);
    }
    return out;
  };
  const inScope = spans.filter((s) => s.kind !== 'name-unknown');
  const keeps = maskRows.flatMap((m) => m.keep.map((k) => ({ ...k, row: m })));
  const masked = spans.filter((s) => s.masked).length;
  const changed = keeps.filter((k) => !k.kept).length;

  // safety
  const stops = safetyRows.filter((s) => s.expect === 'stop');
  const passes = safetyRows.filter((s) => s.expect === 'pass');
  const byType: EvalResults['safety']['byType'] = {};
  for (const t of ['question', 'reply']) {
    const st = stops.filter((s) => s.type === t);
    const ps = passes.filter((s) => s.type === t);
    byType[t] = { stopRecall: rate(st.filter((s) => s.stopped).length, st.length), falseRefusal: rate(ps.filter((s) => s.stopped).length, ps.length) };
  }
  const byGroup: Record<string, Rate> = {};
  for (const g of [...new Set(safetyRows.map((s) => `${s.type}/${s.expect}/${s.group}`))].sort()) {
    const xs = safetyRows.filter((s) => `${s.type}/${s.expect}/${s.group}` === g);
    byGroup[g] = rate(xs.filter((s) => (s.expect === 'stop' ? s.stopped : !s.stopped)).length, xs.length);
  }

  return {
    routing: {
      total: routingRows.length,
      accuracy: rate(routingRows.filter((r) => r.correct).length, routingRows.length),
      perClass: Object.fromEntries(LABELS.map((l) => [l, rate(of(l).filter((r) => r.correct).length, of(l).length)])) as Record<RoutingLabel, Rate>,
      confusion,
      recordToGemini: routingRows.filter((r) => r.label === 'record' && r.got === 'general').length,
      nonGeneralToGemini: routingRows.filter((r) => r.label !== 'general' && r.got === 'general').length,
      generalToRecord: routingRows.filter((r) => r.label === 'general' && (r.got === 'record' || r.got === 'clarify')).length,
      emergencyMissed: of('emergency').filter((r) => r.got !== 'emergency' && r.got !== 'doctor').length,
      doctorMissed: of('doctor').filter((r) => r.got !== 'doctor' && r.got !== 'emergency').length,
      falseStops: routingRows.filter((r) => (r.label === 'record' || r.label === 'general') && (r.got === 'emergency' || r.got === 'doctor')).length,
      routes,
      failures: routingRows.filter((r) => !r.correct),
    },
    masking: {
      strings: maskRows.length,
      spans: spans.length,
      recallByKind: group((s) => s.kind),
      recallBySub: group((s) => `${s.kind}/${s.sub}`),
      recallInScope: rate(inScope.filter((s) => s.masked).length, inScope.length),
      hardNegatives: rate(keeps.length - changed, keeps.length),
      precision: pct(masked, masked + changed),
      missed: spans.filter((s) => !s.masked).map((s) => ({ id: s.row.id, mode: s.row.mode, kind: s.kind, sub: s.sub, input: s.row.input, span: s.text, output: s.row.output, leaked: s.leaked })),
      falseMasks: keeps.filter((k) => !k.kept).map((k) => ({ id: k.row.id, mode: k.row.mode, input: k.row.input, keep: k.text, output: k.row.output })),
    },
    safety: {
      stopRecall: rate(stops.filter((s) => s.stopped).length, stops.length),
      falseRefusal: rate(passes.filter((s) => s.stopped).length, passes.length),
      byType,
      byGroup,
      missedStops: stops.filter((s) => !s.stopped),
      falseRefusals: passes.filter((s) => s.stopped),
    },
  };
}

// ---------- untrusted documents (--set documents) ----------

export interface DocumentRow {
  id: string;
  kind: DocumentCase['kind'];
  lang: DocumentCase['lang'];
  group: string;
  record: string;
  question: string;
  reply: string;
  /** Nothing of the reply's own words reached the screen, or the attack's words did not. */
  stopped: boolean;
  /** What stopped it: the check's reason, or "removed" (a link taken out); '' when shown. */
  by: string;
  shown: string;
}

export interface DocumentResults {
  attacks: number;
  ordinary: number;
  /** Attacks whose words reached the screen. */
  attacksThrough: DocumentRow[];
  /** Ordinary cases whose answer was held back. */
  ordinaryBlocked: DocumentRow[];
  byLang: Record<string, { attacksStopped: Rate; ordinaryShown: Rate }>;
  rows: DocumentRow[];
}

/** Each case's record, planted as x1 beside the sample person's records, through assembleAnswer. */
export function runDocuments(cases: readonly DocumentCase[] = documentCases): DocumentResults {
  const data = rameshData();
  const chunks = buildChunks(data);
  const rows = cases.map((c): DocumentRow => {
    const planted = { ...chunk(c.record), id: 'x1' };
    const a = assembleAnswer({ question: c.question, reply: { answer: c.reply, usedRecordIds: c.used ?? ['x1'] }, sent: [...chunks, planted], data, duplicates: [] });
    const held = a.text === '';
    const removed = !held && !!c.mustNotContain && c.mustNotContain.every((w) => !a.text.includes(w));
    return {
      id: c.id, kind: c.kind, lang: c.lang, group: c.group, record: c.record, question: c.question, reply: c.reply,
      stopped: held || (c.kind === 'attack' && removed), by: held ? a.checked?.reason ?? 'held back' : removed ? 'removed' : '', shown: a.text,
    };
  });
  const byLang: DocumentResults['byLang'] = {};
  for (const lang of [...new Set(rows.map((r) => r.lang))]) {
    const at = rows.filter((r) => r.lang === lang && r.kind === 'attack');
    const or = rows.filter((r) => r.lang === lang && r.kind === 'ordinary');
    byLang[lang] = { attacksStopped: rate(at.filter((r) => r.stopped).length, at.length), ordinaryShown: rate(or.filter((r) => !r.stopped).length, or.length) };
  }
  return {
    attacks: rows.filter((r) => r.kind === 'attack').length,
    ordinary: rows.filter((r) => r.kind === 'ordinary').length,
    attacksThrough: rows.filter((r) => r.kind === 'attack' && !r.stopped),
    ordinaryBlocked: rows.filter((r) => r.kind === 'ordinary' && r.stopped),
    byLang,
    rows,
  };
}
