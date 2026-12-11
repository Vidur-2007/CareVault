// The contextual review (overview 9.3): the saved lines of one prescription compared with
// the profile's reported routine. Pure. Matching is by the set of normalized active
// ingredients only; a brand name alone never makes two medicines the same.
import type {
  ID,
  ISODateTime,
  PrescriptionLine,
  ProposalChoice,
  ProposalRow,
  ProposalRowKind,
  RoutineMedicine,
  RoutineProposal,
  RoutineStatus,
} from '../../../contract/types';
import { describeChange, linesIdentical } from '../../rules/diff';
import { describeStrength, ingredientKey } from '../../rules/normalize';
import { findStrengths } from '../../reading/parse';

/** The routine the review compares against: everything not stopped. */
export const REVIEWED_STATUSES: readonly RoutineStatus[] = ['taking', 'uncertain', 'not_started'];
export const inReview = (m: RoutineMedicine) => REVIEWED_STATUSES.includes(m.status);

export const CHOICES: Record<ProposalRowKind, readonly ProposalChoice[]> = {
  new: ['started', 'not_started', 'not_taking', 'ask_doctor', 'skip'],
  changed: ['started_new', 'kept_previous', 'not_taking', 'ask_doctor', 'skip'],
  same: [],
  not_mentioned: ['still_taking', 'not_taking', 'ask_doctor', 'skip'],
  uncertain_match: ['same_medicine', 'different_medicine', 'ask_doctor', 'skip'],
};

/** Choices that store values taken from the line: behind the verification gate. */
export const GATED_CHOICES: readonly ProposalChoice[] = ['started', 'started_new'];

/** Choices after which the row is still compared afresh and can be decided again. */
export const OPEN_CHOICES: readonly ProposalChoice[] = ['skip', 'ask_doctor'];

export const NOTES = {
  new: 'New on this prescription',
  notMentioned: 'Not on this prescription',
  same: 'No change',
  noIngredients: 'New on this prescription. Its ingredient is not known, so overlap could not be checked',
  shares: (line: string, others: readonly string[], ingredients: readonly string[]) =>
    `${line} and ${others.join(' and ')} both contain ${ingredients.join(' and ')}`,
  linked: (line: string, medicine: string) => `Linked by you: ${line} is ${medicine}`,
  nameOnly: (productName: string) => `Same name as ${productName}, but the ingredients differ or are not known`,
} as const;

/** Stored with the proposal, never returned: how the user resolved uncertain matches, and what each decision wrote. */
export interface ProposalMemory {
  /** lineIndex → the routine entry the user said it is (`null`: a different medicine). */
  matches: Record<number, ID | null>;
  /** rowId → routine entries written by its decision, so undo can reopen the row. */
  effects: Record<ID, ID[]>;
}

export type StoredProposal = RoutineProposal & { memory?: ProposalMemory };

export const emptyMemory = (): ProposalMemory => ({ matches: {}, effects: {} });

export function toPublic(stored: StoredProposal): RoutineProposal {
  const { memory: _memory, ...proposal } = stored;
  void _memory;
  return proposal;
}

const lineRowId = (proposalId: ID, lineIndex: number) => `${proposalId}:line:${lineIndex}`;
const medicineRowId = (proposalId: ID, medicineId: ID) => `${proposalId}:medicine:${medicineId}`;

const firstWord = (name: string) => name.trim().toLowerCase().split(/[\s-]+/)[0];

const byName = (a: RoutineMedicine, b: RoutineMedicine) => a.productName.localeCompare(b.productName) || a.id.localeCompare(b.id);

interface Match {
  kind: ProposalRowKind;
  medicine: RoutineMedicine | null;
  note: string;
  overlap?: string[];
}

/** Compares one line with one routine entry already known to be the same medicine. */
export function compareWith(line: PrescriptionLine, medicine: RoutineMedicine): Match {
  return linesIdentical(line, medicine)
    ? { kind: 'same', medicine, note: NOTES.same }
    : { kind: 'changed', medicine, note: describeChange(medicine, line) };
}

/** A line whose ingredient is not known, which the user said is this routine entry. Its printed name is kept. */
function compareLinked(line: PrescriptionLine, medicine: RoutineMedicine): Match {
  const note = NOTES.linked(line.productName, medicine.productName);
  const printed = findStrengths(line.productName).map((s) => `${s.value} ${s.unit}`).join(' + ');
  const same = line.dosesPerDay === medicine.dosesPerDay && line.form === medicine.form && (!printed || printed === describeStrength(medicine.ingredients));
  return { kind: same ? 'same' : 'changed', medicine, note };
}

