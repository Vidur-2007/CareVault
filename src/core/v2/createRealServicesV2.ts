// The real implementation of contract v2, built step by step (docs/specs/01-core.spec.md).
// Each write loads what it needs, decides with pure rules, and stores the result in one
// transaction; subscribers hear once per write. Every method of contract v2 is built.
import type { CareVaultServices } from '../../contract/services';
import { clarifyQuestion, withSearchWords } from '../../contract/askClarify';
import { asGeneralQuestion } from '../../contract/askRouter';
import { withLabValues } from '../../contract/askLabs';
import { generalAnswer, withLibrary } from '../../contract/askLibrary';
import { holdsMedicines } from '../../contract/documentKinds';
import { SAMPLE_DOCUMENT_FILES } from '../../contract/fixtures/sampleCase';
import {
  ServiceError,
  type AskAnswer,
  type CriticalField,
  type DocumentKind,
  type DocumentRecord,
  type ExtractionCandidate,
  type FieldEvidence,
  type GmailCandidate,
  type DuplicateInfo,
  type HealthEntry,
  type HealthEntryKind,
  type ID,
  type ISODate,
  type LabResult,
  type PrescriptionLine,
  type Prescriber,
  type Profile,
  type RoutineMedicine,
  type RoutineStatus,
  type Question,
  type ShareLink,
  type Visit,
} from '../../contract/types';
import { todayFor } from '../../contract/today';
import { alongside, lineFindings, linesAsMedicines } from '../../contract/prescriptionCheck';
import { safetyFindings } from '../../contract/safetyFindings';
import { ageOn } from '../../contract/medicineSafety';
import { checkDose, checkSupply } from '../../contract/doses';
import { cleanSchedule } from '../../contract/schedule';
import { applyLabDecision, labFromInput, labOrder, mergeReadResults, parseLabLines } from '../../contract/labs';
import { ingredientTotals } from '../rules/totals';
import { normalizeIngredients } from '../rules/normalize';
import { createChangeNotifier } from '../db/events';
import { exportBackupV2, importBackupV2, LAST_BACKUP_KEY } from './backup/backup';
import { byOrder, byTime, createReposV2, type ReposV2 } from './db/repos';
import { CareVaultDbV2 } from './db/schema';
import { createVault } from './vault/vault';
import type { ReadableLink } from './vault/sealing';
import { createVaultService } from './vault/service';
import { loadSampleProfiles, moveLoadedSampleDates } from './db/seed';
import { defaultReadingDepsV2, readFile, type ReadingDepsV2 } from './reading/read';
import { classify } from './rules/classify';
import { matchPatient, readPatientName } from './rules/patient';
import { assertBirthYear, assertLength, decideFields, isIsoDate, isOwnerPending, LIMITS } from '../../contract/review';
import { applyEvidence, buildEvidence, mergeEvidence, toExtractedLines } from './rules/verify';
import { attentionItems, duplicateIngredientGroups, mayBeTaken } from './rules/attention';
import { compositionUnknown } from './rules/composition';
import { documentsText, normalizeQuestion, parseQuestion, questionsAnswer, recordNamesIn, routineAnswer, HINT } from './rules/ask';
import { keptQuestions, planDecisions, rebuildWith } from './rules/decide';
import { buildPassport, planSnapshot } from './rules/passport';
import { ACTIVITY_KEY, activityEntry, addActivity, readActivity, type ActivityInput } from '../../contract/activity';
import { factAnswer } from '../../contract/askFacts';
import { answerOnDevice, assembleAnswer, buildChunks, generalAnswerFrom, isRecordLookup, MAX_CHUNKS, namedMedicinesAnswer, pickChunks } from '../../contract/assistant';
import { generalPayload, PREVIEW_STALE, recordsPayload, samePayload } from '../../contract/askCloud';
import { historyFor, maskedOnDevice } from '../../contract/askHistory';
import { askGeneralInServer, askInServer } from './ask/client';
import { deidentify, maskGeneralQuestion, otherPeople, type AskIdentity } from './ask/deidentify';
import { callApi, errorFor, isUnreachable } from './http';

import { medicinesByDocument, newestFirst, searchRecords } from './rules/search';
import { downloadSnapshot, linkStatus, previewSnapshot, revokeLink, uploadShare } from './share/client';
import { buildSharedReports, MAX_SHARE_CHARS, sealedChars, SHARE_HOURS_MESSAGE, sharePayload, tooLargeMessage, validShareHours } from '../../contract/visitShare';
import { createTokenSource, type TokenSource } from '../gmail/token';
import { detectMimeType } from '../../contract/fileType';
import { downloadAttachment, findCandidates as findGmailCandidates, MESSAGES as GMAIL_MESSAGES } from './gmail/api';
import { buildProposal, hasNothingToAsk, sameProposal, toPublic, type StoredProposal } from './rules/proposal';
import {
  assertLineReviewable,
  isLineVerified,
  planAdd,
  planHealthAdd,
  planResolveLegacy,
  planSetStatus,
  planSourceMoved,
  planUndo,
  planUpdate,
  reconcileSavedLines,
  refreshLines,
  writesRoutine,
  type RoutinePlan,
} from './rules/routine';

export interface RealServicesV2Options {
  /** Defaults to the app database, 'carevault'. */
  db?: CareVaultDbV2;
  /** Defaults to the device clock. */
  now?: () => Date;
  /** Defaults to crypto.randomUUID(). */
  newId?: () => ID;
  /** Defaults to the browser's fetch. */
  fetch?: typeof fetch;
  /** PBKDF2 iterations for backups. Lower only in tests. */
  backupIterations?: number;
  /** PBKDF2 iterations for the records passphrase. Lower only in tests. */
  vaultIterations?: number;
  /** The origin put into share links. Defaults to the page's own origin. */
  origin?: () => string;
  /** Gmail sign-in. Defaults to Google Identity Services with VITE_GOOGLE_CLIENT_ID. */
  gmailToken?: TokenSource;
  /** PDF, OCR and cloud reading. Defaults to the real engines, loaded on first use. */
  reading?: ReadingDepsV2;
}

const FIELD_ORDER: readonly CriticalField[] = [
  'document_date', 'patient_name', 'medicine_name', 'ingredient', 'strength', 'unit', 'frequency', 'instruction',
];

/** Document-level fields first, then each line in order, its fields in reading order. */
function evidenceOrder(a: FieldEvidence, b: FieldEvidence): number {
  return (a.lineIndex ?? -1) - (b.lineIndex ?? -1)
    || (a.ingredientIndex ?? -1) - (b.ingredientIndex ?? -1)
    || FIELD_ORDER.indexOf(a.field) - FIELD_ORDER.indexOf(b.field);
}

const CLOUD_READING_KEY = 'cloudReadingAllowed';
const CLOUD_CODE_KEY = 'cloudAccessCode';
const ASSISTANT_KEY = 'assistantAllowed';

function toServiceError(error: unknown): ServiceError {
  if (error instanceof ServiceError) return error;
  const message = error instanceof Error && error.message ? error.message : 'Something went wrong.';
  return new ServiceError('unknown', message);
}

/** Every method of the contract rejects with a ServiceError, whatever went wrong inside. */
function guarded<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (error) {
      throw toServiceError(error);
    }
  };
}

const notFound = (what: string) => new ServiceError('not_found', `This ${what} is not on this device.`);

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export { detectMimeType };

/** Newest clinical date first; undated records after dated ones, newest added first. */
export const newestDocumentFirst = newestFirst;

const STATUS_ORDER: readonly RoutineStatus[] = ['taking', 'uncertain', 'not_started', 'stopped'];
/** Taken first, then not confirmed, not started and stopped; by name within each. */
const routineOrder = (a: RoutineMedicine, b: RoutineMedicine) =>
  STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.productName.localeCompare(b.productName) || a.id.localeCompare(b.id);

const HEALTH_ORDER: readonly HealthEntryKind[] = ['allergy', 'condition', 'procedure', 'note'];
const healthOrder = (a: HealthEntry, b: HealthEntry) =>
  HEALTH_ORDER.indexOf(a.kind) - HEALTH_ORDER.indexOf(b.kind) || Date.parse(a.recordedAt) - Date.parse(b.recordedAt) || a.id.localeCompare(b.id);

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const cleanTags = (tags: readonly string[]) => [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
const cleanList = (items: readonly string[]) => [...new Set(items.map((t) => t.trim()).filter(Boolean))];

function titleFromFile(file: Blob): string | null {
  const name = (file as Blob & { name?: unknown }).name;
  if (typeof name !== 'string' || !name.trim()) return null;
  return name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_-]+/g, ' ').trim() || null;
}

