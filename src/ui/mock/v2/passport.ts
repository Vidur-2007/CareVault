// Passport and attention rules for the v2 mock (overview 9.5, 9.6).
import * as T from '../../../contract/types';
import { ageOn } from '../../../contract/medicineSafety';
import { safetyFindings, toPassportFindings } from '../../../contract/safetyFindings';
import { alongside, lineFindings, linesAsMedicines } from '../../../contract/prescriptionCheck';
import { COMPOSITION_UNKNOWN, isOwnerPending, overlapUncheckedFlag, unresolvedLines } from '../../../contract/review';
import { localDay } from '../../../contract/today';
import type { MockCtx } from './state';
import { DUPLICATE_WORDING, evidenceOf, ingredientTotals, nextVisit, refreshProposal } from './routine';
import { addDays, identical } from './text';

export function getProfile(ctx: MockCtx, id: T.ID): T.Profile {
  const p = ctx.state.profiles.find((x) => x.id === id);
  if (!p) throw new T.ServiceError('not_found', 'This profile is not on this device.');
  return p;
}

/** Adds the computed `ownerPending`, as the core does. */
export const withOwner = (ctx: MockCtx, d: T.DocumentRecord): T.DocumentRecord =>
  (isOwnerPending(d, evidenceOf(ctx, d.id)) ? { ...d, ownerPending: true } : d);

/** The profile's records that are known to be this person's. */
export const ownDocuments = (ctx: MockCtx, profileId: T.ID) =>
  ctx.state.documents.filter((d) => d.profileId === profileId && !isOwnerPending(d, evidenceOf(ctx, d.id)));

const RECENT_KIND: Partial<Record<T.RoutineEventType, T.Passport['recentChanges'][number]['kind']>> = {
  added: 'started', restarted: 'started', changed: 'changed', stopped: 'stopped', not_started: 'not_started',
};

function recentText(e: T.RoutineEvent, kind: T.Passport['recentChanges'][number]['kind']): string {
  const name = (e.after ?? e.before)?.productName ?? 'A medicine';
  switch (kind) {
    case 'started': return e.type === 'restarted' ? `Reported taking ${name} again` : `Reported taking ${name}`;
    case 'stopped': return `Stopped ${name}`;
    case 'not_started': return `${name} prescribed, not started`;
    default: return e.before === null ? `${name} (${e.detail})` : `${name}: ${e.detail}`;
  }
}

function duplicateFlags(ctx: MockCtx, profileId: T.ID): string[] {
  return ingredientTotals(ctx, profileId).map((t) => {
    const names = t.parts.map((p) => p.productName);
    const list = names.length === 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    return `${list} (${t.ingredient}). ${DUPLICATE_WORDING}`;
  });
}

/** Every safety finding, from the shared function: the same list as the core's. */
function findingsOf(ctx: MockCtx, profileId: T.ID): T.AttentionItem[] {
  const { state } = ctx;
  const routine = state.routine.filter((m) => m.profileId === profileId);
  const profile = state.profiles.find((p) => p.id === profileId);
  return safetyFindings({
    routine,
    health: state.health.filter((h) => h.profileId === profileId),
    age: ageOn(profile?.birthYear ?? null, ctx.today(profileId)),
    labs: state.labResults.filter((r) => r.profileId === profileId),
    duplicates: ingredientTotals(ctx, profileId).map((t) => ({
      ingredient: t.ingredient, medicines: t.parts.map((p) => ({ id: p.medicineId, productName: p.productName })),
    })),
  });
}

/**
 * attention.check: the shared findings for a prescription's confirmed lines with the medicines that
 * may be taken now (contract/prescriptionCheck.ts). Duplicates are found as the mock's totals do:
 * the same ingredient name in two medicines.
 */
export function checkLines(ctx: MockCtx, profileId: T.ID, lines: readonly T.ExtractedLine[]): T.AttentionItem[] {
  const { state } = ctx;
  const profile = state.profiles.find((p) => p.id === profileId);
  const now = state.routine.filter((m) => m.profileId === profileId && (m.status === 'taking' || m.status === 'uncertain'));
  const medicines = [...alongside(now, lines), ...linesAsMedicines(profileId, lines, ctx.now())];
  const byIngredient = new Map<string, T.RoutineMedicine[]>();
  for (const m of medicines) {
    for (const name of new Set(m.ingredients.map((i) => i.name.toLowerCase().trim()).filter(Boolean))) {
      byIngredient.set(name, [...(byIngredient.get(name) ?? []), m]);
    }
  }
  return lineFindings(safetyFindings({
    routine: medicines,
    health: state.health.filter((h) => h.profileId === profileId),
    age: ageOn(profile?.birthYear ?? null, ctx.today(profileId)),
    labs: state.labResults.filter((r) => r.profileId === profileId),
    duplicates: [...byIngredient.entries()].filter(([, group]) => group.length > 1)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ingredient, group]) => ({ ingredient, medicines: group.map((m) => ({ id: m.id, productName: m.productName })) })),
  }));
}