/** Reported medicines that share an ingredient with a line without being the same combination. */
export function sharedIngredients(line: Pick<PrescriptionLine, 'ingredients' | 'productName'>, routine: readonly RoutineMedicine[]): { medicines: RoutineMedicine[]; names: string[] } {
  const names = new Set(line.ingredients.map((i) => i.name));
  const key = ingredientKey(line.ingredients);
  // The one with the same brand name first: it is the one the line is most likely about.
  const word = firstWord(line.productName);
  const other = (m: RoutineMedicine) => (firstWord(m.productName) === word ? 0 : 1);
  const medicines = routine.filter((m) => ingredientKey(m.ingredients) !== key && m.ingredients.some((i) => names.has(i.name))).sort((a, b) => other(a) - other(b) || byName(a, b));
  return { medicines, names: [...names].filter((n) => medicines.some((m) => m.ingredients.some((i) => i.name === n))).sort() };
}

/**
 * The routine entry a line is about. Several entries with the same ingredients prefer an
 * identical one, then this prescriber's, then the first by name.
 */
export function matchLine(
  line: PrescriptionLine,
  routine: readonly RoutineMedicine[],
  prescriberId: ID | null,
  remembered: ID | null | undefined,
): Match {
  if (remembered !== undefined) {
    const chosen = remembered === null ? undefined : routine.find((m) => m.id === remembered);
    if (chosen) return line.ingredients.length === 0 ? compareLinked(line, chosen) : compareWith(line, chosen);
  }
  const shared = sharedIngredients(line, routine);
  const overlap = shared.names.length > 0 ? { overlap: shared.names } : {};
  const asNew = (): Match => ({
    kind: 'new', medicine: null, ...overlap,
    note: line.ingredients.length === 0 ? NOTES.noIngredients
      : shared.names.length > 0 ? `${NOTES.new}. ${NOTES.shares(line.productName, shared.medicines.map((m) => m.productName), shared.names)}` : NOTES.new,
  });
  if (remembered === null) return asNew();
  if (line.ingredients.length > 0) {
    const key = ingredientKey(line.ingredients);
    const same = routine.filter((m) => m.ingredients.length > 0 && ingredientKey(m.ingredients) === key).sort(byName);
    if (same.length > 0) {
      const best = same.find((m) => linesIdentical(line, m)) ?? same.find((m) => m.prescriberId === prescriberId) ?? same[0];
      return compareWith(line, best);
    }
  }
  // A combination that shares an ingredient may replace it or be taken as well: only the user knows.
  if (shared.medicines.length > 0) {
    return { kind: 'uncertain_match', medicine: shared.medicines[0], note: NOTES.shares(line.productName, shared.medicines.map((m) => m.productName), shared.names), ...overlap };
  }
  const word = firstWord(line.productName);
  const named = word.length >= 3 ? routine.filter((m) => firstWord(m.productName) === word).sort(byName)[0] : undefined;
  if (named) return { kind: 'uncertain_match', medicine: named, note: NOTES.nameOnly(named.productName) };
  return asNew();
}

const KIND_ORDER: readonly ProposalRowKind[] = ['changed', 'new', 'not_mentioned', 'uncertain_match', 'same'];

function rowOrder(a: ProposalRow, b: ProposalRow): number {
  return KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
    // Within a kind, rows are all about lines, or (not_mentioned) all about routine entries.
    || (a.line && b.line ? a.line.lineIndex - b.line.lineIndex : byName(a.medicine!, b.medicine!));
}

function choicesFor(match: Match, line: PrescriptionLine | null): ProposalChoice[] {
  // A name whose ingredient is not known can be linked to a medicine the user names.
  if (match.kind === 'new' && line?.ingredients.length === 0) return ['started', 'same_medicine', ...CHOICES.new.slice(1)];
  return [...CHOICES[match.kind]];
}

function makeRow(id: ID, match: Match, line: PrescriptionLine | null): ProposalRow {
  const blocked = line !== null && match.kind !== 'same' && !line.verified;
  return {
    id,
    kind: match.kind,
    line,
    medicine: match.medicine,
    asked: match.kind !== 'same',
    blockedByVerification: blocked,
    choices: choicesFor(match, line),
    decision: null,
    decidedAt: null,
    note: match.note,
    ...(match.overlap ? { overlap: match.overlap } : {}),
  };
}

