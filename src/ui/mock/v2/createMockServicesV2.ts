// In-memory mock of contract v2 for building the UI (UI spec section 5).
// - Starts from src/contract/fixtures/sampleCase.ts and reproduces its `expected` values.
// - Waits 300 to 800 ms per call so loading states are visible.
// - Failure switch: localStorage.cvMockFail is a comma list. A method group name ('documents',
//   'reading', 'routine', ...) or 'all' makes those calls reject with ServiceError('network').
//   Special values:
//     'stale'          routine.decide and routine.undo reject with 'stale';
//     'locked'         reading.read of any PDF rejects with 'locked_pdf';
//     'cloud_consent'  reading.read rejects with 'cloud_consent_required' unless allowCloud
//                      (then it reads with the cloud engine, every field needing verification);
//     'verification'   every routine write that takes values from a document rejects with
//                      'verification_required';
//     'assistant'      records.askAssistant and records.askGeneral reject with 'network'.
// - "Today" is the device date for every profile; the sample's dates move to the day it is seeded.
// Reading scenarios are chosen by file name: see ./reading.ts.
import { activityEntry, addActivity, type ActivityEntry, type ActivityInput } from '../../../contract/activity';
import { buildSharedReports, LINK_USED_MESSAGE, MAX_SHARE_CHARS, sealedChars, SHARE_HOURS_MESSAGE, sharePayload, tooLargeMessage, validShareHours } from '../../../contract/visitShare';
import { holdsMedicines } from '../../../contract/documentKinds';
import { restoredType } from '../../../contract/fileType';
import { checkDose, checkSupply } from '../../../contract/doses';
import type { CareVaultServices } from '../../../contract/services';
import { SAMPLE_DOCUMENT_FILES, SAMPLE_TODAY } from '../../../contract/fixtures/sampleCase';
import { todayFor } from '../../../contract/today';
import { cleanSchedule, describeSchedule } from '../../../contract/schedule';
import { answerOnDevice, assembleAnswer, buildChunks, generalAnswerFrom, medicinesNamed, pickChunks } from '../../../contract/assistant';
import { generalPayload, PREVIEW_STALE, recordsPayload, samePayload } from '../../../contract/askCloud';
import { historyFor, maskedOnDevice } from '../../../contract/askHistory';
import { deidentify, maskGeneralQuestion, otherPeople, type AskIdentity } from '../../../contract/askMask';
import { withLabValues } from '../../../contract/askLabs';
import { generalAnswer, withLibrary } from '../../../contract/askLibrary';
import { applyLabDecision, labFromInput, labOrder, mergeReadResults, parseLabLines } from '../../../contract/labs';
import { mockLabText } from './labText';
import * as T from '../../../contract/types';
import { placeholderPdf } from '../placeholderPdf';
import { migrateV1, type V1MockData } from './migrate';
import { assertBirthYear, assertLength, decideFields, isOwnerPending, isReviewed, LIMITS } from '../../../contract/review';
import { attentionItems, checkLines, getProfile, livePassport, ownDocuments, withOwner } from './passport';
import { GMAIL_ATTACHMENTS, attachmentDetails, readDocument } from './reading';
import {
  applyEvidence, changeStatus, computeRows, createEntry, decide, evidenceOf, getMedicine, ingredientTotals,
  keptQuestions, nextVisit, noDifferences, rebuildLines, recordEvent, refreshProposal, revisionOf, undoEvent,
} from './routine';
import { ask, byClinicalDate, searchRecords } from './search';
import { emptyState, seedSample, type MockCtx, type MockState, type StoredProposal } from './state';
import { changeNote, deviceToday, longDate, norm, sha256Hex } from './text';

export interface MockV2Options {
  /** Fixed delay, or a [min, max] range in ms. Default [300, 800]. Use 0 in tests. */
  delayMs?: number | [number, number];
  /** Start with the sample profiles loaded. Default true. */
  seeded?: boolean;
  /** Overrides the failure switch (otherwise read from localStorage.cvMockFail). */
  fail?: () => string | null;
}

type Group =
  | 'profiles' | 'documents' | 'reading' | 'prescriptions' | 'routine' | 'health' | 'attention' | 'records'
  | 'visits' | 'passport' | 'sharing' | 'gmail' | 'backup' | 'settings' | 'labs' | 'device' | 'doses';

type Special = 'stale' | 'locked' | 'cloud_consent' | 'verification' | 'assistant';

function readFailSwitch(): string | null {
  try {
    return globalThis.localStorage?.getItem('cvMockFail') ?? null;
  } catch {
    return null;
  }
}

function randomId(): T.ID {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Copies results so callers can never change mock state. Blobs are immutable and returned as they are. */
function clone<V>(value: V): V {
  if (value === undefined || value === null || value instanceof Blob) return value;
  return structuredClone(value);
}

const notFound = (what: string): never => {
  throw new T.ServiceError('not_found', `This ${what} is not on this device.`);
};

const BACKUP_FORMAT = 'carevault-mock-backup';

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** A restored file, typed by its bytes and never by what the backup says (contract/fileType.ts). */
function fromBase64(data: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: restoredType(bytes.buffer) });
}