/** passport.live: computed now, never stored. */
export function livePassport(ctx: MockCtx, profileId: T.ID): T.Passport {
  const { state } = ctx;
  const documents = ownDocuments(ctx, profileId);
  const lines = state.lines.filter((l) => documents.some((d) => d.id === l.documentId));
  const proposals = state.proposals.filter((p) => documents.some((d) => d.id === p.proposal.documentId)).map((p) => refreshProposal(ctx, p));
  const paperOf = (m: T.RoutineMedicine): Pick<T.Passport['currentMedicines'][number], 'sourceDocument' | 'paperCheck'> => {
    const doc = documents.find((d) => d.id === m.sourceDocumentId);
    if (!doc) return { sourceDocument: null, paperCheck: null };
    const line = lines.find((l) => l.documentId === doc.id && l.productName === m.productName && identical(l, m));
    return { sourceDocument: { title: doc.title, clinicalDate: doc.clinicalDate }, paperCheck: line ? (line.verified ? 'checked' : 'not_checked') : null };
  };
  const unknownComposition = (m: T.RoutineMedicine) => m.ingredients.length === 0;
  const profile = getProfile(ctx, profileId);
  const today = ctx.today(profileId);
  const visit = nextVisit(ctx, profileId);
  const prescriber = (id: T.ID | null) => state.prescribers.find((p) => p.id === id) ?? null;
  const mine = state.routine.filter((m) => m.profileId === profileId);
  const health = state.health.filter((h) => h.profileId === profileId);
  const allergies = health.filter((h) => h.kind === 'allergy');

  // The visit's prescriber first, then other prescribers by name, then no prescriber; by product name within.
  const group = (m: T.RoutineMedicine) => {
    if (visit && m.prescriberId === visit.prescriberId) return '0';
    const p = prescriber(m.prescriberId);
    return p ? `1 ${p.name.toLowerCase()}` : '2';
  };
  const current = mine
    .filter((m) => m.status === 'taking')
    .sort((a, b) => group(a).localeCompare(group(b)) || a.productName.localeCompare(b.productName));

  const unconfirmed = mine
    .filter((m) => m.status !== 'stopped' && (m.status === 'uncertain' || m.legacyReviewPending))
    .sort((a, b) => a.productName.localeCompare(b.productName))
    .map((m) => ({
      productName: m.productName,
      reason: m.legacyReviewPending ? 'From the earlier version of CareVault; not reviewed yet' : 'Current use not confirmed',
    }));

  const since = addDays(today, -90);
  const recentChanges = state.events
    .filter((e) => e.profileId === profileId && localDay(e.at) >= since && RECENT_KIND[e.type])
    .filter((e) => !state.events.some((u) => u.undoesEventId === e.id))
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((e) => {
      const kind = RECENT_KIND[e.type]!;
      const paper = documents.find((d) => d.id === e.documentId && d.kind !== 'medicine_pack')?.clinicalDate;
      return { kind, text: recentText(e, kind), on: localDay(e.at), ...(paper ? { prescribedOn: paper } : {}) };
    });

  const visitPrescriber = visit ? prescriber(visit.prescriberId) : null;
  return {
    profileId,
    patientName: profile.name,
    patientAge: profile.birthYear === null ? null : Number(today.slice(0, 4)) - profile.birthYear,
    emergencyContact: profile.emergencyContact,
    preparedBy: profile.caregiverName
      ? [profile.caregiverName, profile.caregiverRelation].filter(Boolean).join(', ')
      : profile.name,
    preparedOn: today,
    visit: visit ? { at: visit.at, prescriberName: visitPrescriber?.name ?? '', specialty: visitPrescriber?.specialty ?? '' } : null,
    currentMedicines: current.map((m) => ({
      productName: m.productName,
      ingredientsText: unknownComposition(m) ? COMPOSITION_UNKNOWN : m.ingredients.map((i) => `${i.name} ${i.strength} ${i.unit}`).join(' + '),
      instruction: m.instruction,
      prescriberName: prescriber(m.prescriberId)?.name ?? null,
      source: m.source,
      lastConfirmedOn: m.lastConfirmedAt ? localDay(m.lastConfirmedAt) : null,
      ...paperOf(m),
      medicineId: m.id,
      schedule: m.schedule ?? null,
      reason: m.reason ?? null,
    })),
    unconfirmed,
    unresolved: unresolvedLines({
      documents, lines, evidence: state.evidence,
      rows: new Map(proposals.map((p) => [p.documentId, p.rows.filter((r) => r.line).map((r) => ({
        lineIndex: r.line!.lineIndex, kind: r.kind, decided: r.decision !== null && r.decision !== 'skip' && r.decision !== 'ask_doctor',
      }))])),
    }),
    allergies: allergies.some((a) => a.noneKnown)
      ? { state: 'none_known', items: [] }
      : allergies.length ? { state: 'listed', items: allergies.map((a) => a.text) } : { state: 'not_recorded', items: [] },
    conditions: health.filter((h) => h.kind === 'condition').map((h) => h.text),
    procedures: health.filter((h) => h.kind === 'procedure').map((h) => h.text),
    recentChanges,
    flags: [
      ...duplicateFlags(ctx, profileId),
      ...mine.filter((m) => (m.status === 'taking' || m.status === 'uncertain') && unknownComposition(m)).map((m) => overlapUncheckedFlag(m.productName)),
    ],
    findings: toPassportFindings(
      findingsOf(ctx, profileId),
      mine.filter((m) => (m.status === 'taking' || m.status === 'uncertain') && unknownComposition(m)).map((m) => m.productName).sort(),
    ),
    documents: (visit?.sharedDocumentIds ?? [])
      .map((id) => state.documents.find((d) => d.id === id))
      .filter((d): d is T.DocumentRecord => d !== undefined)
      .map((d) => ({ documentId: d.id, title: d.title, kind: d.kind, clinicalDate: d.clinicalDate, sha256: d.sha256, removedAt: null })),
    questions: visit?.questions.map((q) => q.text) ?? [],
  };
}