export function createRealServicesV2(options: RealServicesV2Options = {}): CareVaultServices {
  const db = options.db ?? new CareVaultDbV2();
  const notifier = createChangeNotifier();
  const vault = createVault(db);
  const repos: ReposV2 = createReposV2(db, notifier, { vault });
  const vaultService = createVaultService(db, vault, notifier, { iterations: options.vaultIterations });
  // Another tab locked, encrypted or decrypted the records: the screens read again (and lock).
  vault.onChange(() => notifier.notify());
  const clock = options.now ?? (() => new Date());
  const newId = options.newId ?? (() => crypto.randomUUID());
  const fetcher: typeof fetch = options.fetch ?? ((...args) => fetch(...args));
  // What the server can do (GET /api/health), asked once. When it cannot be asked (offline, an
  // older server), both are offered as before and the call itself says what went wrong.
  type Features = { assistantAvailable: boolean; cloudReadingAvailable: boolean; assistantModel: 'gemini' | 'qwen' | null; aiSignInNeeded: boolean; shareOpenOnce: boolean; generalAvailable: boolean; assistantBackup: boolean };
  let features: Promise<Features> | null = null;
  const serverFeatures = () => (features ??= (async (): Promise<Features> => {
    try {
      const response = await fetcher('/api/health', { headers: { accept: 'application/json' } });
      const body = (await response.json()) as { assistant?: unknown; cloudReading?: unknown; assistantModel?: unknown; aiSignIn?: unknown; aiSignedIn?: unknown; shareOpenOnce?: unknown; general?: unknown; assistantBackup?: unknown } | null;
      if (response.ok && typeof body?.assistant === 'boolean' && typeof body.cloudReading === 'boolean') {
        return {
          assistantAvailable: body.assistant,
          cloudReadingAvailable: body.cloudReading,
          assistantModel: body.assistantModel === 'qwen' || body.assistantModel === 'gemini' ? body.assistantModel : null,
          aiSignInNeeded: body.aiSignIn === true && body.aiSignedIn !== true,
          shareOpenOnce: body.shareOpenOnce === true,
          // An older server says nothing about these: no general model, no backup.
          generalAvailable: body.general === true,
          assistantBackup: body.assistantBackup === true,
        };
      }
    } catch {
      // Not reachable now: asked again next time.
    }
    features = null;
    return { assistantAvailable: true, cloudReadingAvailable: true, assistantModel: null, aiSignInNeeded: false, shareOpenOnce: false, generalAvailable: false, assistantBackup: false };
  })());
  // Signed in or out (or the sign-in ran out): ask the server again, and let the screens know.
  const featuresChanged = () => {
    features = null;
    notifier.notify();
  };
  const nowIso = () => clock().toISOString();
  // The privacy activity log (contract/activity.ts). Writing it never stops the work it records.
  const logActivity = async (input: ActivityInput) => {
    try {
      await repos.transaction(async (repos) => {
        await repos.settings.set(ACTIVITY_KEY, addActivity(await repos.settings.get(ACTIVITY_KEY), activityEntry(input, newId(), nowIso())));
      });
    } catch {
      // The log is a record for the user; a failed write leaves it one entry short.
    }
  };
  /** Runs a request that sends something off the device, and logs it whether or not it succeeds. */
  const sending = async <R,>(input: Omit<ActivityInput, 'ok'>, run: () => Promise<R>, after?: (result: R) => Partial<ActivityInput>): Promise<R> => {
    let result: R;
    try {
      result = await run();
    } catch (error) {
      await logActivity({ ...input, ok: false });
      throw error;
    }
    await logActivity({ ...input, ...after?.(result), ok: true });
    return result;
  };
  const reading = options.reading ?? defaultReadingDepsV2(fetcher);
  const gmailTokens: TokenSource =
    options.gmailToken ?? createTokenSource({ clientId: (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_CLIENT_ID });

  async function need<T>(row: Promise<T | undefined>, what: string): Promise<T> {
    const found = await row;
    if (found === undefined) throw notFound(what);
    return found;
  }

  const prescriberOf = async (repos: ReposV2, profileId: ID, prescriberId: ID): Promise<Prescriber> => {
    const prescriber = await repos.prescribers.get(prescriberId);
    if (!prescriber || prescriber.profileId !== profileId) throw notFound('doctor');
    return prescriber;
  };

  async function loadFile(id: ID): Promise<DocumentRecord & { blob: Blob }> {
    const record = await need(repos.documents.get(id), 'record');
    const stored = await repos.files.get(id);
    if (stored) return { ...record, blob: stored };
    // The sample documents ship with the app instead of being stored.
    const sample = SAMPLE_DOCUMENT_FILES[id];
    if (!sample) throw new ServiceError('not_found', 'The original file is not stored on this device.');
    let response: Response;
    try {
      response = await fetcher(`/sample-docs/${sample}`);
    } catch {
      throw new ServiceError('network', 'The sample document could not be loaded. Check the connection.');
    }
    if (!response.ok) throw new ServiceError('not_found', 'The sample document could not be loaded.');
    return { ...record, blob: new Blob([await response.arrayBuffer()], { type: 'application/pdf' }) };
  }

  /** A result on a stored report carries the report's clinical date, which the user may change later. */
  async function withReportDates(repos: ReposV2, rows: LabResult[]): Promise<LabResult[]> {
    const dates = new Map<ID, string | null>();
    for (const id of new Set(rows.map((r) => r.documentId).filter((d): d is ID => d !== null))) {
      dates.set(id, (await repos.documents.get(id))?.clinicalDate ?? null);
    }
    return rows.map((r) => (r.documentId !== null && dates.has(r.documentId) ? { ...r, takenOn: dates.get(r.documentId)! } : r)).sort(labOrder);
  }

  const isActiveLink = (link: ShareLink) => !link.revoked && Date.parse(link.expiresAt) > clock().getTime();

  const origin = options.origin ?? (() => (globalThis as { location?: { origin?: string } }).location?.origin ?? '');
  const ruleCtx = () => ({ now: nowIso(), newId });

  /** A share link as callers see it: the revoke token never leaves storage. */
  const publicLink = ({ id, profileId, snapshotId, url, createdAt, expiresAt, revoked, once, openedAt }: ShareLink): ShareLink =>
    ({ id, profileId, snapshotId, url, createdAt, expiresAt, revoked, once: once ?? false, openedAt: openedAt ?? null });
  const newestLinkFirst = (a: ShareLink, b: ShareLink) =>
    Date.parse(b.createdAt ?? b.expiresAt) - Date.parse(a.createdAt ?? a.expiresAt) || a.id.localeCompare(b.id);

  /** Records with the question of whose they are answered or marked as open. */
  async function withOwner(repos: ReposV2, documents: DocumentRecord[], evidence?: FieldEvidence[]): Promise<DocumentRecord[]> {
    const asked = documents.filter((d) => d.patientMatch === 'mismatch' || d.patientMatch === 'uncertain');
    if (asked.length === 0) return documents;
    const fields = evidence ?? (await Promise.all(asked.map((d) => repos.fieldEvidence.byDocument(d.id)))).flat();
    return documents.map((d) => (isOwnerPending(d, fields) ? { ...d, ownerPending: true } : d));
  }
  const withOwnerOne = async (repos: ReposV2, doc: DocumentRecord) => (await withOwner(repos, [doc]))[0];
  /** The profile's records that are known to be this person's. */
  const ownDocuments = async (repos: ReposV2, profileId: ID) => (await withOwner(repos, await repos.documents.byProfile(profileId))).filter((d) => !d.ownerPending);
  /** Snapshots a link was made from, even one since revoked or expired. */
  const sharedSnapshotIds = async (repos: ReposV2, profileId: ID) => new Set((await repos.shares.byProfile(profileId)).map((l) => l.snapshotId).filter((id): id is ID => id !== null));

  async function assertOwned(repos: ReposV2, doc: DocumentRecord): Promise<void> {
    if ((await withOwnerOne(repos, doc)).ownerPending) throw new ServiceError('verification_required', 'Say whose record this is first.');
  }

  async function livePassport(repos: ReposV2, profileId: ID) {
    const profile = await need(repos.profiles.get(profileId), 'profile');
    const documents = await ownDocuments(repos, profileId);
    const lines = await repos.prescriptionLines.byDocuments(documents.map((d) => d.id));
    const stored = ((await repos.proposals.byProfile(profileId)) as StoredProposal[]).filter((p) => documents.some((d) => d.id === p.documentId));
    const proposals: StoredProposal[] = [];
    for (const p of stored) {
      const doc = documents.find((d) => d.id === p.documentId)!;
      proposals.push(await currentProposal(repos, doc, lines.filter((l) => l.documentId === doc.id).sort((a, b) => a.lineIndex - b.lineIndex), p));
    }
    return buildPassport({
      lines,
      evidence: await repos.fieldEvidence.byProfile(profileId),
      proposals,
      profile,
      today: todayFor(profileId, deviceToday()),
      prescribers: await repos.prescribers.byProfile(profileId),
      routine: await repos.routine.byProfile(profileId),
      events: await repos.routineEvents.byProfile(profileId),
      health: await repos.healthEntries.byProfile(profileId),
      documents,
      visit: await nextVisit(repos, profileId),
      labs: await repos.labResults.byProfile(profileId),
    });
  }

  const visitOf = (repos: ReposV2, id: ID) => need(repos.visits.get(id), 'visit');

  /**
   * Stores an original and its record together, before any reading (overview 9.1). An email
   * import also stores when the message arrived and which attachment it was, in the same batch.
   */
  async function storeDocument(
    profileId: ID,
    file: Blob,
    meta: { source: DocumentRecord['source']; title?: string },
    email?: { receivedAt: string; messageId: string; attachmentId: string },
  ): Promise<{ record: DocumentRecord; duplicate: DuplicateInfo | null }> {
    if (file.size > LIMITS.fileBytes) {
      throw new ServiceError('unsupported_file', `This file is larger than ${LIMITS.fileBytes / 1024 / 1024} MB. Please choose a smaller photo or PDF.`);
    }
    // Hash first: only database calls may run inside the transaction.
    const bytes = await file.arrayBuffer();
    const mimeType = detectMimeType(bytes);
    if (bytes.byteLength === 0 || mimeType === null) {
      throw new ServiceError('unsupported_file', 'Please choose a photo or a PDF.');
    }
    const sha256 = await sha256Hex(bytes);
    const blob = file.type === mimeType ? file : new Blob([bytes], { type: mimeType });

    return repos.transaction(async (repos) => {
      await need(repos.profiles.get(profileId), 'profile');
      const earlier = (await repos.documents.bySha256(profileId, sha256)).sort(byTime((d) => d.addedAt))[0];
      const record: DocumentRecord = {
        id: newId(),
        profileId,
        kind: 'other',
        title: (meta.title?.trim() || titleFromFile(file) || 'New record').slice(0, LIMITS.title),
        // The email's arrival is when it reached CareVault's inbox, never the clinical date.
        clinicalDate: null,
        dateSource: 'unknown',
        addedAt: nowIso(),
        receivedAt: email?.receivedAt ?? null,
        source: meta.source,
        state: 'pending_review',
        starred: false,
        prescriberId: null,
        facility: null,
        tags: [],
        testNames: [],
        patientNameRead: null,
        patientMatch: 'not_found',
        mimeType,
        sha256,
        pageCount: null,
        pagesRead: null,
      };
      await repos.documents.put(record);
      await repos.files.put(record.id, blob);
      if (email) {
        await repos.gmailImports.put({ profileId, messageId: email.messageId, attachmentId: email.attachmentId, documentId: record.id, importedAt: record.addedAt });
      }
      const duplicate: DuplicateInfo | null = earlier
        ? { existingId: earlier.id, existingTitle: earlier.title, existingAddedAt: earlier.addedAt, exact: true }
        : null;
      return { record, duplicate };
    });
  }

  // Gmail: the token lives in memory only (see core/gmail/token.ts).
  let gmailConnectedOnce = false;
  const gmailToken = (): string => {
    try {
      return gmailTokens.token();
    } catch {
      throw new ServiceError('unknown', gmailConnectedOnce ? GMAIL_MESSAGES.expired : 'Connect Gmail first.');
    }
  };

  /** An import of this attachment for this profile whose record still exists. */
  async function importedRecord(profileId: ID, messageId: string, attachmentId: string): Promise<DocumentRecord | null> {
    const row = await repos.gmailImports.get(profileId, messageId, attachmentId);
    const record = row ? await repos.documents.get(row.documentId) : undefined;
    // A record that was moved to another person is not handed back to this one.
    return record && record.profileId === profileId ? withOwnerOne(repos, record) : null;
  }
  const deviceToday = (): ISODate => {
    const d = clock();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  // A sample loaded before its dates were relative moves once to today. Started here, before any
  // screen reads, so the first read waits for it; a failure leaves the sample as it was.
  void moveLoadedSampleDates(repos, deviceToday()).catch(() => undefined);

  /** The first number to continue from on a history stored before events were numbered. */
  const countBefore = async (repos: ReposV2, profileId: ID) => (await repos.routineEvents.byProfile(profileId)).length;

  /** Stores a routine plan; bumps the revision once when the routine was written. Inside a batch. */
  async function applyPlan(repos: ReposV2, profileId: ID, plan: RoutinePlan): Promise<number> {
    if (plan.deleteIds.length > 0) await repos.routine.bulkDelete(plan.deleteIds);
    if (plan.upserts.length > 0) await repos.routine.bulkPut(plan.upserts);
    if (plan.events.length > 0) {
      const last = (await repos.routineEvents.byProfile(profileId)).sort(byOrder).at(-1);
      const from = last?.seq ?? (last ? await countBefore(repos, profileId) : 0);
      await repos.routineEvents.bulkPut(plan.events.map((e, i) => ({ ...e, seq: from + i + 1 })));
    }
    return writesRoutine(plan) ? repos.routineRevision.bump(profileId) : repos.routineRevision.get(profileId);
  }

  /** The first visit on or after the profile's today. */
  async function nextVisit(repos: ReposV2, profileId: ID): Promise<Visit | null> {
    const today = todayFor(profileId, deviceToday());
    return (await repos.visits.byProfile(profileId)).find((v) => v.at.slice(0, 10) >= today) ?? null;
  }

  const storedProposalOf = async (repos: ReposV2, documentId: ID) =>
    ((await repos.proposals.byDocument(documentId)) as StoredProposal[]).sort(byTime((p) => p.createdAt))[0] ?? null;

  const wholeRead = (doc: DocumentRecord) => doc.pageCount === null || doc.pagesRead === null || doc.pagesRead >= doc.pageCount;

  /** The proposal for a document, recomputed against the current medicine list and lines. Inside a batch. */
  async function currentProposal(repos: ReposV2, doc: DocumentRecord, lines: PrescriptionLine[], previous: StoredProposal | null): Promise<StoredProposal> {
    return buildProposal({
      proposalId: previous?.id ?? newId(),
      profileId: doc.profileId,
      documentId: doc.id,
      prescriberId: previous?.prescriberId ?? doc.prescriberId,
      lines,
      routine: await repos.routine.byProfile(doc.profileId),
      routineRevision: await repos.routineRevision.get(doc.profileId),
      now: nowIso(),
      complete: wholeRead(doc),
      previous,
    });
  }

  /** Stores the proposal (or removes it when nothing is left to ask) and returns what the caller sees. */
  async function keepProposal(repos: ReposV2, next: StoredProposal, previous: StoredProposal | null) {
    if (hasNothingToAsk(next)) {
      if (previous) await repos.proposals.delete(previous.id);
      return null;
    }
    if (!previous || !sameProposal(previous, next)) await repos.proposals.put(next);
    return toPublic(next);
  }

  /** The verification gate for values taken from a document (a pack photo). */
  async function gateDocument(repos: ReposV2, documentId: ID): Promise<void> {
    const evidence = await repos.fieldEvidence.byDocument(documentId);
    for (const lineIndex of new Set(evidence.map((e) => e.lineIndex).filter((i): i is number => i !== null))) {
      assertLineReviewable(evidence, lineIndex);
    }
  }

  /** Turns off every link that still works. Refuses at the first one that cannot be. */
  async function turnOffLinks(repos: ReposV2, links: readonly (ShareLink & { revokeToken: string })[], record = true): Promise<void> {
    for (const link of links.filter(isActiveLink)) {
      try {
        await revokeLink(link.id, link.revokeToken, fetcher);
      } catch (error) {
        if (error instanceof ServiceError && error.code === 'not_found') continue;
        // No answer at all: the connection is what to check. An answer with an error: the server is.
        const noAnswer = isUnreachable(error);
        throw new ServiceError('network', noAnswer
          ? `A share link could not be turned off, so nothing was deleted. ${(error as Error).message}`
          : `A share link could not be turned off, so nothing was deleted: the server answered with an error. ${(error as Error).message}`);
      }
      if (record) await repos.shares.put({ ...link, revoked: true });
    }
  }

  const deviceStorage = () => (globalThis as { navigator?: Navigator }).navigator?.storage;
  const assertProfile = (p: Profile) => {
    for (const [value, what] of [[p.name, 'The name'], [p.relation, 'The relation'], [p.caregiverName, 'The name of the caregiver'], [p.caregiverRelation, 'The relation']] as const) assertLength(value, LIMITS.name, what);
    assertLength(p.emergencyContact ?? '', LIMITS.contact, 'The emergency contact');
    assertBirthYear(p.birthYear, deviceToday());
  };

  /** The chosen reports of a profile, as they go into a link (contract/visitShare.ts). */
  const reportsFor = async (profileId: string, ids: readonly string[]) => {
    const documents = await services.documents.list(profileId);
    const prescriptions = documents.filter((d) => holdsMedicines(d.kind) && ids.includes(d.id));
    const lines = (await Promise.all(prescriptions.map((d) => services.prescriptions.lines(d.id)))).flat();
    return buildSharedReports({
      documents, lines, labs: await services.labs.list(profileId), prescribers: await services.profiles.prescribers(profileId),
    }, ids);
  };

  // ---------- Ask: what the assistant reads, and who is masked ----------
  const askText = (question: unknown) => {
    const text = typeof question === 'string' ? question.trim().replace(/\s+/g, ' ') : '';
    if (!text) throw new ServiceError('unknown', 'Please type a question.');
    if (text.length > 500) throw new ServiceError('unknown', 'Please keep the question under 500 characters.');
    return text;
  };
  /** Who is masked: the person, the caregiver, the other people on this device, places, doctors. */
  const identityOf = async (profileId: string, documents?: readonly DocumentRecord[], prescribers?: readonly Prescriber[]): Promise<AskIdentity> => {
    const profile = await need(repos.profiles.get(profileId), 'profile');
    return {
      name: profile.name,
      caregiverName: profile.caregiverName,
      birthYear: profile.birthYear,
      emergencyContact: profile.emergencyContact,
      // The other people on this device, with their caregivers and emergency contacts.
      otherNames: otherPeople((await repos.profiles.all()).filter((p) => p.id !== profileId)),
      facilities: (documents ?? await ownDocuments(repos, profileId)).map((d) => d.facility ?? '').filter(Boolean),
      prescribers: (prescribers ?? await repos.prescribers.byProfile(profileId)).map((p) => p.name),
    };
  };
  /**
   * The records a question is answered from, chosen on the device. consent: the server will be
   * asked, so AI must be allowed first (the model on this device needs no consent).
   */
  const assistantPlan = async (profileId: string, question: unknown, consent: boolean) => {
    await need(repos.profiles.get(profileId), 'profile');
    const text = askText(question);
    if (consent && (await repos.settings.get<boolean>(ASSISTANT_KEY)) !== true) {
      throw new ServiceError('cloud_consent_required', 'Turn on the assistant first. It sends records to the server to answer.');
    }
    // Reuse the same search as the device. "Cardiologist" may never occur in a
    // prescription's text, while the prescriber's specialty identifies it exactly.
    if (isRecordLookup(text)) {
      const results = await services.records.ask(profileId, text);
      if (results.kind === 'documents') {
        const documents = results.documents.map((hit) => hit.document);
        if (!documents.length) throw new ServiceError('not_found', results.text);
        const data = {
          documents, prescribers: await repos.prescribers.byProfile(profileId),
          routine: [], events: [], lines: [], labs: [], health: [],
        };
        // For document retrieval the model only needs the matched record metadata.
        const sent = buildChunks(data).slice(0, MAX_CHUNKS);
        return { text, data, sent, duplicates: [], identity: await identityOf(profileId, data.documents, data.prescribers) };
      }
    }
    const documents = await ownDocuments(repos, profileId);
    const own = new Set(documents.map((d) => d.id));
    const routine = await repos.routine.byProfile(profileId);
    const data = {
      routine,
      events: await repos.routineEvents.byProfile(profileId),
      documents,
      lines: await repos.prescriptionLines.byDocuments(documents.map((d) => d.id)),
      prescribers: await repos.prescribers.byProfile(profileId),
      labs: (await repos.labResults.byProfile(profileId)).filter((r) => r.documentId === null || own.has(r.documentId)),
      health: await repos.healthEntries.byProfile(profileId),
    };
    const sent = pickChunks(text, buildChunks(data));
    if (sent.length === 0) throw new ServiceError('not_found', 'There are no records to answer from yet.');
    return { text, data, sent, duplicates: duplicateIngredientGroups(routine), identity: await identityOf(profileId, data.documents, data.prescribers) };
  };

  const services: CareVaultServices = {
    profiles: {
      list: guarded(async () => (await repos.profiles.all()).sort(byTime((p) => p.createdAt))),

      create: guarded(async (input) => {
        const name = input.name.trim();
        if (!name) throw new ServiceError('unknown', 'Please enter a name.');
        const profile: Profile = {
          id: newId(),
          name,
          relation: input.relation.trim(),
          birthYear: input.birthYear,
          caregiverName: input.caregiverName.trim(),
          caregiverRelation: input.caregiverRelation.trim(),
          emergencyContact: input.emergencyContact?.trim() || null,
          bloodGroup: input.bloodGroup?.trim() || null,
          createdAt: nowIso(),
        };
        assertProfile(profile);
        return repos.profiles.put(profile);
      }),

      update: guarded(async (id, patch) => {
        const profile = await need(repos.profiles.get(id), 'profile');
        const next: Profile = { ...profile, ...patch, id: profile.id, createdAt: profile.createdAt };
        for (const key of ['name', 'relation', 'caregiverName', 'caregiverRelation'] as const) next[key] = next[key].trim();
        next.emergencyContact = next.emergencyContact?.trim() || null;
        next.bloodGroup = next.bloodGroup?.trim() || null;
        if (!next.name) throw new ServiceError('unknown', 'Please enter a name.');
        assertProfile(next);
        return repos.profiles.put(next);
      }),

      loadSampleProfile: guarded(() => loadSampleProfiles(repos, deviceToday())),

      remove: guarded(async (id, opts) => {
        await need(repos.profiles.get(id), 'profile');
        if (!opts?.leaveLinks) await turnOffLinks(repos, await repos.shares.byProfile(id));
        await repos.clearProfile(id);
        // Deleting a person deletes their lines in the activity log too.
        const log = readActivity(await repos.settings.get(ACTIVITY_KEY));
        if (log.some((e) => e.profileId === id)) await repos.settings.set(ACTIVITY_KEY, log.filter((e) => e.profileId !== id));
      }),

      prescribers: guarded(async (profileId) =>
        (await repos.prescribers.byProfile(profileId)).sort((a, b) => a.name.localeCompare(b.name)),
      ),

      addPrescriber: guarded(async (profileId, input) => {
        const name = input.name.trim().replace(/\s+/g, ' ');
        if (!name) throw new ServiceError('unknown', "Please enter the doctor's name.");
        assertLength(name, LIMITS.name, 'The name');
        assertLength(input.specialty.trim(), LIMITS.name, 'The specialty');
        return repos.transaction(async (repos) => {
          await need(repos.profiles.get(profileId), 'profile');
          const existing = (await repos.prescribers.byProfile(profileId)).find((p) => p.name.toLowerCase() === name.toLowerCase());
          if (existing) return existing;
          return repos.prescribers.put({ id: newId(), profileId, name, specialty: input.specialty.trim() });
        });
      }),
    },

    documents: {
      add: guarded((profileId, file, meta) => storeDocument(profileId, file, meta)),

      get: guarded(async (id) => withOwnerOne(repos, await need(repos.documents.get(id), 'record'))),

      list: guarded(async (profileId) => (await withOwner(repos, await repos.documents.byProfile(profileId))).sort(newestDocumentFirst)),

      update: guarded(async (id, patch) =>
        repos.transaction(async (repos) => {
          const doc = await need(repos.documents.get(id), 'record');
          const next: DocumentRecord = { ...doc };
          if (patch.title !== undefined) {
            const title = patch.title.trim();
            if (!title) throw new ServiceError('unknown', 'Please enter a title.');
            assertLength(title, LIMITS.title, 'The title');
            next.title = title;
          }
          if (patch.kind !== undefined) next.kind = patch.kind;
          if (patch.starred !== undefined) next.starred = patch.starred;
          if (patch.facility !== undefined) next.facility = patch.facility?.trim() || null;
          if (patch.tags !== undefined) next.tags = cleanTags(patch.tags);
          if (patch.testNames !== undefined) next.testNames = cleanList(patch.testNames);
          if (patch.clinicalDate !== undefined) {
            if (patch.clinicalDate !== null && !isIsoDate(patch.clinicalDate)) {
              throw new ServiceError('unknown', 'Please enter a real date.');
            }
            if (patch.clinicalDate !== null && patch.clinicalDate > todayFor(doc.profileId, deviceToday())) {
              throw new ServiceError('unknown', 'The date on the document cannot be in the future.');
            }
            next.clinicalDate = patch.clinicalDate as ISODate | null;
            next.dateSource = patch.clinicalDate === null ? 'unknown' : 'user';
            // Contract requests UI v2-4 and v2-6: the date's evidence records the answer. Accepting
            // the printed date keeps it "from the document"; any other date is the user's.
            const read = (await repos.fieldEvidence.byDocument(id)).filter((e) => e.field === 'document_date');
            const reviewedAt = nowIso();
            for (const e of read) {
              const printed = e.value !== null && e.value === patch.clinicalDate && (e.status === 'extracted' || e.status === 'needs_verification' || e.status === 'user_confirmed');
              if (printed) {
                next.dateSource = 'document';
                if (e.status !== 'user_confirmed') await repos.fieldEvidence.put({ ...e, status: 'user_confirmed', reviewedAt });
              } else if (patch.clinicalDate === null) {
                await repos.fieldEvidence.put({ ...e, value: null, status: 'unknown', reviewedAt });
              } else if (!(e.status === 'user_corrected' && e.value === patch.clinicalDate)) {
                await repos.fieldEvidence.put({ ...e, value: patch.clinicalDate, status: 'user_corrected', reviewedAt });
              }
            }
          }
          if (patch.prescriberId !== undefined) {
            if (patch.prescriberId !== null) await prescriberOf(repos, doc.profileId, patch.prescriberId);
            next.prescriberId = patch.prescriberId;
          }
          return withOwnerOne(repos, await repos.documents.put(next));
        }),
      ),

      file: guarded(loadFile),

      fileRecord: guarded(async (id) =>
        repos.transaction(async (repos) => {
          const doc = await need(repos.documents.get(id), 'record');
          await assertOwned(repos, doc);
          return doc.state === 'filed' ? doc : repos.documents.put({ ...doc, state: 'filed' });
        }),
      ),

      remove: guarded(async (id) =>
        repos.transaction(async (repos) => {
          const doc = await need(repos.documents.get(id), 'record');
          const removedAt = nowIso();

          // Snapshots keep their descriptor of the record and learn that the original is gone.
          const snapshotsMentioning: ID[] = [];
          for (const snapshot of await repos.snapshots.byProfile(doc.profileId)) {
            if (!snapshot.passport.documents?.some((d) => d.documentId === id)) continue;
            snapshotsMentioning.push(snapshot.id);
            await repos.snapshots.put({
              ...snapshot,
              passport: {
                ...snapshot.passport,
                documents: snapshot.passport.documents.map((d) => (d.documentId === id && d.removedAt === null ? { ...d, removedAt } : d)),
              },
            });
          }
          const activeShares: ShareLink[] = (await repos.shares.byProfile(doc.profileId))
            .filter((s) => s.snapshotId !== null && snapshotsMentioning.includes(s.snapshotId) && isActiveLink(s))
            // The revoke token never leaves storage.
            .map(({ id, profileId, snapshotId, url, createdAt, expiresAt, revoked }) => ({ id, profileId, snapshotId, url, createdAt, expiresAt, revoked }));

          for (const visit of await repos.visits.byProfile(doc.profileId)) {
            if (visit.sharedDocumentIds.includes(id)) {
              await repos.visits.put({ ...visit, sharedDocumentIds: visit.sharedDocumentIds.filter((d) => d !== id) });
            }
          }
          for (const proposal of await repos.proposals.byDocument(id)) await repos.proposals.delete(proposal.id);
          await repos.prescriptionLines.deleteByDocument(id);
          await repos.fieldEvidence.deleteByDocument(id);
          await repos.labResults.deleteByDocument(id);
          await repos.files.delete(id);
          await repos.documents.delete(id);
          return { snapshotsMentioning, activeShares };
        }),
      ),

      assignProfile: guarded(async (id, profileId) =>
        repos.transaction(async (repos) => {
          const doc = await need(repos.documents.get(id), 'record');
          await need(repos.profiles.get(profileId), 'profile');
          const reviewedAt = nowIso();
          const answered = (e: FieldEvidence) => (e.field === 'patient_name' && e.status !== 'user_corrected' ? { status: 'user_confirmed' as const, reviewedAt } : {});
          if (doc.profileId === profileId) {
            // "It is theirs" answers the question; the name on the paper stays what it is.
            for (const e of await repos.fieldEvidence.byDocument(id)) if (e.field === 'patient_name') await repos.fieldEvidence.put({ ...e, ...answered(e) });
            return withOwnerOne(repos, doc);
          }
          // Whatever the previous person's data took from this record is put right in the same step.
          for (const entry of (await repos.routine.byProfile(doc.profileId)).filter((m) => m.sourceDocumentId === id)) {
            await applyPlan(repos, doc.profileId, planSourceMoved(entry, id, ruleCtx()));
          }
          for (const visit of await repos.visits.byProfile(doc.profileId)) {
            if (visit.sharedDocumentIds.includes(id)) await repos.visits.put({ ...visit, sharedDocumentIds: visit.sharedDocumentIds.filter((d) => d !== id) });
          }
          for (const entry of await repos.healthEntries.byProfile(doc.profileId)) {
            if (entry.documentId === id) await repos.healthEntries.put({ ...entry, documentId: null });
          }
          for (const receipt of await repos.gmailImports.byDocument(id)) {
            await repos.gmailImports.delete(receipt);
            await repos.gmailImports.put({ ...receipt, profileId });
          }
          // A doctor belongs to one profile, so the link to the old profile's doctor is dropped.
          const moved: DocumentRecord = { ...doc, profileId, prescriberId: null, patientMatch: 'not_found' };
          // Choosing whose record it is answers the patient-name question (contract request UI v2-4).
          for (const evidence of await repos.fieldEvidence.byDocument(id)) {
            await repos.fieldEvidence.put({ ...evidence, profileId, ...answered(evidence) });
          }
          for (const proposal of await repos.proposals.byDocument(id)) await repos.proposals.delete(proposal.id);
          // Lab results go with their report.
          for (const result of await repos.labResults.byDocument(id)) await repos.labResults.put({ ...result, profileId });
          return repos.documents.put(moved);
        }),
      ),

      fields: guarded(async (id) => {
        await need(repos.documents.get(id), 'record');
        return (await repos.fieldEvidence.byDocument(id)).sort(evidenceOrder);
      }),

      reviewFields: guarded(async (id, decisions) =>
        repos.transaction(async (repos) => {
          const doc = await need(repos.documents.get(id), 'record');
          const current = await repos.fieldEvidence.byDocument(id);
          const next = decideFields(current, decisions, nowIso(), todayFor(doc.profileId, deviceToday()));
          await repos.fieldEvidence.bulkPut(next.filter((e, i) => e !== current[i]));
          // A correction made while checking the values also corrects the saved prescription lines.
          const lines = await repos.prescriptionLines.byDocument(id);
          const refreshed = refreshLines(lines, next);
          await repos.prescriptionLines.bulkPut(refreshed.filter((l, i) => !sameJson(l, lines[i])));
          return next.sort(evidenceOrder);
        }),
      ),
    },

    reading: {
      // Only a request for the reader to wake: no image, no record. A failure changes nothing.
      warm: async () => {
        await fetcher('/api/extract/warm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
          .then((r) => r.body?.cancel(), () => undefined)
          .catch(() => undefined);
      },
      read: guarded(async (documentId, opts): Promise<ExtractionCandidate> => {
        // Reading happens before the transaction: OCR and the network may not run inside one.
        const file = await loadFile(documentId);
        // Each page image sent to the cloud reader is logged, also when the reading then fails.
        const owner = (await need(repos.documents.get(documentId), 'record')).profileId;
        const logged = { ...reading, cloud: ((...args: Parameters<typeof reading.cloud>) => sending({ kind: 'cloud_read', profileId: owner, count: 1 }, () => reading.cloud(...args))) as typeof reading.cloud };
        const result = await readFile(file.blob, {
          allowCloud: opts.allowCloud === true,
          // Only the image the person prepared and saw is sent; the original stays on the device.
          ...(opts.cloudImage instanceof Blob ? { cloudImage: opts.cloudImage } : {}),
          deviceOnly: opts.deviceOnly === true,
        }, logged);

        const patientNameRead = readPatientName(result.parsed.text);
        const classification = classify(result.parsed.text);

        const { fields, patientMatch } = await repos.transaction(async (repos) => {
          const doc = await need(repos.documents.get(documentId), 'record');
          // Reading takes a while: the record may have been moved to another person meanwhile, so
          // whose it is now decides what is stored.
          const profile = await need(repos.profiles.get(doc.profileId), 'profile');
          const patientMatch = matchPatient(patientNameRead, profile.name);
          const fresh = buildEvidence(
            {
              profileId: doc.profileId, documentId, source: result.source, parsed: result.parsed, ocrLines: result.ocrLines, ocrPages: result.ocrPages,
              patientNameRead, patientMatch, today: todayFor(doc.profileId, deviceToday()),
            },
            { now: nowIso(), newId },
          );
          const existing = await repos.fieldEvidence.byDocument(documentId);
          const merged = mergeEvidence(existing, fresh);
          const keep = new Set(merged.map((e) => e.id));
          await repos.fieldEvidence.bulkDelete(existing.filter((e) => !keep.has(e.id)).map((e) => e.id));
          await repos.fieldEvidence.bulkPut(merged);
          // Reading stores only what it learned about the file; the record's details are
          // suggestions in the candidate, for the user to accept with documents.update.
          await repos.documents.put({ ...doc, pageCount: result.pageCount, pagesRead: result.pagesRead, patientNameRead, patientMatch });
          return { fields: merged.sort(evidenceOrder), patientMatch };
        });

        // A pack photo is one medicine read from a label that is neither a prescription nor a report
        // (contract request UI v2-3): the parser reads it as one line from an 'other' document.
        const isPack = result.parsed.kind === 'other' && classification.kind === 'other' && result.parsed.lines.length === 1;
        const candidateKind: DocumentKind = result.parsed.kind === 'prescription' ? 'prescription' : isPack ? 'medicine_pack' : classification.kind;
        return {
          documentId,
          kind: candidateKind,
          title: candidateKind === 'medicine_pack' ? `${result.parsed.lines[0].productName} pack` : classification.title,
          clinicalDate: result.parsed.clinicalDate,
          prescriberName: result.parsed.prescriberName,
          facility: classification.facility,
          patientNameRead,
          patientMatch,
          tags: classification.tags,
          testNames: classification.testNames,
          lines: applyEvidence(toExtractedLines(result.parsed), fields),
          fields,
          engine: result.engine,
          rawText: result.parsed.text,
          pageCount: result.pageCount,
          pagesRead: result.pagesRead,
          needsCloud: false,
        };
      }),
    },
    prescriptions: {
      save: guarded(async (documentId, prescriberId, input) =>
        repos.transaction(async (repos) => {
          const doc = await need(repos.documents.get(documentId), 'record');
          await prescriberOf(repos, doc.profileId, prescriberId);
          if (new Set(input.map((l) => l.lineIndex)).size !== input.length) {
            throw new ServiceError('unknown', 'Each line of the prescription must have its own number.');
          }
          for (const line of input) {
            if (!line.productName.trim()) throw new ServiceError('unknown', 'Each line needs the medicine name.');
          }

          // The evidence is the source of truth (contract request UI v2-1): edits in the line form
          // count as corrections, flagged values keep what the evidence says whatever the lines
          // passed in say, and saving confirms nothing.
          const evidence = await repos.fieldEvidence.byDocument(documentId);
          const { lines: reconciled, changed } = reconcileSavedLines(input, evidence, nowIso());
          await repos.fieldEvidence.bulkPut(changed);
          const reviewed = evidence.map((e) => changed.find((c) => c.id === e.id) ?? e);

          const existing = await repos.prescriptionLines.byDocument(documentId);
          const lines: PrescriptionLine[] = [...reconciled]
            .sort((a, b) => a.lineIndex - b.lineIndex)
            .map((l) => {
              const line = {
                id: existing.find((e) => e.lineIndex === l.lineIndex)?.id ?? newId(),
                documentId,
                lineIndex: l.lineIndex,
                productName: l.productName.trim().replace(/\s+/g, ' '),
                ingredients: normalizeIngredients(l.ingredients),
                form: l.form,
                dosesPerDay: l.dosesPerDay,
                instruction: l.instruction.trim(),
                ...(l.schedule ? { schedule: cleanSchedule(l.schedule) } : {}),
                verified: false,
              };
              return { ...line, verified: isLineVerified(reviewed, line) };
            });
          if (!sameJson(lines, existing)) {
            await repos.prescriptionLines.deleteByDocument(documentId);
            await repos.prescriptionLines.bulkPut(lines);
          }
          const filedDoc = doc.prescriberId === prescriberId ? doc : await repos.documents.put({ ...doc, prescriberId });

          const previous = await storedProposalOf(repos, documentId);
          // Saving again is a fresh look: a dismissed review opens again, for this prescriber.
          const base = previous ? { ...previous, prescriberId, status: previous.status === 'dismissed' ? ('open' as const) : previous.status } : null;
          const next = await currentProposal(repos, filedDoc, lines, base);
          return { lines, proposal: await keepProposal(repos, next, previous) };
        }),
      ),

      lines: guarded(async (documentId) => {
        await need(repos.documents.get(documentId), 'record');
        return repos.prescriptionLines.byDocument(documentId);
      }),
    },

    routine: {
      list: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        return (await repos.routine.byProfile(profileId)).sort(routineOrder);
      }),

      get: guarded((id) => need(repos.routine.get(id), 'medicine')),

      // Newest first.
      history: guarded(async (medicineId) => {
        const events = await repos.routineEvents.byMedicine(medicineId);
        if (events.length === 0) await need(repos.routine.get(medicineId), 'medicine');
        return events.reverse();
      }),

      profileHistory: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        return (await repos.routineEvents.byProfile(profileId)).reverse();
      }),

      revision: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        return repos.routineRevision.get(profileId);
      }),

      add: guarded(async (profileId, input, opts) =>
        repos.transaction(async (repos) => {
          await need(repos.profiles.get(profileId), 'profile');
          if (opts.documentId !== null) {
            const doc = await need(repos.documents.get(opts.documentId), 'record');
            if (doc.profileId !== profileId) throw notFound('record');
            await assertOwned(repos, doc);
            await gateDocument(repos, doc.id);
          }
          const plan = planAdd(profileId, input, opts, ruleCtx());
          await applyPlan(repos, profileId, plan);
          return plan.upserts[0];
        }),
      ),

      update: guarded(async (id, patch) =>
        repos.transaction(async (repos) => {
          const entry = await need(repos.routine.get(id), 'medicine');
          const plan = planUpdate(entry, patch, ruleCtx());
          await applyPlan(repos, entry.profileId, plan);
          return plan.upserts[0] ?? entry;
        }),
      ),

      setStatus: guarded(async (id, status) =>
        repos.transaction(async (repos) => {
          const entry = await need(repos.routine.get(id), 'medicine');
          const plan = planSetStatus(entry, status, ruleCtx());
          await applyPlan(repos, entry.profileId, plan);
          return plan.upserts[0] ?? entry;
        }),
      ),

      undo: guarded(async (eventId) =>
        repos.transaction(async (repos) => {
          const target = await need(repos.routineEvents.get(eventId), 'change');
          const events = await repos.routineEvents.byProfile(target.profileId);
          const entries = new Map((await repos.routine.byProfile(target.profileId)).map((m) => [m.id, m]));
          const plan = planUndo(target, events, entries, ruleCtx());
          await applyPlan(repos, target.profileId, plan);

          // The review row whose decision made this change can be answered again.
          if (target.proposalId !== null) {
            const proposal = (await repos.proposals.get(target.proposalId)) as StoredProposal | undefined;
            const touched = new Set(plan.events.map((e) => e.medicineId));
            if (proposal?.memory) {
              const effects = { ...proposal.memory.effects };
              const reopened = proposal.rows.map((row) => {
                if (!(effects[row.id] ?? []).some((m) => touched.has(m))) return row;
                delete effects[row.id];
                return { ...row, decision: null, decidedAt: null };
              });
              const reopenedProposal: StoredProposal = { ...proposal, rows: reopened, status: 'open', memory: { ...proposal.memory, effects } };
              await repos.proposals.put(reopenedProposal);
            }
          }
          const restored = plan.upserts.find((m) => m.id === target.medicineId);
          return restored ?? target.after ?? target.before!;
        }),
      ),

      proposalFor: guarded(async (documentId) =>
        repos.transaction(async (repos) => {
          const doc = await need(repos.documents.get(documentId), 'record');
          const lines = await repos.prescriptionLines.byDocument(documentId);
          const previous = await storedProposalOf(repos, documentId);
          if (lines.length === 0) return previous ? toPublic(previous) : null;
          // Opening the review from the document page reopens a dismissed one.
          const base = previous && previous.status === 'dismissed' ? { ...previous, status: 'open' as const } : previous;
          const next = await currentProposal(repos, doc, lines, base);
          return keepProposal(repos, next, previous);
        }),
      ),

      decide: guarded(async (proposalId, decisions, expectedRevision) =>
        repos.transaction(async (repos) => {
          const stored = (await need(repos.proposals.get(proposalId), 'review')) as StoredProposal;
          const doc = await need(repos.documents.get(stored.documentId), 'record');
          await assertOwned(repos, doc);
          const lines = await repos.prescriptionLines.byDocument(doc.id);
          const routine = await repos.routine.byProfile(doc.profileId);
          const currentRevision = await repos.routineRevision.get(doc.profileId);
          const now = nowIso();
          const base = { proposalId, profileId: doc.profileId, documentId: doc.id, prescriberId: stored.prescriberId, lines, routineRevision: currentRevision, now, complete: wholeRead(doc) };
          const fresh = buildProposal({ ...base, routine, previous: stored });

          const result = planDecisions(
            {
              proposal: fresh,
              decisions,
              expectedRevision,
              currentRevision,
              entries: new Map(routine.map((m) => [m.id, m])),
              nextVisit: await nextVisit(repos, doc.profileId),
              rebuild: rebuildWith(base),
            },
            { now, newId },
          );
          const revision = await applyPlan(repos, doc.profileId, result.plan);
          if (result.visit) await repos.visits.put(result.visit);
          const proposal: StoredProposal = {
            ...result.proposal,
            routineRevision: revision,
            status: result.proposal.status === 'reviewed' ? 'reviewed' : decisions.length > 0 ? 'open' : result.proposal.status,
          };
          if (!sameProposal(stored, proposal)) await repos.proposals.put(proposal);
          return { proposal: toPublic(proposal), changed: result.changed, questionsAdded: result.questionsAdded };
        }),
      ),

      dismiss: guarded(async (proposalId) =>
        repos.transaction(async (repos) => {
          const stored = (await need(repos.proposals.get(proposalId), 'review')) as StoredProposal;
          const next: StoredProposal = { ...stored, status: 'dismissed' };
          if (stored.status !== 'dismissed') await repos.proposals.put(next);
          return toPublic(next);
        }),
      ),

      resolveLegacy: guarded(async (profileId, takingIds, notTakingIds) =>
        repos.transaction(async (repos) => {
          await need(repos.profiles.get(profileId), 'profile');
          const plan = planResolveLegacy(await repos.routine.byProfile(profileId), takingIds, notTakingIds, ruleCtx());
          await applyPlan(repos, profileId, plan);
          return plan.upserts;
        }),
      ),

      // Over the entries that may be taken: 'taking' and 'uncertain' (overview 9.5).
      ingredientTotals: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        const routine = await repos.routine.byProfile(profileId);
        const unchecked = routine.filter((m) => mayBeTaken(m) && compositionUnknown(m)).map((m) => m.productName).sort();
        // A medicine whose ingredient is not known could add to any of them.
        return ingredientTotals(routine).map((t) => (unchecked.length > 0 ? { ...t, unchecked } : t));
      }),
    },

    doses: {
      list: guarded(async (profileId, from, to) => {
        await need(repos.profiles.get(profileId), 'profile');
        return repos.doseLogs.between(profileId, from, to);
      }),

      log: guarded(async (medicineId, input) =>
        repos.transaction(async (repos) => {
          const medicine = await need(repos.routine.get(medicineId), 'medicine');
          const dose = checkDose(input, todayFor(medicine.profileId, deviceToday()));
          // One log per medicine, day and set time; each dose taken when needed is its own.
          const earlier = dose.slot === 'as_needed' ? undefined
            : (await repos.doseLogs.byMedicine(medicineId)).find((l) => l.day === dose.day && l.slot === dose.slot);
          return repos.doseLogs.put({ id: earlier?.id ?? newId(), profileId: medicine.profileId, medicineId, ...dose, recordedAt: nowIso() });
        }),
      ),

      remove: guarded(async (logId) => {
        await need(repos.doseLogs.get(logId), 'dose');
        await repos.doseLogs.delete(logId);
      }),

      supplies: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        return repos.supplies.byProfile(profileId);
      }),

      setSupply: guarded(async (medicineId, input) =>
        repos.transaction(async (repos) => {
          const medicine = await need(repos.routine.get(medicineId), 'medicine');
          const checked = checkSupply({ unitsLeft: input.unitsLeft, countedOn: input.countedOn ?? null, expiresOn: input.expiresOn }, todayFor(medicine.profileId, deviceToday()));
          return repos.supplies.put({ id: medicineId, profileId: medicine.profileId, medicineId, ...checked, updatedAt: nowIso() });
        }),
      ),
    },

    health: {
      list: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        return (await repos.healthEntries.byProfile(profileId)).sort(healthOrder);
      }),

      add: guarded(async (profileId, input) =>
        repos.transaction(async (repos) => {
          const profile = await need(repos.profiles.get(profileId), 'profile');
          const existing = await repos.healthEntries.byProfile(profileId);
          if (input.documentId) {
            const doc = await need(repos.documents.get(input.documentId), 'record');
            if (doc.profileId !== profileId) throw notFound('record');
          }
          const { add, removeIds } = planHealthAdd(existing, profile, input, ruleCtx());
          if (existing.some((h) => h.id === add.id)) return add;
          await repos.healthEntries.bulkDelete(removeIds);
          return repos.healthEntries.put(add);
        }),
      ),

      remove: guarded(async (id) => {
        await need(repos.healthEntries.get(id), 'entry');
        await repos.healthEntries.delete(id);
      }),
    },

    labs: {
      list: guarded(async (profileId) => {
        // Results of a record that may be someone else's are not this person's results yet.
        const pending = new Set((await withOwner(repos, await repos.documents.byProfile(profileId))).filter((d) => d.ownerPending).map((d) => d.id));
        return withReportDates(repos, (await repos.labResults.byProfile(profileId)).filter((r) => r.documentId === null || !pending.has(r.documentId)));
      }),

      forDocument: guarded(async (documentId) => {
        await need(repos.documents.get(documentId), 'record');
        return withReportDates(repos, await repos.labResults.byDocument(documentId));
      }),

      read: guarded(async (documentId) => {
        const file = await loadFile(documentId);
        const isPdf = file.blob.type === 'application/pdf' || file.mimeType === 'application/pdf';
        // Values are read from a PDF's text layer only. A photo or scanned page is typed in.
        const text = isPdf ? (await reading.pdfPages(file.blob)).pages.join('\n') : '';
        return repos.transaction(async (repos) => {
          const existing = await repos.labResults.byDocument(documentId);
          const doc = await need(repos.documents.get(documentId), 'record');
          const merged = mergeReadResults(existing, parseLabLines(text), {
            profileId: doc.profileId, documentId, takenOn: doc.clinicalDate, newId,
          }, nowIso());
          await repos.labResults.bulkDelete(merged.remove);
          await repos.labResults.bulkPut(merged.add);
          return withReportDates(repos, await repos.labResults.byDocument(documentId));
        });
      }),

      add: guarded(async (profileId, documentId, input) =>
        repos.transaction(async (repos) => {
          await need(repos.profiles.get(profileId), 'profile');
          let takenOn = input.takenOn ?? null;
          if (documentId !== null) {
            const doc = await need(repos.documents.get(documentId), 'record');
            if (doc.profileId !== profileId) throw notFound('record');
            takenOn = doc.clinicalDate;
          } else if (!takenOn) {
            throw new ServiceError('unknown', 'Please enter the date of the result, as printed on the report.');
          }
          const result = labFromInput(input, { id: newId(), profileId, documentId, takenOn }, nowIso());
          await repos.labResults.put(result);
          return result;
        }),
      ),

      review: guarded(async (decisions) =>
        repos.transaction(async (repos) => {
          const now = nowIso();
          const out: LabResult[] = [];
          for (const decision of decisions) {
            const current = await need(repos.labResults.get(decision.id), 'result');
            const next = applyLabDecision(current, decision, now);
            if (next === null) await repos.labResults.delete(current.id);
            else {
              if (next !== current) await repos.labResults.put(next);
              out.push(next);
            }
          }
          return withReportDates(repos, out);
        }),
      ),
    },

    attention: {
      check: guarded(async (profileId, lines) => {
        const profile = await need(repos.profiles.get(profileId), 'profile');
        const candidates = linesAsMedicines(profileId, lines, nowIso());
        const medicines = [...alongside((await repos.routine.byProfile(profileId)).filter(mayBeTaken), lines), ...candidates];
        return lineFindings(safetyFindings({
          routine: medicines,
          health: await repos.healthEntries.byProfile(profileId),
          age: ageOn(profile.birthYear, todayFor(profileId, deviceToday())),
          labs: await repos.labResults.byProfile(profileId),
          duplicates: duplicateIngredientGroups(medicines),
        }));
      }),
      list: guarded(async (profileId) => {
        const profile = await need(repos.profiles.get(profileId), 'profile');
        return attentionItems({
          documents: await repos.documents.byProfile(profileId),
          evidence: await repos.fieldEvidence.byProfile(profileId),
          routine: await repos.routine.byProfile(profileId),
          health: await repos.healthEntries.byProfile(profileId),
          age: ageOn(profile.birthYear, todayFor(profileId, deviceToday())),
          labs: await repos.labResults.byProfile(profileId),
        });
      }),
    },

    records: {
      search: guarded(async (profileId, query) => {
        await need(repos.profiles.get(profileId), 'profile');
        const documents = await ownDocuments(repos, profileId);
        const lines = await repos.prescriptionLines.byDocuments(documents.map((d) => d.id));
        return searchRecords(documents, await repos.prescribers.byProfile(profileId), query ?? {}, undefined, medicinesByDocument(lines));
      }),

      // The language model: on this device (options.onDevice), or on the server only with the user's
      // agreement. The device picks the records sent, and builds the quotes, links and duplicate
      // warnings itself; the model's words are checked for advice.
      askAssistant: guarded(async (profileId, question, options) => {
        const plan = await assistantPlan(profileId, question, !options?.onDevice);
        if (options?.onDevice) {
          // Nothing leaves the device: the model in this browser reads the records as they are.
          // With follow-ups on, every turn is masked before it reaches any model, this one included.
          const onDevice = options.history ? maskedOnDevice(options.onDevice, plan.identity, options.history) : options.onDevice;
          return answerOnDevice({ question: plan.text, sent: plan.sent, data: plan.data, duplicates: plan.duplicates, onDevice });
        }
        // Who the person is stays on the device: names become "Patient A", places "Hospital 1",
        // and birth dates, phones, addresses and record numbers are removed (contract/askMask.ts).
        // The names are put back into the answer here, before it is shown.
        // Earlier turns of the conversation, when follow-ups are on, are masked with the question.
        const guard = deidentify(plan.text, plan.sent, plan.identity, { history: historyFor('records', options?.history) });
        // Exactly what the family saw in the preview, or nothing.
        const payload = recordsPayload(guard);
        if (options?.approved && !samePayload(options.approved, payload)) throw new ServiceError('stale', PREVIEW_STALE);
        // The model named by the last health check, if any: logging never adds a request.
        const model = features ? (await features).assistantModel : null;
        const reply = await sending({ kind: 'ask', profileId, count: payload.records.length, model }, () => askInServer(payload.question, payload.records, fetcher, featuresChanged, payload.history));
        const answer = assembleAnswer({ question: plan.text, reply: { ...reply, answer: guard.restore(reply.answer) }, sent: plan.sent, data: plan.data, duplicates: plan.duplicates });
        return {
          ...answer,
          masked: guard.masked,
          answeredBy: { where: 'server' as const, model: reply.route?.model || null, ms: reply.route?.ms ?? null },
          ...(reply.route ? { route: reply.route } : {}),
        };
      }),

      // The same records, masked the same way, as askAssistant would send them. Nothing is sent.
      previewAssistant: guarded(async (profileId, question, options) => {
        const plan = await assistantPlan(profileId, question, false);
        return recordsPayload(deidentify(plan.text, plan.sent, plan.identity, { history: historyFor('records', options?.history) }));
      }),

      // A general health question: only the masked question goes, to the server's general model.
      askGeneral: guarded(async (profileId, question, options) => {
        const text = askText(question);
        if ((await repos.settings.get<boolean>(ASSISTANT_KEY)) !== true) {
          throw new ServiceError('cloud_consent_required', 'Turn on AI first. It sends the question, masked, to the server to answer.');
        }
        // Only earlier general turns go to Gemini: never one answered from the records.
        const guard = maskGeneralQuestion(text, await identityOf(profileId), historyFor('general', options?.history));
        if (options?.approved && !samePayload(options.approved, generalPayload(guard))) throw new ServiceError('stale', PREVIEW_STALE);
        const reply = await sending({ kind: 'ask', profileId, count: 0, model: 'gemini' }, () => askGeneralInServer(guard.question, fetcher, featuresChanged, guard.history));
        return generalAnswerFrom(text, reply, guard);
      }),

      previewGeneral: guarded(async (profileId, question, options) => {
        return generalPayload(maskGeneralQuestion(askText(question), await identityOf(profileId), historyFor('general', options?.history)));
      }),

      // Deterministic: fixed patterns, no model. The question and the records are only data.
      ask: guarded(async (profileId, question) => {
        const profile = await need(repos.profiles.get(profileId), 'profile');
        const documents = await ownDocuments(repos, profileId);
        const prescribers = await repos.prescribers.byProfile(profileId);
        const routine = await repos.routine.byProfile(profileId);
        const lines = await repos.prescriptionLines.byDocuments(documents.map((d) => d.id));
        const asked = typeof question === 'string' ? question : '';
        const empty = { query: null, documents: [], questions: [], medicines: [] };
        // Asked back before anything is searched: two tests for one word, a doctor who is not
        // saved or not the only one of a specialty, another family member (contract/askClarify.ts).
        const clarification = clarifyQuestion(asked, {
          profileName: profile.name,
          prescribers,
          otherProfiles: (await repos.profiles.all()).filter((p) => p.id !== profileId).map((p) => ({ id: p.id, name: p.name })),
        });
        if (clarification) {
          return { ...empty, understood: true, kind: 'clarify' as const, interpretedAs: '', text: clarification.text, choices: clarification.choices, ...(clarification.otherProfile ? { otherProfile: clarification.otherProfile } : {}) };
        }
        const facilities = documents.map((d) => d.facility).filter((f): f is string => !!f);
        const medicineNames = [...routine, ...lines].flatMap((m) => [m.productName, ...m.ingredients.map((i) => i.name)]);
        // A medicine on the list (taken or stopped), a saved doctor or a place on a record: the
        // question is about the records however it is worded, and the router keeps it with them.
        const onRecords = recordNamesIn(asked, { prescribers, facilities, medicineNames });
        const tagged = <T extends AskAnswer>(answer: T): T => (onRecords.length > 0 ? { ...answer, onRecords } : answer);
        // A general question about a test is answered from the bundled library, before any record is read.
        const libraryCtx = {
          today: todayFor(profileId, deviceToday()),
          firstName: profile.name.split(' ')[0],
          medicineNames: [...routine, ...lines].map((m) => m.productName),
        };
        // Allergies, blood group, the next visit and the stopped medicines, from the profile.
        const fact = factAnswer(asked, {
          bloodGroup: profile.bloodGroup, health: await repos.healthEntries.byProfile(profileId), nextVisit: await nextVisit(repos, profileId),
          prescribers, routine, events: await repos.routineEvents.byProfile(profileId),
        });
        if (fact) return tagged(fact);
        const general = onRecords.length > 0 ? null : generalAnswer(asGeneralQuestion(asked), libraryCtx);
        if (general) return general;
        const parsed = parseQuestion(withSearchWords(asked), { today: libraryCtx.today, prescribers, facilities, medicineNames });

        // The values of a test the question names, from this person's own results only.
        const own = new Set(documents.map((d) => d.id));
        const withValues = async (answer: Parameters<typeof withLabValues>[0]) => withLibrary(withLabValues(
          answer,
          asked,
          await withReportDates(repos, (await repos.labResults.byProfile(profileId)).filter((r) => r.documentId === null || own.has(r.documentId))),
          new Map(documents.map((d) => [d.id, d.title])),
        ), asked, libraryCtx);
        if (parsed.kind === 'not_understood') {
          return tagged(await withValues({ ...empty, understood: false, kind: 'not_understood' as const, interpretedAs: '', text: `That question is not one CareVault understands. ${HINT}` }));
        }
        if (parsed.kind === 'questions') {
          const answer = questionsAnswer(await nextVisit(repos, profileId), prescribers);
          return tagged({ ...empty, understood: true, kind: 'questions' as const, interpretedAs: 'Questions saved for the next visit', questions: answer.questions, text: answer.text });
        }
        if (parsed.kind === 'routine') {
          const answer = routineAnswer(routine, parsed.medicine);
          const interpretedAs = parsed.medicine ? `Medicines with ${parsed.medicine} recorded as taken` : 'Medicines recorded as taken';
          return tagged({ ...empty, understood: true, kind: 'routine' as const, interpretedAs, medicines: answer.medicines, text: answer.text });
        }
        const medicine = parsed.medicine;
        const onlyIds = medicine
          ? new Set(lines.filter((l) => l.ingredients.some((i) => i.name === medicine) || normalizeQuestion(l.productName).split(' ').includes(medicine)).map((l) => l.documentId))
          : undefined;
        const hits = searchRecords(documents, prescribers, parsed.query, onlyIds);
        // "Can he take Dolo with Crocin?" finds no prescription when both came from packs: show the
        // entries the list holds rather than "No matching records".
        const named = hits.length === 0 ? namedMedicinesAnswer(asked, routine) : null;
        if (named) return tagged({ ...empty, understood: true, kind: 'routine' as const, interpretedAs: named.interpretedAs, medicines: named.medicines, text: named.text });
        return tagged(await withValues({
          ...empty,
          understood: true,
          kind: 'documents' as const,
          interpretedAs: parsed.interpretedAs,
          query: parsed.query,
          documents: hits,
          text: documentsText(parsed, hits, prescribers),
        }));
      }),
    },
    visits: {
      next: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        return nextVisit(repos, profileId);
      }),

      save: guarded(async (input) =>
        repos.transaction(async (repos) => {
          await need(repos.profiles.get(input.profileId), 'profile');
          await prescriberOf(repos, input.profileId, input.prescriberId);
          if (typeof input.at !== 'string' || Number.isNaN(Date.parse(input.at))) {
            throw new ServiceError('unknown', 'Please enter the date and time of the visit.');
          }
          if (input.id !== undefined) {
            const existing = await repos.visits.get(input.id);
            if (existing && existing.profileId !== input.profileId) throw notFound('visit');
          }
          const known = new Set((await ownDocuments(repos, input.profileId)).map((d) => d.id));
          const seen = new Set<string>();
          const questions: Question[] = [];
          for (const q of input.questions ?? []) {
            const text = q.text.trim().replace(/\s+/g, ' ');
            if (!text || seen.has(text.toLowerCase())) continue;
            seen.add(text.toLowerCase());
            questions.push({ ...q, id: q.id || newId(), text });
          }
          const earlier = await repos.visits.byProfile(input.profileId);
          if (!earlier.some((v) => v.id === input.id)) {
            const proposals = ((await repos.proposals.byProfile(input.profileId)) as StoredProposal[]).sort(byTime((p) => p.createdAt)).reverse();
            questions.push(...keptQuestions(proposals, [...earlier, { questions } as Visit], newId));
          }
          return repos.visits.put({
            id: input.id ?? newId(),
            profileId: input.profileId,
            prescriberId: input.prescriberId,
            at: input.at,
            questions,
            sharedDocumentIds: [...new Set(input.sharedDocumentIds ?? [])].filter((id) => known.has(id)),
          });
        }),
      ),

      addQuestion: guarded(async (visitId, text, link) =>
        repos.transaction(async (repos) => {
          const visit = await visitOf(repos, visitId);
          const clean = (text ?? '').trim().replace(/\s+/g, ' ');
          if (!clean) throw new ServiceError('unknown', 'Please write the question.');
          if (link?.medicineId) {
            const entry = await repos.routine.get(link.medicineId);
            if (!entry || entry.profileId !== visit.profileId) throw notFound('medicine');
          }
          if (link?.documentId) {
            const doc = await repos.documents.get(link.documentId);
            if (!doc || doc.profileId !== visit.profileId) throw notFound('record');
          }
          // The same question twice is kept once.
          if (visit.questions.some((q) => q.text.toLowerCase() === clean.toLowerCase())) return visit;
          const question: Question = { id: newId(), text: clean, source: 'manual', medicineId: link?.medicineId ?? null, documentId: link?.documentId ?? null };
          return repos.visits.put({ ...visit, questions: [...visit.questions, question] });
        }),
      ),

      removeQuestion: guarded(async (visitId, questionId) =>
        repos.transaction(async (repos) => {
          const visit = await visitOf(repos, visitId);
          if (!visit.questions.some((q) => q.id === questionId)) return visit;
          return repos.visits.put({ ...visit, questions: visit.questions.filter((q) => q.id !== questionId) });
        }),
      ),

      setSharedDocuments: guarded(async (visitId, documentIds) =>
        repos.transaction(async (repos) => {
          const visit = await visitOf(repos, visitId);
          const known = new Set((await ownDocuments(repos, visit.profileId)).map((d) => d.id));
          const unknown = documentIds.filter((id) => !known.has(id));
          if (unknown.length > 0) throw notFound('record');
          return repos.visits.put({ ...visit, sharedDocumentIds: [...new Set(documentIds)] });
        }),
      ),
    },

    passport: {
      live: guarded((profileId) => livePassport(repos, profileId)),

      snapshot: guarded(async (profileId, reason) =>
        repos.transaction(async (repos) => {
          if (!['manual', 'print', 'share'].includes(reason)) throw new ServiceError('unknown', 'Unknown reason for the copy.');
          const live = await livePassport(repos, profileId);
          const [latest] = await repos.snapshots.byProfile(profileId);
          const { snapshot, created } = planSnapshot(live, latest ?? null, reason, ruleCtx());
          if (created) await repos.snapshots.put(snapshot);
          // A copy frozen when the share dialog opened, never shared: it becomes this print or save.
          else if (snapshot.reason === 'share' && reason !== 'share' && !(await sharedSnapshotIds(repos, profileId)).has(snapshot.id)) {
            const kept = { ...snapshot, reason };
            await repos.snapshots.put(kept);
            return kept;
          }
          return snapshot;
        }),
      ),

      // A share is recorded once a link is made: a copy frozen for a share dialog that was closed
      // without a link is not listed (it stays stored, so the dialog can be opened again).
      snapshots: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        const shared = await sharedSnapshotIds(repos, profileId);
        return (await repos.snapshots.byProfile(profileId)).filter((s) => s.reason !== 'share' || shared.has(s.id));
      }),

      getSnapshot: guarded((id) => need(repos.snapshots.get(id), 'passport')),
    },

    sharing: {
      create: guarded(async (snapshotId, hours, documentIds, createOptions) => {
        const snapshot = await need(repos.snapshots.get(snapshotId), 'passport');
        // Between ten minutes and one day. The server applies the same limits.
        if (!validShareHours(hours)) throw new ServiceError('unknown', SHARE_HOURS_MESSAGE);
        const once = createOptions?.once === true;
        const expiresAt = new Date(clock().getTime() + hours * 3_600_000).toISOString();
        // The reports are frozen now, with the passport; nothing is read again when the link opens.
        const reports = documentIds ? await reportsFor(snapshot.profileId, documentIds) : null;
        const payload = sharePayload(snapshot, reports);
        const chars = sealedChars(payload);
        if (chars > MAX_SHARE_CHARS) throw new ServiceError('unknown', tooLargeMessage(chars));
        // Encrypting and uploading happen before the transaction.
        const share = await sending(
          { kind: 'share_created', profileId: snapshot.profileId, count: reports?.length ?? 0, expiresAt, once },
          () => uploadShare(payload, expiresAt, fetcher, once),
          (made) => ({ expiresAt: made.expiresAt, once: made.once }),
        );
        const link: ShareLink = {
          id: share.id,
          profileId: snapshot.profileId,
          snapshotId: snapshot.id,
          url: `${origin()}/share/${share.id}#${share.key}`,
          createdAt: nowIso(),
          expiresAt: share.expiresAt,
          revoked: false,
          once: share.once,
          openedAt: null,
        };
        await repos.shares.put({ ...link, revokeToken: share.revokeToken });
        return link;
      }),

      measure: guarded(async (snapshotId, documentIds) => {
        const snapshot = await need(repos.snapshots.get(snapshotId), 'passport');
        const reports = await reportsFor(snapshot.profileId, documentIds);
        return { chars: sealedChars(sharePayload(snapshot, reports)), limit: MAX_SHARE_CHARS, reports: reports.length };
      }),

      list: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        // Links still open that were not opened yet: the server says whether they are now. Without a
        // connection, the last known answer is shown.
        const stored = await repos.shares.byProfile(profileId);
        const fresh = await Promise.all(stored.map(async (s) => {
          if (!isActiveLink(s) || s.openedAt) return s;
          const known = await linkStatus(s.id, s.revokeToken, fetcher);
          if (!known?.openedAt) return s;
          const updated = { ...s, openedAt: known.openedAt };
          await repos.shares.put(updated);
          await logActivity({ kind: 'share_opened', profileId, count: 0, expiresAt: s.expiresAt, once: s.once, ok: true });
          return updated;
        }));
        return fresh.map(publicLink).sort(newestLinkFirst);
      }),

      listUnowned: guarded(async () => (await repos.shares.unowned()).map(publicLink).sort(newestLinkFirst)),

      revoke: guarded(async (id) => {
        const share = await need(repos.shares.get(id), 'share link');
        if (share.revoked) return;
        await revokeLink(id, share.revokeToken, fetcher);
        await repos.shares.put({ ...share, revoked: true });
      }),

      preview: guarded((id, key) => previewSnapshot(id, key, fetcher)),
      open: guarded((id, key) => downloadSnapshot(id, key, fetcher)),
    },

    gmail: {
      connect: guarded(async () => {
        try {
          await gmailTokens.connect();
        } catch (error) {
          const message = error instanceof Error && error.message ? error.message : 'Gmail was not connected. Nothing was read.';
          throw new ServiceError(/not set up/.test(message) ? 'not_configured' : 'unknown', message.replace(/: VITE_GOOGLE_CLIENT_ID is missing\./, ' on this copy.'));
        }
        gmailConnectedOnce = true;
      }),

      findCandidates: guarded(async (profileId) => {
        await need(repos.profiles.get(profileId), 'profile');
        const candidates = await findGmailCandidates(gmailToken(), fetcher);
        const result: GmailCandidate[] = [];
        for (const c of candidates) {
          result.push({ ...c, alreadyImported: (await importedRecord(profileId, c.messageId, c.attachmentId)) !== null });
        }
        return result;
      }),

      importAttachment: guarded(async (profileId, messageId, attachmentId) => {
        await need(repos.profiles.get(profileId), 'profile');
        // The same attachment for the same profile stays one record.
        const existing = await importedRecord(profileId, messageId, attachmentId);
        if (existing) return { record: existing, duplicate: null };

        const { candidate, file } = await sending({ kind: 'gmail_import', profileId, count: 1 }, () => downloadAttachment(gmailToken(), messageId, attachmentId, fetcher));
        const title = candidate.attachmentName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || candidate.subject;
        const { record, duplicate } = await storeDocument(profileId, file, { source: 'email', title }, { receivedAt: candidate.receivedAt, messageId, attachmentId });

        // Then it is read like any other record. A failed reading keeps the record: it can be read again from its page.
        try {
          await services.reading.read(record.id, { allowCloud: false });
        } catch {
          // Nothing to undo: the original is stored.
        }
        return { record: await withOwnerOne(repos, await need(repos.documents.get(record.id), 'record')), duplicate };
      }),
    },

    backup: {
      export: guarded(async (passphrase, extras) => {
        const file = await exportBackupV2(repos, passphrase, { iterations: options.backupIterations, now: clock, extras });
        await repos.settings.set(LAST_BACKUP_KEY, nowIso());
        return file;
      }),
      import: guarded((file, passphrase) => importBackupV2(repos, file, passphrase, { iterations: options.backupIterations, now: clock, newId })),
    },

    settings: {
      get: guarded(async () => ({
        cloudReadingAllowed: (await repos.settings.get<boolean>(CLOUD_READING_KEY)) === true,
        assistantAllowed: (await repos.settings.get<boolean>(ASSISTANT_KEY)) === true,
        cloudCodeSaved: Boolean(await repos.settings.get<string>(CLOUD_CODE_KEY)),
        lastBackupAt: (await repos.settings.get<string>(LAST_BACKUP_KEY)) ?? null,
        ...(await serverFeatures()),
      })),
      setCloudReadingAllowed: guarded((value) => repos.settings.set(CLOUD_READING_KEY, value === true)),
      setAssistantAllowed: guarded((value) => repos.settings.set(ASSISTANT_KEY, value === true)),
      setCloudCode: guarded((code) => repos.settings.set(CLOUD_CODE_KEY, code?.trim() ?? '')),
      signInAi: guarded(async (code) => {
        const response = await callApi(fetcher, '/api/ai-session', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: code.trim() }),
        });
        if (response.status === 401) throw new ServiceError('bad_passphrase', 'That access code is not right.');
        if (response.status === 404) throw new ServiceError('not_configured', 'This site does not use an AI access code.');
        if (!response.ok) throw errorFor(response, 'assistant');
        featuresChanged();
      }),
      warmAssistant: async () => {
        try {
          await fetcher('/api/ask/warm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        } catch {
          // Offline or asleep itself: the question will wait instead.
        }
      },
      signOutAi: guarded(async () => {
        await callApi(fetcher, '/api/ai-session', { method: 'DELETE' });
        featuresChanged();
      }),
    },

    activity: {
      list: guarded(async () => readActivity(await repos.settings.get(ACTIVITY_KEY))),
      clear: guarded(async () => { await repos.settings.delete(ACTIVITY_KEY); }),
    },

    device: {
      storage: guarded(async () => ({ persisted: (await deviceStorage()?.persisted?.()) ?? null })),
      keepStorage: guarded(async () => ({ persisted: (await deviceStorage()?.persist?.()) ?? null })),
      eraseAll: guarded(async (opts) => {
        const sealing = await vault.sealing();
        if (sealing.needsKey && !sealing.keys) {
          // Locked (a forgotten passphrase): a link's server id, revoke token and expiry are kept
          // readable (vault/sealing.ts), so its links can still be turned off; nothing else can be
          // read, and all of it goes.
          if (!opts?.leaveLinks) {
            const rows = (await db.shares.toArray()) as unknown as { link?: ReadableLink; id: string; revokeToken: string; expiresAt: string; revoked?: boolean }[];
            const links = rows.map((r) => ({
              id: r.link?.id ?? r.id, revokeToken: r.link?.revokeToken ?? r.revokeToken, expiresAt: r.link?.expiresAt ?? r.expiresAt,
              revoked: r.link ? false : (r.revoked ?? false), profileId: null, snapshotId: null, url: '', createdAt: null,
            }));
            await turnOffLinks(repos, links, false);
          }
        } else if (!opts?.leaveLinks) await turnOffLinks(repos, await repos.shares.all());
        await vaultService.eraseEverything();
      }),
    },

    vault: {
      status: guarded(() => vaultService.status()),
      begin: guarded((passphrase) => vaultService.begin(passphrase)),
      convert: guarded((onProgress) => vaultService.convert({ onProgress })),
      unlock: guarded((passphrase) => vaultService.unlock(passphrase)),
      recover: guarded((code, next) => vaultService.recover(code, next)),
      changePassphrase: guarded((current, next) => vaultService.changePassphrase(current, next)),
      newRecoveryCode: guarded((passphrase) => vaultService.newRecoveryCode(passphrase)),
      turnOff: guarded((passphrase) => vaultService.turnOff(passphrase)),
      lock: guarded(() => vaultService.lock()),
      sealText: guarded((place, text) => vaultService.sealText(place, text)),
      openText: guarded((place, stored) => vaultService.openText(place, stored)),
    },

    subscribe: (listener) => notifier.subscribe(listener),
  };
  return services;
}