export function createMockServicesV2(options: MockV2Options = {}): CareVaultServices {
  let state: MockState = emptyState();
  const ctx: MockCtx = {
    get state() { return state; },
    newId: randomId,
    now: () => new Date().toISOString(),
    today: (profileId) => todayFor(profileId, deviceToday()),
  };
  if (options.seeded ?? true) seedSample(state, deviceToday());

  // ---------- plumbing ----------

  const listeners = new Set<() => void>();
  let notifyScheduled = false;
  const notify = () => {
    if (notifyScheduled) return;
    notifyScheduled = true;
    queueMicrotask(() => {
      notifyScheduled = false;
      for (const l of [...listeners]) l();
    });
  };

  const delay = (factor = 1) => {
    const d = options.delayMs ?? [300, 800];
    const ms = Array.isArray(d) ? d[0] + Math.random() * (d[1] - d[0]) : d;
    if (ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => setTimeout(resolve, ms * factor));
  };

  const switches = () => (options.fail ? options.fail() : readFailSwitch())?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
  const failing = (group: Group) => {
    const s = switches();
    return s.includes('all') || s.includes(group);
  };
  const on = (special: Special) => switches().includes(special);

  async function read<R>(group: Group, fn: () => R | Promise<R>, factor = 1): Promise<R> {
    await delay(factor);
    if (failing(group)) throw new T.ServiceError('network', `Mock failure for ${group} (localStorage.cvMockFail).`);
    return clone(await fn());
  }

  async function write<R>(group: Group, fn: () => R | Promise<R>, factor = 1): Promise<R> {
    const result = await read(group, fn, factor);
    notify();
    return result;
  }

  // The vault, as in the core (core/v2/vault/service.ts), in memory. The mock keeps no real
  // records, so nothing here is encrypted: sealText only marks and encodes the text.
  const VAULT_MIN = 12;
  let vaultState: { state: T.VaultStatus['state']; passphrase: string | null; recovery: string | null; unlocked: boolean } =
    { state: 'off', passphrase: null, recovery: null, unlocked: true };
  const codeText = (code: string) => code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  const mockRecoveryCode = () => Array.from({ length: 8 }, () => Array.from({ length: 4 }, () => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[Math.floor(Math.random() * 32)]).join('')).join('-');
  const tooShort = (p: string) => {
    if (p.trim().length < VAULT_MIN) throw new T.ServiceError('bad_passphrase', `Use at least ${VAULT_MIN} characters.`);
  };
  const vaultCheck = (passphrase: string) => {
    if (passphrase !== vaultState.passphrase) throw new T.ServiceError('bad_passphrase', 'That passphrase is not right.');
  };

  let persisted: boolean | null = false;
  // The privacy activity log, as in the core (contract/activity.ts).
  let activity: ActivityEntry[] = [];
  const logActivity = (input: ActivityInput) => {
    activity = addActivity(activity, activityEntry(input, ctx.newId(), ctx.now()));
    notify();
  };

  // ---------- Ask: the records the assistant reads, and who is masked ----------
  const askText = (question: unknown) => {
    const text = typeof question === 'string' ? question.trim().replace(/\s+/g, ' ') : '';
    if (!text) throw new T.ServiceError('unknown', 'Please type a question.');
    if (text.length > 500) throw new T.ServiceError('unknown', 'Please keep the question under 500 characters.');
    return text;
  };
  const identityOf = (profileId: T.ID): AskIdentity => {
    const profile = getProfile(ctx, profileId);
    return {
      name: profile.name,
      caregiverName: profile.caregiverName,
      birthYear: profile.birthYear,
      emergencyContact: profile.emergencyContact,
      otherNames: otherPeople(state.profiles.filter((p) => p.id !== profileId)),
      facilities: ownDocuments(ctx, profileId).map((d) => d.facility ?? '').filter(Boolean),
      prescribers: state.prescribers.filter((p) => p.profileId === profileId).map((p) => p.name),
    };
  };
  const assistantPlan = (profileId: T.ID, question: unknown, consent: boolean) => {
    getProfile(ctx, profileId);
    const text = askText(question);
    if (consent && !state.settings.assistantAllowed) throw new T.ServiceError('cloud_consent_required', 'Turn on the assistant first. It sends records to the server to answer.');
    const documents = ownDocuments(ctx, profileId);
    const own = new Set(documents.map((d) => d.id));
    const routine = state.routine.filter((m) => m.profileId === profileId);
    const data = {
      routine, documents,
      events: state.events.filter((e) => e.profileId === profileId),
      lines: state.lines.filter((l) => own.has(l.documentId)),
      prescribers: state.prescribers.filter((p) => p.profileId === profileId),
      labs: state.labResults.filter((r) => r.profileId === profileId),
      health: state.health.filter((h) => h.profileId === profileId),
    };
    const sent = pickChunks(text, buildChunks(data));
    if (sent.length === 0) throw new T.ServiceError('not_found', 'There are no records to answer from yet.');
    const duplicates = ingredientTotals(ctx, profileId).map((t) => ({ ingredient: t.ingredient, medicines: routine.filter((m) => t.parts.some((p) => p.medicineId === m.id)) }));
    return { text, data, sent, duplicates };
  };

  // ---------- lookups ----------

  const getDoc = (id: T.ID) => state.documents.find((d) => d.id === id) ?? notFound('record');
  const getVisit = (id: T.ID) => state.visits.find((v) => v.id === id) ?? notFound('visit');
  const getSnapshot = (id: T.ID) => state.snapshots.find((s) => s.id === id) ?? notFound('passport');
  const proposalsOf = (documentId: T.ID) => state.proposals.filter((p) => p.proposal.documentId === documentId);
  const storedProposal = (id: T.ID) => state.proposals.find((p) => p.proposal.id === id) ?? notFound('review');

  /** A result on a stored report carries the report's clinical date, which the user may change later. */
  const withReportDates = (rows: T.LabResult[]): T.LabResult[] =>
    clone(rows)
      .map((r) => {
        const d = r.documentId ? state.documents.find((x) => x.id === r.documentId) : undefined;
        return d ? { ...r, takenOn: d.clinicalDate } : r;
      })
      .sort(labOrder);

  /** As in the core: nothing is done with a record until it is known whose it is. */
  const assertOwned = (d: T.DocumentRecord) => {
    if (isOwnerPending(d, evidenceOf(ctx, d.id))) throw new T.ServiceError('verification_required', 'Say whose record this is first.');
  };

  function checkProfile(p: Pick<T.Profile, 'name' | 'relation' | 'birthYear' | 'caregiverName' | 'caregiverRelation' | 'emergencyContact'>) {
    if (!p.name.trim()) throw new T.ServiceError('unknown', 'Please enter a name.');
    for (const [value, what] of [[p.name, 'The name'], [p.relation, 'The relation'], [p.caregiverName, 'The name of the caregiver'], [p.caregiverRelation, 'The relation']] as const) assertLength(value, LIMITS.name, what);
    assertLength(p.emergencyContact ?? '', LIMITS.contact, 'The emergency contact');
    assertBirthYear(p.birthYear, deviceToday());
  }

  /** Turns off links that still work. 'sharing' in the failure switch makes it fail, as offline would. */
  function turnOffLinks(profileId: T.ID | null) {
    const active = state.shares.filter((s) => (profileId === null || s.link.profileId === profileId) && !s.link.revoked && Date.parse(s.link.expiresAt) > Date.now());
    if (active.length > 0 && failing('sharing')) throw new T.ServiceError('network', 'The server could not be reached. Check the connection and try again.');
    for (const s of active) s.link.revoked = true;
  }

  /** A link that can still be opened, as the server checks it; otherwise the error the page shows. */
  function openableShare(id: T.ID, key: string) {
    const share = state.shares.find((s) => s.link.id === id);
    if (!share || share.key !== key) throw new T.ServiceError('not_found', 'This link is not valid. Ask for a new one.');
    if (share.link.revoked) throw new T.ServiceError('revoked', 'This link was turned off by the person who shared it.');
    if (Date.parse(share.link.expiresAt) <= Date.now()) throw new T.ServiceError('expired', 'This link has expired.');
    if (share.link.once && share.link.openedAt) throw new T.ServiceError('expired', LINK_USED_MESSAGE);
    return share;
  }

  /** Stores the original first, as pending_review, with its hash (9.1). */
  async function addDocument(
    profileId: T.ID, file: Blob, meta: { source: T.DocumentRecord['source']; title?: string; fileName?: string },
  ): Promise<{ record: T.DocumentRecord; duplicate: T.DuplicateInfo | null }> {
    getProfile(ctx, profileId);
    const sha256 = await sha256Hex(file);
    const fileName = meta.fileName ?? (file instanceof File ? file.name : '');
    const record: T.DocumentRecord = {
      id: ctx.newId(), profileId, kind: 'other',
      title: meta.title?.trim() || fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim() || 'New record',
      clinicalDate: null, dateSource: 'unknown', addedAt: ctx.now(), receivedAt: null, source: meta.source,
      state: 'pending_review', starred: false, prescriberId: null, facility: null, tags: [], testNames: [],
      patientNameRead: null, patientMatch: 'not_found', mimeType: file.type || 'application/octet-stream', sha256,
      pageCount: null, pagesRead: null,
    };
    const same = state.documents.find((d) => d.profileId === profileId && d.sha256 === sha256);
    state.documents.push(record);
    state.files.set(record.id, file);
    if (fileName) state.fileNames.set(record.id, fileName);
    return {
      record,
      duplicate: same ? { existingId: same.id, existingTitle: same.title, existingAddedAt: same.addedAt, exact: true } : null,
    };
  }

  /** The current proposal of a document, brought up to date; null when there is none. */
  function currentProposal(documentId: T.ID): StoredProposal | null {
    const stored = proposalsOf(documentId).at(-1);
    if (!stored) return null;
    refreshProposal(ctx, stored);
    return stored;
  }

  async function sampleFile(d: T.DocumentRecord): Promise<Blob> {
    const name = SAMPLE_DOCUMENT_FILES[d.id];
    if (name && typeof fetch === 'function') {
      try {
        const res = await fetch(`/sample-docs/${name}`);
        // The dev server answers missing files with index.html, so check the type.
        if (res.ok && (res.headers.get('content-type') ?? '').includes('pdf')) return await res.blob();
      } catch {
        // fall back to a generated placeholder
      }
    }
    return placeholderPdf([
      d.title,
      d.clinicalDate ? `Date: ${longDate(d.clinicalDate)}` : 'Date: not printed',
      d.facility ?? '',
      d.patientNameRead ? `Patient: ${d.patientNameRead}` : '',
      'Sample document (CareVault preview)',
    ].filter(Boolean));
  }

  // ---------- services ----------

  /** The chosen reports of a profile, as they go into a link (contract/visitShare.ts). */
  const reportsFor = async (profileId: T.ID, ids: readonly T.ID[]) => {
    const documents = await services.documents.list(profileId);
    const prescriptions = documents.filter((d) => holdsMedicines(d.kind) && ids.includes(d.id));
    const lines = (await Promise.all(prescriptions.map((d) => services.prescriptions.lines(d.id)))).flat();
    return buildSharedReports({
      documents, lines, labs: await services.labs.list(profileId), prescribers: await services.profiles.prescribers(profileId),
    }, ids);
  };

  const services: CareVaultServices = {
    profiles: {
      list: () => read('profiles', () => state.profiles),
      create: (input) => write('profiles', () => {
        checkProfile(input);
        const profile: T.Profile = { ...input, name: input.name.trim(), bloodGroup: input.bloodGroup?.trim() || null, id: ctx.newId(), createdAt: ctx.now() };
        state.profiles.push(profile);
        state.revisions.set(profile.id, 0);
        return profile;
      }),
      update: (id, patch) => write('profiles', () => {
        checkProfile({ ...getProfile(ctx, id), ...patch });
        const p = Object.assign(getProfile(ctx, id), patch);
        if ('bloodGroup' in patch) p.bloodGroup = patch.bloodGroup?.trim() || null;
        return p;
      }),
      remove: (id, opts) => write('profiles', () => {
        getProfile(ctx, id);
        if (!opts?.leaveLinks) turnOffLinks(id);
        const documentIds = new Set(state.documents.filter((d) => d.profileId === id).map((d) => d.id));
        const others = <R extends { profileId: T.ID | null }>(rows: R[]) => rows.filter((r) => r.profileId !== id);
        state.lines = state.lines.filter((l) => !documentIds.has(l.documentId));
        for (const doc of documentIds) for (const map of [state.files, state.fileNames, state.savedInput] as Map<T.ID, unknown>[]) map.delete(doc);
        state.profiles = state.profiles.filter((p) => p.id !== id);
        activity = activity.filter((e) => e.profileId !== id);
        state.prescribers = others(state.prescribers);
        state.documents = others(state.documents);
        state.evidence = others(state.evidence);
        state.routine = others(state.routine);
        state.events = others(state.events);
        state.health = others(state.health);
        state.visits = others(state.visits);
        state.labResults = others(state.labResults);
        state.doseLogs = others(state.doseLogs);
        state.supplies = others(state.supplies);
        state.snapshots = others(state.snapshots);
        state.proposals = state.proposals.filter((p) => p.proposal.profileId !== id);
        state.shares = state.shares.filter((s) => s.link.profileId !== id);
        state.revisions.delete(id);
      }),
      loadSampleProfile: () => write('profiles', () => seedSample(state, deviceToday())),
      prescribers: (profileId) => read('profiles', () => state.prescribers.filter((p) => p.profileId === profileId)),
      addPrescriber: (profileId, input) => write('profiles', () => {
        getProfile(ctx, profileId);
        const name = input.name.trim();
        if (!name) throw new T.ServiceError('unknown', 'Please enter the doctor\'s name.');
        const existing = state.prescribers.find((p) => p.profileId === profileId && norm(p.name) === norm(name));
        if (existing) return existing;
        const created: T.Prescriber = { id: ctx.newId(), profileId, name, specialty: input.specialty.trim() };
        state.prescribers.push(created);
        return created;
      }),
    },

    documents: {
      add: (profileId, file, meta) => write('documents', () => addDocument(profileId, file, meta)),
      get: (id) => read('documents', () => withOwner(ctx, getDoc(id))),
      list: (profileId) => read('documents', () =>
        state.documents.filter((d) => d.profileId === profileId).map((d) => withOwner(ctx, d)).sort(byClinicalDate('newest'))),
      update: (id, patch) => write('documents', () => {
        const d = getDoc(id);
        if (patch.title !== undefined) assertLength(patch.title, LIMITS.title, 'The title');
        Object.assign(d, patch);
        if (patch.clinicalDate !== undefined) {
          d.dateSource = patch.clinicalDate === null ? 'unknown' : 'user';
          // Contract request v2-4 (provisional): a date typed by the user settles the date evidence.
          for (const e of evidenceOf(ctx, id).filter((x) => x.field === 'document_date')) {
            Object.assign(e, patch.clinicalDate === null
              ? { status: 'unknown', reviewedAt: ctx.now() }
              : { status: 'user_corrected', value: patch.clinicalDate, reviewedAt: ctx.now() });
          }
        }
        return withOwner(ctx, d);
      }),
      file: async (id) => {
        await delay();
        if (failing('documents')) throw new T.ServiceError('network', 'Mock failure for documents (localStorage.cvMockFail).');
        const d = getDoc(id);
        const blob = state.files.get(id) ?? (await sampleFile(d));
        return { ...clone(d), blob };
      },
      fileRecord: (id) => write('documents', () => {
        assertOwned(getDoc(id));
        return Object.assign(getDoc(id), { state: 'filed' as const });
      }),
      remove: (id) => write('documents', () => {
        const d = getDoc(id);
        const at = ctx.now();
        const mentioning = state.snapshots.filter((s) => s.profileId === d.profileId && s.passport.documents.some((x) => x.documentId === id));
        for (const s of mentioning) {
          for (const x of s.passport.documents) if (x.documentId === id && x.removedAt === null) x.removedAt = at;
        }
        const ids = new Set(mentioning.map((s) => s.id));
        const activeShares = state.shares
          .filter((s) => s.link.snapshotId !== null && ids.has(s.link.snapshotId))
          .filter((s) => !s.link.revoked && Date.parse(s.link.expiresAt) > Date.now())
          .map((s) => s.link);
        state.documents = state.documents.filter((x) => x.id !== id);
        state.files.delete(id);
        state.fileNames.delete(id);
        state.savedInput.delete(id);
        state.lines = state.lines.filter((l) => l.documentId !== id);
        state.evidence = state.evidence.filter((e) => e.documentId !== id);
        state.labResults = state.labResults.filter((r) => r.documentId !== id);
        state.proposals = state.proposals.filter((p) => p.proposal.documentId !== id);
        for (const v of state.visits) v.sharedDocumentIds = v.sharedDocumentIds.filter((x) => x !== id);
        return { snapshotsMentioning: mentioning.map((s) => s.id), activeShares };
      }),
      assignProfile: (id, profileId) => write('documents', () => {
        const d = getDoc(id);
        getProfile(ctx, profileId);
        if (d.profileId !== profileId) {
          for (const m of state.routine.filter((x) => x.sourceDocumentId === id)) m.sourceDocumentId = null;
          for (const v of state.visits) v.sharedDocumentIds = v.sharedDocumentIds.filter((x) => x !== id);
          state.proposals = state.proposals.filter((p) => p.proposal.documentId !== id);
          d.profileId = profileId;
          d.prescriberId = null;
          d.patientMatch = 'not_found';
          for (const e of evidenceOf(ctx, id)) e.profileId = profileId;
          for (const r of state.labResults.filter((x) => x.documentId === id)) r.profileId = profileId;
        }
        // Saying whose record it is answers the question; the name on the paper stays what it is.
        for (const e of evidenceOf(ctx, id).filter((x) => x.field === 'patient_name' && x.status !== 'user_corrected')) {
          Object.assign(e, { status: 'user_confirmed', reviewedAt: ctx.now() });
        }
        return withOwner(ctx, d);
      }),
      fields: (id) => read('documents', () => {
        getDoc(id);
        return evidenceOf(ctx, id);
      }),
      reviewFields: (id, decisions) => write('documents', () => {
        getDoc(id);
        const next = decideFields(evidenceOf(ctx, id), decisions, ctx.now(), deviceToday());
        state.evidence = state.evidence.map((e) => next.find((x) => x.id === e.id) ?? e);
        if (state.savedInput.has(id)) rebuildLines(ctx, id);
        return evidenceOf(ctx, id);
      }),
    },

    reading: {
      warm: async () => undefined,
      read: (documentId, opts) => write('reading', () => {
        const d = getDoc(documentId);
        if (on('cloud_consent') && !opts.allowCloud && !opts.deviceOnly) {
          throw new T.ServiceError('cloud_consent_required', 'This page could not be read on the device. It can be read by the cloud reader if you allow it.');
        }
        const name = (state.fileNames.get(d.id) ?? '').toLowerCase();
        if (d.mimeType === 'application/pdf' && (on('locked') || name.includes('locked'))) {
          throw new T.ServiceError('locked_pdf', 'This PDF is password-protected. It is saved; fill in the details by hand.');
        }
        const candidate = readDocument(ctx, d, { allowCloud: opts.allowCloud, cloudForced: on('cloud_consent') && opts.allowCloud, deviceOnly: opts.deviceOnly });
        if (candidate.engine === 'cloud') logActivity({ kind: 'cloud_read', profileId: d.profileId, count: 1, ok: true });
        return candidate;
      }, 2),
    },

    prescriptions: {
      save: (documentId, prescriberId, lines) => write('prescriptions', () => {
        const d = getDoc(documentId);
        if (!state.prescribers.some((p) => p.id === prescriberId && p.profileId === d.profileId)) notFound('doctor');
        assertOwned(d);
        const input = clone(lines).sort((a, b) => a.lineIndex - b.lineIndex);
        const linesKey = JSON.stringify({ prescriberId, input: input.map((l) => ({ ...l, warnings: [] })) });
        // A discharge summary keeps its kind: its medicines on discharge are saved like a prescription's.
        Object.assign(d, { kind: holdsMedicines(d.kind) ? d.kind : ('prescription' as const), prescriberId });

        const existing = proposalsOf(documentId).at(-1);
        if (existing && existing.linesKey === linesKey) {
          // Saving the same lines twice returns the same proposal and writes nothing.
          refreshProposal(ctx, existing);
          return { lines: state.lines.filter((l) => l.documentId === documentId).sort((a, b) => a.lineIndex - b.lineIndex), proposal: existing.proposal };
        }
        // As in the core: saving confirms nothing. Only what the user compared with the paper is checked.
        state.savedInput.set(documentId, input);
        const saved = rebuildLines(ctx, documentId);
        const id = ctx.newId();
        const { rows, passiveIds } = computeRows(ctx, id, d.profileId, prescriberId, saved, {});
        state.proposals = state.proposals.filter((p) => p.proposal.documentId !== documentId);
        if (noDifferences(rows)) return { lines: saved, proposal: null };
        const proposal: T.RoutineProposal = {
          id, profileId: d.profileId, documentId, prescriberId, createdAt: ctx.now(),
          routineRevision: revisionOf(ctx, d.profileId), rows, passiveNotMentionedCount: passiveIds.length, status: 'open',
        };
        state.proposals.push({ proposal, overrides: {}, linesKey });
        return { lines: saved, proposal };
      }),
      lines: (documentId) => read('prescriptions', () => {
        getDoc(documentId);
        return state.lines.filter((l) => l.documentId === documentId).sort((a, b) => a.lineIndex - b.lineIndex);
      }),
    },

    routine: {
      list: (profileId) => read('routine', () => state.routine.filter((m) => m.profileId === profileId)),
      get: (id) => read('routine', () => getMedicine(ctx, id)),
      history: (medicineId) => read('routine', () => state.events.filter((e) => e.medicineId === medicineId).reverse()),
      profileHistory: (profileId) => read('routine', () => state.events.filter((e) => e.profileId === profileId).reverse()),
      revision: (profileId) => read('routine', () => revisionOf(ctx, profileId)),
      add: (profileId, input, opts) => write('routine', () => {
        getProfile(ctx, profileId);
        if (!input.productName.trim()) throw new T.ServiceError('unknown', 'Please enter the medicine name.');
        let values = input;
        if (opts.documentId !== null) {
          assertOwned(getDoc(opts.documentId));
          // The gate (9.2), as in the core: refused until every value was compared with the original.
          const evidence = evidenceOf(ctx, opts.documentId);
          if (on('verification') || evidence.some((e) => e.lineIndex !== null && !isReviewed(e))) {
            throw new T.ServiceError('verification_required', 'Check this line against the original first.');
          }
          // Contract request v2-1 (provisional): reviewed evidence wins over the values passed in.
          const applied = applyEvidence({ ...input, lineIndex: 0, warnings: [] }, evidence);
          values = { productName: applied.productName, ingredients: applied.ingredients, form: applied.form, dosesPerDay: applied.dosesPerDay, instruction: applied.instruction };
        }
        const m = createEntry(ctx, profileId, values, opts.status, opts.source, null, opts.documentId);
        recordEvent(ctx, m, 'added', opts.source === 'from_pack' ? 'Added from a photo of the pack' : 'Added', null, { documentId: opts.documentId });
        return m;
      }),
      update: (id, patch) => write('routine', () => {
        const m = getMedicine(ctx, id);
        const before = clone(m);
        const tidy: Partial<T.RoutineMedicineInput> = { ...clone(patch) };
        if ('schedule' in patch) tidy.schedule = patch.schedule ? cleanSchedule(patch.schedule) : null;
        if ('reason' in patch) {
          tidy.reason = patch.reason?.trim().replace(/\s+/g, ' ') || null;
          if ((tidy.reason ?? '').length > 200) throw new T.ServiceError('unknown', 'Please keep the reason short.');
        }
        Object.assign(m, tidy, { updatedAt: ctx.now() });
        if (JSON.stringify({ ...before, updatedAt: '' }) !== JSON.stringify({ ...m, updatedAt: '' })) {
          const core = (x: T.RoutineMedicine) => JSON.stringify([x.productName, x.ingredients, x.form, x.dosesPerDay, x.instruction]);
          const parts = [core(before) !== core(m) ? changeNote(before, m) : ''];
          if (JSON.stringify(before.schedule ?? null) !== JSON.stringify(m.schedule ?? null)) parts.push(m.schedule ? `When taken: ${describeSchedule(m.schedule)}` : 'When taken: not known');
          if ((before.reason ?? null) !== (m.reason ?? null)) parts.push(m.reason ? `Prescribed for: ${m.reason}` : 'Reason removed');
          recordEvent(ctx, m, 'changed', parts.filter(Boolean).join('; '), before);
        } else m.updatedAt = before.updatedAt;
        return m;
      }),
      setStatus: (id, status) => write('routine', () => {
        const m = getMedicine(ctx, id);
        changeStatus(ctx, m, status);
        return m;
      }),
      undo: (eventId) => write('routine', () => {
        if (on('stale')) throw new T.ServiceError('stale', 'A later change was made to this medicine. See the history.');
        return undoEvent(ctx, eventId);
      }),
      proposalFor: (documentId) => read('routine', () => {
        const d = getDoc(documentId);
        const stored = currentProposal(documentId);
        if (stored) {
          if (stored.proposal.status === 'dismissed') stored.proposal.status = 'open';
          return stored.proposal;
        }
        // As in the core: a prescription with lines but no stored review is compared now.
        const lines = state.lines.filter((l) => l.documentId === documentId);
        if (lines.length === 0) return null;
        const id = ctx.newId();
        const { rows, passiveIds } = computeRows(ctx, id, d.profileId, d.prescriberId, lines, {});
        if (noDifferences(rows)) return null;
        const proposal: T.RoutineProposal = {
          id, profileId: d.profileId, documentId, prescriberId: d.prescriberId, createdAt: ctx.now(),
          routineRevision: revisionOf(ctx, d.profileId), rows, passiveNotMentionedCount: passiveIds.length, status: 'open',
        };
        state.proposals.push({ proposal, overrides: {}, linesKey: '' });
        return proposal;
      }),
      decide: (proposalId, decisions, expectedRevision) => write('routine', () => {
        const stored = storedProposal(proposalId);
        const p = stored.proposal;
        if (on('stale') || expectedRevision !== revisionOf(ctx, p.profileId)) {
          refreshProposal(ctx, stored);
          throw new T.ServiceError('stale', 'The medicine list changed since this was prepared. It has been refreshed.');
        }
        refreshProposal(ctx, stored);
        return decide(ctx, stored, decisions, { gateAll: on('verification') });
      }),
      dismiss: (proposalId) => write('routine', () => {
        const p = storedProposal(proposalId).proposal;
        p.status = 'dismissed';
        return p;
      }),
      resolveLegacy: (profileId, takingIds, notTakingIds) => write('routine', () => {
        for (const m of state.routine.filter((x) => x.profileId === profileId && x.legacyReviewPending)) {
          if (takingIds.includes(m.id)) {
            const before = clone(m);
            Object.assign(m, { status: 'taking', legacyReviewPending: false, lastConfirmedAt: ctx.now(), updatedAt: ctx.now() });
            recordEvent(ctx, m, 'confirmed', 'Still taking, confirmed in the review of earlier medicines', before);
          } else if (notTakingIds.includes(m.id)) {
            const before = clone(m);
            Object.assign(m, { status: 'stopped', legacyReviewPending: false, updatedAt: ctx.now() });
            recordEvent(ctx, m, 'stopped', 'Not taking it, said in the review of earlier medicines', before);
          }
        }
        return state.routine.filter((x) => x.profileId === profileId);
      }),
      ingredientTotals: (profileId) => read('routine', () => ingredientTotals(ctx, profileId)),
    },

    doses: {
      list: (profileId, from, to) => read('doses', () => {
        getProfile(ctx, profileId);
        return state.doseLogs.filter((l) => l.profileId === profileId && l.day >= from && l.day <= to)
          .sort((a, b) => a.day.localeCompare(b.day) || a.recordedAt.localeCompare(b.recordedAt) || a.id.localeCompare(b.id));
      }),
      log: (medicineId, input) => write('doses', () => {
        const medicine = state.routine.find((m) => m.id === medicineId) ?? notFound('medicine');
        const dose = checkDose(input, ctx.today(medicine.profileId));
        const earlier = dose.slot === 'as_needed' ? undefined : state.doseLogs.find((l) => l.medicineId === medicineId && l.day === dose.day && l.slot === dose.slot);
        const log: T.DoseLog = { id: earlier?.id ?? ctx.newId(), profileId: medicine.profileId, medicineId, ...dose, recordedAt: ctx.now() };
        state.doseLogs = [...state.doseLogs.filter((l) => l.id !== log.id), log];
        return log;
      }),
      remove: (logId) => write('doses', () => {
        if (!state.doseLogs.some((l) => l.id === logId)) notFound('dose');
        state.doseLogs = state.doseLogs.filter((l) => l.id !== logId);
      }),
      supplies: (profileId) => read('doses', () => {
        getProfile(ctx, profileId);
        return state.supplies.filter((s) => s.profileId === profileId);
      }),
      setSupply: (medicineId, input) => write('doses', () => {
        const medicine = state.routine.find((m) => m.id === medicineId) ?? notFound('medicine');
        const checked = checkSupply({ unitsLeft: input.unitsLeft, countedOn: input.countedOn ?? null, expiresOn: input.expiresOn }, ctx.today(medicine.profileId));
        const supply: T.MedicineSupply = { id: medicineId, profileId: medicine.profileId, medicineId, ...checked, updatedAt: ctx.now() };
        state.supplies = [...state.supplies.filter((s) => s.id !== medicineId), supply];
        return supply;
      }),
    },

    health: {
      list: (profileId) => read('health', () => state.health.filter((h) => h.profileId === profileId)),
      add: (profileId, input) => write('health', () => {
        getProfile(ctx, profileId);
        if (!input.noneKnown && !input.text.trim()) throw new T.ServiceError('unknown', 'Please type the entry first.');
        const entry: T.HealthEntry = { ...input, text: input.noneKnown ? '' : input.text.trim(), id: ctx.newId(), profileId, recordedAt: ctx.now() };
        if (entry.kind === 'allergy') {
          // A real allergy replaces "No known allergies"; "No known allergies" is one entry only.
          state.health = state.health.filter((h) => !(h.profileId === profileId && h.kind === 'allergy' && h.noneKnown));
          if (entry.noneKnown && state.health.some((h) => h.profileId === profileId && h.kind === 'allergy')) {
            throw new T.ServiceError('unknown', 'Remove the listed allergies first.');
          }
        }
        state.health.push(entry);
        return entry;
      }),
      remove: (id) => write('health', () => {
        if (!state.health.some((h) => h.id === id)) notFound('entry');
        state.health = state.health.filter((h) => h.id !== id);
      }),
    },

    labs: {
      list: (profileId) => read('labs', () => withReportDates(state.labResults.filter((r) => r.profileId === profileId))),
      forDocument: (documentId) => read('labs', () => {
        getDoc(documentId);
        return withReportDates(state.labResults.filter((r) => r.documentId === documentId));
      }),
      read: (documentId) => write('labs', () => {
        const d = getDoc(documentId);
        if (on('locked') && d.mimeType === 'application/pdf') {
          throw new T.ServiceError('locked_pdf', 'This PDF is password-protected. It is saved; fill in the details by hand.');
        }
        const name = state.fileNames.get(documentId) ?? SAMPLE_DOCUMENT_FILES[documentId] ?? d.title;
        // Only a PDF's text layer is read; a photo's values are typed in.
        const text = d.mimeType === 'application/pdf' ? mockLabText(name) : '';
        const existing = state.labResults.filter((r) => r.documentId === documentId);
        const merged = mergeReadResults(existing, parseLabLines(text), { profileId: d.profileId, documentId, takenOn: d.clinicalDate, newId: ctx.newId }, ctx.now());
        state.labResults = [...state.labResults.filter((r) => !merged.remove.includes(r.id)), ...merged.add];
        return withReportDates(state.labResults.filter((r) => r.documentId === documentId));
      }),
      add: (profileId, documentId, input) => write('labs', () => {
        getProfile(ctx, profileId);
        let takenOn = input.takenOn ?? null;
        if (documentId !== null) {
          const d = getDoc(documentId);
          if (d.profileId !== profileId) notFound('record');
          takenOn = d.clinicalDate;
        } else if (!takenOn) {
          throw new T.ServiceError('unknown', 'Please enter the date of the result, as printed on the report.');
        }
        const result = labFromInput(input, { id: ctx.newId(), profileId, documentId, takenOn }, ctx.now());
        state.labResults.push(result);
        return clone(result);
      }),
      review: (decisions) => write('labs', () => {
        const now = ctx.now();
        const out: T.LabResult[] = [];
        // Validate everything first, so a bad decision changes nothing.
        const work = decisions.map((dec) => {
          const current = state.labResults.find((r) => r.id === dec.id) ?? notFound('result');
          return { current, next: applyLabDecision(current, dec, now) };
        });
        for (const { current, next } of work) {
          state.labResults = next === null ? state.labResults.filter((r) => r.id !== current.id) : state.labResults.map((r) => (r.id === current.id ? next : r));
          if (next) out.push(next);
        }
        return withReportDates(out);
      }),
    },

    attention: {
      list: (profileId) => read('attention', () => attentionItems(ctx, profileId)),
      check: (profileId, lines) => read('attention', () => checkLines(ctx, profileId, lines)),
    },

    records: {
      search: (profileId, query) => read('records', () => searchRecords(ctx, profileId, query)),
      ask: (profileId, question) => read('records', () => {
        const profile = state.profiles.find((p) => p.id === profileId);
        const ownDocs = new Set(state.documents.filter((d) => d.profileId === profileId).map((d) => d.id));
        const libraryCtx = {
          today: ctx.today(profileId),
          firstName: profile?.name.split(' ')[0],
          medicineNames: [
            ...state.routine.filter((m) => m.profileId === profileId),
            ...state.lines.filter((l) => ownDocs.has(l.documentId)),
          ].map((m) => m.productName),
        };
        const asked = ask(ctx, profileId, question);
        // A question asked back comes first; then a general question is answered from the library alone.
        if (asked.kind === 'clarify') return asked;
        const general = generalAnswer(question, libraryCtx);
        if (general) return general;
        return withLibrary(withLabValues(
          asked,
          question,
          withReportDates(state.labResults.filter((r) => r.profileId === profileId)),
          new Map(state.documents.filter((d) => ownDocs.has(d.id)).map((d) => [d.id, d.title])),
        ), question, libraryCtx);
      }),
      // No model in the mock: a fixed answer quoting the medicines the question names. The records
      // are chosen and masked exactly as the real services do (contract/assistant.ts, askMask.ts).
      askAssistant: (profileId, question, options) => read('records', async () => {
        const plan = assistantPlan(profileId, question, !options?.onDevice);
        if (options?.onDevice) {
          const onDevice = options.history ? maskedOnDevice(options.onDevice, identityOf(profileId), options.history) : options.onDevice;
          return answerOnDevice({ question: plan.text, sent: plan.sent, data: plan.data, duplicates: plan.duplicates, onDevice });
        }
        const guard = deidentify(plan.text, plan.sent, identityOf(profileId), { history: historyFor('records', options?.history) });
        if (options?.approved && !samePayload(options.approved, recordsPayload(guard))) throw new T.ServiceError('stale', PREVIEW_STALE);
        if (on('assistant')) {
          logActivity({ kind: 'ask', profileId, count: plan.sent.length, model: 'gemini', ok: false });
          throw new T.ServiceError('network', 'The assistant could not be reached. Check the connection and try again.');
        }
        logActivity({ kind: 'ask', profileId, count: plan.sent.length, model: 'gemini', ok: true });
        const named = medicinesNamed(plan.text, plan.data.routine);
        const used = plan.sent.filter((c) => c.medicineId !== null && named.some((m) => m.id === c.medicineId) && c.id.startsWith('m'));
        const answer = named.length === 0
          ? 'The records do not say.'
          : named.map((m) => `${m.productName}: the record says "${m.instruction || 'no instruction'}".`).join(' ');
        return {
          ...assembleAnswer({ question: plan.text, reply: { answer, usedRecordIds: used.map((c) => c.id) }, sent: plan.sent, data: plan.data, duplicates: plan.duplicates }),
          masked: guard.masked,
          answeredBy: { where: 'server' as const, model: null, ms: null },
        };
      }),
      previewAssistant: (profileId, question, options) => read('records', () => {
        const plan = assistantPlan(profileId, question, false);
        return recordsPayload(deidentify(plan.text, plan.sent, identityOf(profileId), { history: historyFor('records', options?.history) }));
      }),
      // No general model in the mock (settings.get().generalAvailable is false), but when a test
      // turns it on: a fixed general answer, with the question masked as the real services do.
      askGeneral: (profileId, question, options) => read('records', () => {
        getProfile(ctx, profileId);
        const text = askText(question);
        if (!state.settings.assistantAllowed) throw new T.ServiceError('cloud_consent_required', 'Turn on AI first. It sends the question, masked, to the server to answer.');
        const guard = maskGeneralQuestion(text, identityOf(profileId), historyFor('general', options?.history));
        if (options?.approved && !samePayload(options.approved, generalPayload(guard))) throw new T.ServiceError('stale', PREVIEW_STALE);
        if (on('assistant')) {
          logActivity({ kind: 'ask', profileId, count: 0, model: 'gemini', ok: false });
          throw new T.ServiceError('network', 'The assistant could not be reached. Check the connection and try again.');
        }
        logActivity({ kind: 'ask', profileId, count: 0, model: 'gemini', ok: true });
        return generalAnswerFrom(text, { answer: `General information about your question: "${guard.question}".`, sources: ['MedlinePlus'] }, guard);
      }),
      previewGeneral: (profileId, question, options) => read('records', () => {
        getProfile(ctx, profileId);
        return generalPayload(maskGeneralQuestion(askText(question), identityOf(profileId), historyFor('general', options?.history)));
      }),
    },

    visits: {
      next: (profileId) => read('visits', () => nextVisit(ctx, profileId)),
      save: (visit) => write('visits', () => {
        getProfile(ctx, visit.profileId);
        const existing = visit.id ? state.visits.find((v) => v.id === visit.id) : undefined;
        if (existing) return Object.assign(existing, clone(visit));
        const created: T.Visit = { ...clone(visit), id: visit.id ?? ctx.newId() };
        created.questions.push(...keptQuestions(ctx, created));
        state.visits.push(created);
        return created;
      }),
      addQuestion: (visitId, text, link) => write('visits', () => {
        const v = getVisit(visitId);
        if (!text.trim()) throw new T.ServiceError('unknown', 'Please type a question first.');
        v.questions.push({ id: ctx.newId(), text: text.trim(), source: 'manual', medicineId: link?.medicineId ?? null, documentId: link?.documentId ?? null });
        return v;
      }),
      removeQuestion: (visitId, questionId) => write('visits', () => {
        const v = getVisit(visitId);
        v.questions = v.questions.filter((q) => q.id !== questionId);
        return v;
      }),
      setSharedDocuments: (visitId, documentIds) => write('visits', () => {
        const v = getVisit(visitId);
        v.sharedDocumentIds = [...new Set(documentIds)].filter((id) => ownDocuments(ctx, v.profileId).some((d) => d.id === id));
        return v;
      }),
    },

    passport: {
      live: (profileId) => read('passport', () => livePassport(ctx, profileId)),
      snapshot: (profileId, reason) => write('passport', () => {
        const passport = livePassport(ctx, profileId);
        const latest = state.snapshots.filter((s) => s.profileId === profileId).sort((a, b) => b.revision - a.revision)[0];
        if (latest && JSON.stringify(latest.passport) === JSON.stringify(passport)) {
          // As in the core: a copy frozen for a share dialog closed without a link becomes this print or save.
          if (latest.reason === 'share' && reason !== 'share' && !state.shares.some((x) => x.link.snapshotId === latest.id)) latest.reason = reason;
          return latest;
        }
        const snapshot: T.PassportSnapshot = {
          id: ctx.newId(), profileId, createdAt: ctx.now(), reason, passport, revision: (latest?.revision ?? 0) + 1,
        };
        state.snapshots.push(snapshot);
        return snapshot;
      }),
      // A share is recorded once a link is made (as in the core).
      snapshots: (profileId) => read('passport', () =>
        state.snapshots
          .filter((s) => s.profileId === profileId && (s.reason !== 'share' || state.shares.some((x) => x.link.snapshotId === s.id)))
          .sort((a, b) => b.revision - a.revision)),
      getSnapshot: (id) => read('passport', () => getSnapshot(id)),
    },

    sharing: {
      create: async (snapshotId, hours, documentIds, createOptions) => {
        const reports = documentIds ? await reportsFor(getSnapshot(snapshotId).profileId, documentIds) : null;
        return write('sharing', () => {
          const snapshot = getSnapshot(snapshotId);
          if (!validShareHours(hours)) throw new T.ServiceError('unknown', SHARE_HOURS_MESSAGE);
          const chars = sealedChars(sharePayload(snapshot, reports));
          if (chars > MAX_SHARE_CHARS) throw new T.ServiceError('unknown', tooLargeMessage(chars));
          const id = ctx.newId();
          const key = ctx.newId().replace(/-/g, '');
          // One reading of the clock, so the link lasts exactly the chosen time.
          const createdAt = ctx.now();
          const link: T.ShareLink = {
            id, profileId: snapshot.profileId, snapshotId,
            url: `${globalThis.location?.origin ?? 'http://localhost'}/share/${id}#${key}`,
            createdAt, expiresAt: new Date(Date.parse(createdAt) + hours * 3_600_000).toISOString(), revoked: false,
            once: createOptions?.once === true, openedAt: null,
          };
          state.shares.push({ link, key, ...(reports ? { reports } : {}) });
          logActivity({ kind: 'share_created', profileId: snapshot.profileId, count: reports?.length ?? 0, expiresAt: link.expiresAt, once: link.once, ok: true });
          return link;
        });
      },
      measure: async (snapshotId, documentIds) => {
        const reports = await reportsFor(getSnapshot(snapshotId).profileId, documentIds);
        return read('sharing', () => ({ chars: sealedChars(sharePayload(getSnapshot(snapshotId), reports)), limit: MAX_SHARE_CHARS, reports: reports.length }));
      },
      list: (profileId) => read('sharing', () => state.shares.filter((s) => s.link.profileId === profileId).map((s) => s.link)),
      listUnowned: () => read('sharing', () => state.shares.filter((s) => s.link.profileId === null).map((s) => s.link)),
      revoke: (id) => write('sharing', () => {
        const share = state.shares.find((s) => s.link.id === id) ?? notFound('link');
        share.link.revoked = true;
      }),
      // As on the server: an open-once link is not used up until View passport (open).
      preview: async (id, key) => {
        const share = await read('sharing', () => openableShare(id, key));
        if (share.link.once) return { kind: 'open_once' as const, expiresAt: share.link.expiresAt };
        return { kind: 'passport' as const, shared: await services.sharing.open(id, key) };
      },
      open: (id, key) => read('sharing', () => {
        const share = openableShare(id, key);
        // As on the server: the first opening is recorded, and an open-once link opens only then.
        if (!share.link.openedAt) {
          share.link.openedAt = ctx.now();
          logActivity({ kind: 'share_opened', profileId: share.link.profileId, count: 0, expiresAt: share.link.expiresAt, once: share.link.once, ok: true });
        }
        if (share.link.snapshotId === null) {
          if (!share.legacyPassport) throw new T.ServiceError('not_found', 'This link is not valid. Ask for a new one.');
          return {
            id: `v1-${share.link.id}`, profileId: '', createdAt: share.link.createdAt ?? share.legacyPassport.preparedOn,
            reason: 'share' as const, passport: share.legacyPassport, revision: 0, reports: null,
          };
        }
        return { ...getSnapshot(share.link.snapshotId), reports: share.reports ?? null };
      }),
    },

    gmail: {
      connect: () => write('gmail', () => {
        state.gmail.connected = true;
      }),
      findCandidates: (profileId) => read('gmail', () => {
        getProfile(ctx, profileId);
        if (!state.gmail.connected) throw new T.ServiceError('not_configured', 'Connect Gmail first.');
        return GMAIL_ATTACHMENTS.map((a) => ({
          ...a.candidate,
          alreadyImported: state.gmail.imported.has(`${profileId}:${a.candidate.messageId}:${a.candidate.attachmentId}`),
        }));
      }),
      importAttachment: (profileId, messageId, attachmentId) => write('gmail', async () => {
        const profile = getProfile(ctx, profileId);
        if (!state.gmail.connected) throw new T.ServiceError('not_configured', 'Connect Gmail first.');
        const a = GMAIL_ATTACHMENTS.find((x) => x.candidate.messageId === messageId && x.candidate.attachmentId === attachmentId)
          ?? notFound('email attachment');
        logActivity({ kind: 'gmail_import', profileId, count: 1, ok: true });
        const details = attachmentDetails(a, profile.name);
        const file = placeholderPdf([
          details.title, `Patient: ${details.patientNameRead}`,
          details.clinicalDate ? `Date: ${longDate(details.clinicalDate)}` : 'Date: not printed', details.facility,
        ]);
        const result = await addDocument(profileId, file, { source: 'email', title: details.title, fileName: a.candidate.attachmentName });
        Object.assign(result.record, {
          kind: details.kind, tags: details.tags, testNames: details.testNames, facility: details.facility,
          receivedAt: a.candidate.receivedAt, patientNameRead: details.patientNameRead, patientMatch: details.patientMatch,
          pageCount: 1, pagesRead: 1,
          // The date printed on the report; the receipt time never becomes the clinical date (9.1).
          clinicalDate: details.clinicalDate, dateSource: details.clinicalDate ? 'document' : 'unknown',
        } satisfies Partial<T.DocumentRecord>);
        state.evidence.push({
          id: `ev-${result.record.id}-patient`, profileId, documentId: result.record.id, field: 'patient_name', lineIndex: null, ingredientIndex: null, page: 1,
          raw: details.patientNameRead, value: details.patientNameRead, status: details.patientMatch === 'match' ? 'extracted' : 'needs_verification',
          reasons: [], source: 'pdf_text', confidence: null, region: null, reviewedAt: null,
        });
        state.gmail.imported.add(`${profileId}:${messageId}:${attachmentId}`);
        return { ...result, record: withOwner(ctx, result.record) };
      }),
    },

    backup: {
      export: (passphrase, extras = {}) => write('backup', async () => {
        // New backups only: a restore takes any passphrase, as the real one does.
        if (passphrase.length < T.BACKUP_PASSPHRASE_MIN) throw new T.ServiceError('bad_passphrase', T.BACKUP_PASSPHRASE_TOO_SHORT);
        const check = await sha256Hex(new Blob([`carevault-mock:${passphrase}`]));
        const files: Record<string, { type: string; data: string }> = {};
        for (const [id, blob] of state.files) files[id] = { type: blob.type, data: await toBase64(blob) };
        const data = {
          ...state, files: undefined, fileNames: [...state.fileNames], savedInput: [...state.savedInput],
          revisions: [...state.revisions], gmail: { connected: state.gmail.connected, imported: [...state.gmail.imported] },
        };
        state.settings.lastBackupAt = ctx.now();
        const payload = { format: BACKUP_FORMAT, version: 2, check, data, files, extras };
        return new Blob([JSON.stringify(payload)], { type: 'application/json' });
      }),
      import: (file, passphrase) => write('backup', async () => {
        let parsed: { format?: string; version?: number; check?: string; data?: Record<string, unknown>; files?: Record<string, { type: string; data: string }>; extras?: T.DeviceExtras };
        try {
          parsed = JSON.parse(await file.text());
        } catch {
          throw new T.ServiceError('unsupported_file', 'This is not a CareVault backup file.');
        }
        if (parsed.format !== BACKUP_FORMAT || !parsed.data || (parsed.version !== 1 && parsed.version !== 2)) {
          throw new T.ServiceError('unsupported_file', 'This is not a CareVault backup file.');
        }
        const check = await sha256Hex(new Blob([`carevault-mock:${passphrase}`]));
        if (check !== parsed.check) throw new T.ServiceError('bad_passphrase', 'The passphrase does not match this backup.');
        const next = emptyState();
        if (parsed.version === 1) {
          // A v1 backup is mapped as the migration does (9.9). The v1 mock kept no file contents.
          migrateV1(next, parsed.data as unknown as V1MockData, ctx.now(), ctx.newId);
        } else {
          const d = parsed.data as unknown as Omit<MockState, 'files' | 'fileNames' | 'savedInput' | 'revisions' | 'gmail'> & {
            fileNames: [string, string][]; savedInput: [string, T.ExtractedLine[]][]; revisions: [string, number][];
            gmail: { connected: boolean; imported: string[] };
          };
          Object.assign(next, d, {
            fileNames: new Map(d.fileNames), savedInput: new Map(d.savedInput), revisions: new Map(d.revisions),
            labResults: (d as { labResults?: T.LabResult[] }).labResults ?? [],
            doseLogs: (d as { doseLogs?: T.DoseLog[] }).doseLogs ?? [],
            supplies: (d as { supplies?: T.MedicineSupply[] }).supplies ?? [],
            gmail: { connected: d.gmail.connected, imported: new Set(d.gmail.imported) },
          });
          for (const [id, f] of Object.entries(parsed.files ?? {})) next.files.set(id, fromBase64(f.data));
        }
        state = next;
        return { extras: parsed.extras ?? null };
      }, 2),
    },

    settings: {
      get: () => read('settings', () => ({
        ...state.settings, assistantAvailable: true, cloudReadingAvailable: true, assistantModel: 'gemini' as const, aiSignInNeeded: false, shareOpenOnce: true,
        generalAvailable: false, assistantBackup: false,
      })),
      signInAi: async () => {},
      signOutAi: async () => {},
      warmAssistant: async () => {},
      setCloudReadingAllowed: (value) => write('settings', () => {
        state.settings.cloudReadingAllowed = value;
      }),
      setAssistantAllowed: (value) => write('settings', () => {
        state.settings.assistantAllowed = value;
      }),
      setCloudCode: (code) => write('settings', () => {
        state.settings.cloudCodeSaved = Boolean(code?.trim());
      }),
    },

    device: {
      storage: () => read('device', () => ({ persisted: persisted })),
      keepStorage: () => write('device', () => ({ persisted: (persisted = true) })),
      eraseAll: (opts) => write('device', () => {
        if (!opts?.leaveLinks) turnOffLinks(null);
        state = emptyState();
        activity = [];
        vaultState = { state: 'off', passphrase: null, recovery: null, unlocked: true };
      }),
    },

    vault: {
      status: () => read('device', () => ({ state: vaultState.state, unlocked: vaultState.state === 'off' || vaultState.unlocked, left: 0 })),
      begin: (passphrase) => write('device', () => {
        tooShort(passphrase);
        if (vaultState.state !== 'off') throw new T.ServiceError('stale', 'The records are already encrypted, or being converted.');
        const recoveryCode = mockRecoveryCode();
        vaultState = { state: 'encrypting', passphrase, recovery: recoveryCode, unlocked: true };
        return { recoveryCode };
      }),
      convert: (onProgress) => write('device', () => {
        if (vaultState.state === 'encrypting') vaultState = { ...vaultState, state: 'on' };
        else if (vaultState.state === 'decrypting') vaultState = { state: 'off', passphrase: null, recovery: null, unlocked: true };
        onProgress?.(1, 1);
      }),
      unlock: (passphrase) => write('device', () => {
        if (vaultState.state === 'off') return true;
        if (passphrase !== vaultState.passphrase) return false;
        vaultState = { ...vaultState, unlocked: true };
        return true;
      }),
      recover: (code, next) => write('device', () => {
        tooShort(next);
        if (!vaultState.recovery || codeText(code) !== codeText(vaultState.recovery)) return false;
        vaultState = { ...vaultState, passphrase: next, unlocked: true };
        return true;
      }),
      changePassphrase: (current, next) => write('device', () => {
        tooShort(next);
        vaultCheck(current);
        vaultState = { ...vaultState, passphrase: next };
      }),
      newRecoveryCode: (passphrase) => write('device', () => {
        vaultCheck(passphrase);
        const recoveryCode = mockRecoveryCode();
        vaultState = { ...vaultState, recovery: recoveryCode };
        return recoveryCode;
      }),
      turnOff: (passphrase) => write('device', () => {
        if (vaultState.state === 'off') return;
        vaultCheck(passphrase);
        vaultState = { ...vaultState, state: 'decrypting', unlocked: true };
      }),
      lock: () => write('device', () => {
        vaultState = { ...vaultState, unlocked: false };
      }),
      sealText: async (_place, text) => (vaultState.state === 'on' || vaultState.state === 'encrypting'
        ? `cv1:${btoa(String.fromCharCode(...new TextEncoder().encode(text)))}` : text),
      openText: async (_place, stored) => (stored.startsWith('cv1:')
        ? new TextDecoder().decode(Uint8Array.from(atob(stored.slice(4)), (c) => c.charCodeAt(0))) : stored),
    },

    activity: {
      list: () => read('settings', () => activity),
      clear: () => write('settings', () => {
        activity = [];
      }),
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return services;
}

/** The sample calendar date, re-exported for screens that only need it in tests. */
export { SAMPLE_TODAY };