/** attention.list: ids are stable for the same underlying condition. */
export function attentionItems(ctx: MockCtx, profileId: T.ID): T.AttentionItem[] {
  const { state } = ctx;
  const items: T.AttentionItem[] = [];
  const all = state.documents.filter((d) => d.profileId === profileId);
  const docs = ownDocuments(ctx, profileId);
  const findings = findingsOf(ctx, profileId);
  items.push(...findings.filter((f) => f.kind === 'allergy_match'));

  for (const d of docs) {
    const flagged = evidenceOf(ctx, d.id).filter((e) => e.status === 'needs_verification');
    if (!flagged.length) continue;
    items.push({
      id: `unverified:${d.id}`, kind: 'unverified_fields',
      title: flagged.length === 1 ? `Check one value in ${d.title}` : `Check ${flagged.length} values in ${d.title}`,
      body: 'Some values could not be read clearly. Nothing reaches the medicine list until they are checked.',
      documentId: d.id, medicineIds: [],
    });
  }
  for (const d of all) {
    if (docs.includes(d)) continue;
    items.push({
      id: `unassigned:${d.id}`, kind: 'unassigned_import',
      title: `Whose record is "${d.title}"?`,
      body: d.patientMatch === 'uncertain'
        ? `It only says ${d.patientNameRead ?? ''}, which is not enough to tell. Choose whose record it is, or remove it.`
        : `The name on it is ${d.patientNameRead ?? ''}. Choose whose record it is, or remove it.`,
      documentId: d.id, medicineIds: [],
    });
  }
  const legacy = state.routine.filter((m) => m.profileId === profileId && m.legacyReviewPending && m.status !== 'stopped');
  if (legacy.length) {
    items.push({
      id: `legacy:${profileId}`, kind: 'legacy_routine_review',
      title: legacy.length === 1 ? 'One medicine from the earlier version needs a look' : `${legacy.length} medicines from the earlier version need a look`,
      body: 'Say which of them are still taken. Until then they are listed as unconfirmed.',
      documentId: null, medicineIds: legacy.map((m) => m.id),
    });
  }
  // Then the same ingredient twice and the medicine cautions, as the core lists them.
  items.push(...findings.filter((f) => f.kind !== 'allergy_match'));
  return items;
}