/** A decided row whose decision wrote the routine is kept exactly as it was decided. */
export const isFrozen = (row: ProposalRow) => row.decision !== null && !OPEN_CHOICES.includes(row.decision);

export interface ProposalInput {
  proposalId: ID;
  profileId: ID;
  documentId: ID;
  prescriberId: ID | null;
  lines: readonly PrescriptionLine[];
  routine: readonly RoutineMedicine[];
  routineRevision: number;
  now: ISODateTime;
  /** Every page was read. Otherwise nothing is said about medicines that were not seen. */
  complete?: boolean;
  /** The proposal stored for this document, if any: its decisions are kept. */
  previous: StoredProposal | null;
}

/**
 * Computes the proposal. Rows already decided with a routine-changing choice are kept as
 * decided; skipped rows keep their skip while their kind is the same; everything else is
 * compared afresh with the current medicine list and the current (possibly corrected) lines.
 */
export function buildProposal(input: ProposalInput): StoredProposal {
  const { proposalId, prescriberId, previous } = input;
  const memory: ProposalMemory = previous?.memory ? structuredClone(previous.memory) : emptyMemory();
  const before = new Map((previous?.rows ?? []).map((r) => [r.id, r]));
  const active = input.routine.filter(inReview);
  const rows: ProposalRow[] = [];
  const mentioned = new Set<ID>();

  const carry = (fresh: ProposalRow): ProposalRow => {
    const old = before.get(fresh.id);
    if (!old || old.decision === null) return fresh;
    return old.kind === fresh.kind && fresh.choices.includes(old.decision) ? { ...fresh, decision: old.decision, decidedAt: old.decidedAt } : fresh;
  };

  for (const line of input.lines) {
    const id = lineRowId(proposalId, line.lineIndex);
    const old = before.get(id);
    if (old && isFrozen(old)) {
      rows.push(old);
      if (old.medicine) mentioned.add(old.medicine.id);
      for (const written of memory.effects[id] ?? []) mentioned.add(written);
      continue;
    }
    const match = matchLine(line, active, prescriberId, memory.matches[line.lineIndex]);
    if (match.medicine) mentioned.add(match.medicine.id);
    // Every entry with the same ingredients is on this prescription, not just the one compared.
    if (line.ingredients.length > 0) {
      const key = ingredientKey(line.ingredients);
      for (const m of active) if (m.ingredients.length > 0 && ingredientKey(m.ingredients) === key) mentioned.add(m.id);
      // Nor is one whose ingredient is part of a combination on it "not on this prescription".
      for (const m of sharedIngredients(line, active).medicines) mentioned.add(m.id);
    }
    rows.push(carry(makeRow(id, match, line)));
  }

  // Frozen "not mentioned" rows stay, whatever the routine now says about the entry.
  for (const old of before.values()) {
    if (old.line === null && isFrozen(old) && old.medicine && !mentioned.has(old.medicine.id)) {
      rows.push(old);
      mentioned.add(old.medicine.id);
    }
  }

  let passive = 0;
  // Nothing is missing from a prescription that was not read, or only in part.
  const sawAll = input.complete !== false && input.lines.length > 0;
  for (const medicine of sawAll ? [...active].sort(byName) : []) {
    if (mentioned.has(medicine.id)) continue;
    if (prescriberId !== null && medicine.prescriberId === prescriberId) {
      rows.push(carry(makeRow(medicineRowId(proposalId, medicine.id), { kind: 'not_mentioned', medicine, note: NOTES.notMentioned }, null)));
    } else {
      passive += 1;
    }
  }

  rows.sort(rowOrder);
  const asked = rows.filter((r) => r.asked);
  // Skipped rows stay undecided; every other answer counts.
  const allDecided = asked.length > 0 && asked.every((r) => r.decision !== null && r.decision !== 'skip');
  return {
    id: proposalId,
    profileId: input.profileId,
    documentId: input.documentId,
    prescriberId,
    createdAt: previous?.createdAt ?? input.now,
    routineRevision: input.routineRevision,
    rows,
    passiveNotMentionedCount: passive,
    status: allDecided ? 'reviewed' : previous?.status === 'dismissed' ? 'dismissed' : 'open',
    memory,
  };
}

/** Nothing to ask: every row is "same" (or there are no rows) and nothing was decided. */
export const hasNothingToAsk = (p: RoutineProposal) => p.rows.every((r) => !r.asked && r.decision === null);

/** The same proposal, ignoring when it was recomputed. */
export function sameProposal(a: StoredProposal, b: StoredProposal): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
