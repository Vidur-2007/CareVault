// Shared passports, v2 (overview 9.7). The snapshot is encrypted on the device as
// { v: 2, snapshot }; only ciphertext reaches /api/share, and the key stays in the link's
// fragment. Links made by v1 hold a bare v1 passport; they still open, wrapped as a snapshot.
// Error messages are written for the caregiver: no status codes in the text.
import { z } from 'zod';
import type * as L from '../../../contract/v1Data';
import { ServiceError, type ISODateTime, type MealSlot, type Passport, type PassportSnapshot, type SharedPassport, type SharePreview, type SharedReport, type Weekday } from '../../../contract/types';
import { LINK_USED_MESSAGE, VISIT_SHARE_VERSION } from '../../../contract/visitShare';
import { MEAL_SLOTS, WEEKDAYS } from '../../../contract/schedule';
import { decryptJson, encryptJson, type Sealed } from '../../share/crypto';
import { callApi, errorFor, tooMany } from '../http';

type Fetcher = typeof fetch;

export const PAYLOAD_VERSION = 2;

export const MESSAGES = {
  notConfigured: 'Sharing is not set up on this server yet.',
  tooLarge: 'This passport is too large to share.',
  unreadable: 'The server returned something unreadable. Please try again.',
  notFound: 'This link does not exist.',
  revoked: 'This link was revoked.',
  expired: 'This link has expired.',
  used: LINK_USED_MESSAGE,
  onceUnavailable: 'Links that open only once are not available on this server yet. Make an ordinary link instead.',
  wrongKey: 'This link could not be opened. The key in the link is missing or wrong.',
  notPassport: 'This link does not hold a readable passport.',
  storeRefused: 'The server answered, but its share store refused to turn this link off. The link still opens until it expires. Try again later.',
} as const;

const call = (fetcher: Fetcher, path: string, init?: RequestInit) => callApi(fetcher, path, init);

const created = z.object({ id: z.string().min(1), revokeToken: z.string().min(1), expiresAt: z.string().optional(), once: z.boolean().optional() });
const status = z.object({ openedAt: z.string().nullable(), once: z.boolean(), tracked: z.boolean() });
const fetched = z.object({ ciphertext: z.string().min(1), iv: z.string().min(1) });
/** An open-once link before View passport: no ciphertext yet. */
const onceOnly = z.object({ once: z.literal(true), expiresAt: z.string().nullish() });

const isoDate = z.string();
const snapshotDocument = z.object({
  documentId: z.string(), title: z.string(), kind: z.string(), clinicalDate: isoDate.nullable(), sha256: z.string(), removedAt: z.string().nullable(),
});
const passportSchema = z.object({
  profileId: z.string(),
  patientName: z.string(),
  patientAge: z.number().nullable(),
  emergencyContact: z.string().nullable(),
  preparedBy: z.string(),
  preparedOn: isoDate,
  visit: z.object({ at: z.string(), prescriberName: z.string(), specialty: z.string() }).nullable(),
  currentMedicines: z.array(z.object({
    productName: z.string(), ingredientsText: z.string(), instruction: z.string(), prescriberName: z.string().nullable(),
    source: z.string(), lastConfirmedOn: isoDate.nullable(),
    sourceDocument: z.object({ title: z.string(), clinicalDate: isoDate.nullable() }).nullish(),
    paperCheck: z.enum(['checked', 'not_checked']).nullish(),
    // Absent on passports frozen before schedules existed.
    medicineId: z.string().optional(),
    schedule: z.object({
      slots: z.array(z.enum(MEAL_SLOTS as [MealSlot, ...MealSlot[]])), days: z.array(z.enum(WEEKDAYS as [Weekday, ...Weekday[]])),
      asNeeded: z.boolean(), confirmed: z.boolean(),
    }).nullish(),
    reason: z.string().max(200).nullish(),
  })),
  unresolved: z.array(z.object({ label: z.string(), reason: z.string(), documentId: z.string(), documentTitle: z.string(), documentDate: isoDate.nullable() })).optional(),
  unconfirmed: z.array(z.object({ productName: z.string(), reason: z.string() })),
  allergies: z.object({ state: z.enum(['listed', 'none_known', 'not_recorded']), items: z.array(z.string()) }),
  conditions: z.array(z.string()),
  procedures: z.array(z.string()),
  recentChanges: z.array(z.object({ kind: z.enum(['started', 'changed', 'stopped', 'not_started']), text: z.string(), on: isoDate, prescribedOn: isoDate.nullish() })),
  flags: z.array(z.string()),
  // Absent on links made before findings were recorded: the shared page then shows the flags.
  findings: z.array(z.object({
    kind: z.enum(['allergy', 'duplicate', 'caution', 'not_checked', 'flag']),
    title: z.string(), body: z.string(),
    source: z.object({ name: z.string(), url: z.string() }).optional(),
  })).optional(),
  documents: z.array(snapshotDocument),
  questions: z.array(z.string()),
});
const snapshotSchema = z.object({
  id: z.string(), profileId: z.string(), createdAt: z.string(), reason: z.enum(['manual', 'print', 'share']), passport: passportSchema, revision: z.number(),
});
const payloadV2 = z.object({ v: z.literal(PAYLOAD_VERSION), snapshot: snapshotSchema });

const DOCUMENT_KINDS = ['prescription', 'lab_report', 'imaging', 'test', 'discharge_summary', 'consultation', 'certificate', 'medicine_pack', 'other'] as const;
const reportSchema = z.object({
  documentId: z.string(),
  title: z.string(),
  kind: z.enum(DOCUMENT_KINDS),
  clinicalDate: isoDate.nullable(),
  by: z.string().nullable(),
  results: z.array(z.object({
    analyte: z.string(), analyteKey: z.string(), value: z.number(),
    // Shares made before qualifiers were recorded have none.
    qualifier: z.enum(['<', '>', '≤', '≥']).nullable().optional(),
    unit: z.string(),
    referenceText: z.string().nullable(), referenceLow: z.number().nullable(), referenceHigh: z.number().nullable(),
    takenOn: isoDate.nullable(), corrected: z.boolean(),
  })),
  uncheckedResults: z.number(),
  medicines: z.array(z.object({ productName: z.string(), instruction: z.string(), checked: z.boolean() })),
});
/** A visit share: the passport and the reports chosen, frozen together. */
const payloadV3 = z.object({ v: z.literal(VISIT_SHARE_VERSION), snapshot: snapshotSchema, reports: z.array(reportSchema) });

/** What a v1 link holds. */
const passportV1: z.ZodType<L.Passport> = z.object({
  patientName: z.string(),
  patientAge: z.number().nullable(),
  preparedBy: z.string(),
  preparedOn: z.string(),
  visitAt: z.string().nullable(),
  prescriberName: z.string().nullable(),
  prescriberSpecialty: z.string().nullable(),
  currentMedicines: z.array(z.object({ productName: z.string(), instruction: z.string(), prescriberName: z.string().nullable() })),
  changesSince: z.string().nullable(),
  changes: z.array(z.object({ kind: z.enum(['added', 'changed', 'unconfirmed']), text: z.string() })),
  flags: z.array(z.string()),
  documents: z.array(z.object({ title: z.string(), documentDate: z.string() })),
  questions: z.array(z.string()),
});

/**
 * A v1 passport shown as a v2 snapshot. What v1 did not record stays empty or unknown:
 * no profile, no allergies section ("not recorded"), no document hashes.
 */
export function wrapV1Passport(passport: L.Passport, linkId: string): PassportSnapshot {
  const v2: Passport = {
    profileId: '',
    patientName: passport.patientName,
    patientAge: passport.patientAge,
    emergencyContact: null,
    preparedBy: passport.preparedBy,
    preparedOn: passport.preparedOn,
    visit: passport.visitAt ? { at: passport.visitAt, prescriberName: passport.prescriberName ?? '', specialty: passport.prescriberSpecialty ?? '' } : null,
    currentMedicines: passport.currentMedicines.map((m) => ({
      productName: m.productName, ingredientsText: '', instruction: m.instruction, prescriberName: m.prescriberName, source: 'legacy', lastConfirmedOn: null,
    })),
    unconfirmed: passport.changes.filter((c) => c.kind === 'unconfirmed').map((c) => ({ productName: c.text, reason: 'Not confirmed' })),
    allergies: { state: 'not_recorded', items: [] },
    conditions: [],
    procedures: [],
    recentChanges: passport.changes
      .filter((c) => c.kind !== 'unconfirmed')
      .map((c) => ({ kind: c.kind === 'added' ? ('started' as const) : ('changed' as const), text: c.text, on: passport.changesSince ?? passport.preparedOn })),
    flags: passport.flags,
    documents: passport.documents.map((d) => ({ documentId: '', title: d.title, kind: 'other', clinicalDate: d.documentDate || null, sha256: '', removedAt: null })),
    questions: passport.questions,
  };
  return { id: linkId, profileId: '', createdAt: `${passport.preparedOn}T00:00:00.000Z`, reason: 'share', passport: v2, revision: 0 };
}

export interface CreatedShare {
  id: string;
  key: string;
  revokeToken: string;
  expiresAt: ISODateTime;
  once: boolean;
}

/** Encrypts a payload (contract/visitShare.ts sharePayload) and stores the ciphertext on the server. */
export async function uploadShare(payload: unknown, expiresAt: ISODateTime, fetcher: Fetcher, once = false): Promise<CreatedShare> {
  const { key, ...sealed } = await encryptJson(payload);
  const response = await call(fetcher, '/api/share', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // "once" only when asked for, so an older server still takes ordinary links.
    body: JSON.stringify({ ...sealed, expiresAt, ...(once ? { once: true } : {}) }),
  });
  if (response.status === 503) throw new ServiceError('not_configured', MESSAGES.notConfigured);
  if (response.status === 409) throw new ServiceError('not_configured', MESSAGES.onceUnavailable);
  if (response.status === 413) throw new ServiceError('unknown', MESSAGES.tooLarge);
  if (response.status === 429) {
    // The daily limits say when more links can be made: the server's own words, written for the caregiver.
    const said = ((await response.json().catch(() => null)) as { error?: unknown } | null)?.error;
    throw typeof said === 'string' && said && !/\d{3}/.test(said) ? new ServiceError('network', said) : tooMany('sharing');
  }
  if (!response.ok) throw errorFor(response, 'sharing');
  const body = created.safeParse(await response.json().catch(() => null));
  if (!body.success) throw new ServiceError('unknown', MESSAGES.unreadable);
  // An older server ignores "once": the link is then an ordinary one, and says so.
  return { id: body.data.id, key, revokeToken: body.data.revokeToken, expiresAt: body.data.expiresAt ?? expiresAt, once: once && body.data.once === true };
}

/** A passport alone, as links made before reports could be shared. */
export const uploadSnapshot = (snapshot: PassportSnapshot, expiresAt: ISODateTime, fetcher: Fetcher) =>
  uploadShare({ v: PAYLOAD_VERSION, snapshot }, expiresAt, fetcher);

/** The body of an answer from a link that can be opened, or the error saying why it cannot. */
async function linkBody(response: Response): Promise<unknown> {
  if (response.status === 404) throw new ServiceError('not_found', MESSAGES.notFound);
  if (response.status === 410) {
    const reason = ((await response.json().catch(() => null)) as { reason?: string } | null)?.reason;
    if (reason === 'revoked') throw new ServiceError('revoked', MESSAGES.revoked);
    if (reason === 'used') throw new ServiceError('expired', MESSAGES.used);
    throw new ServiceError('expired', MESSAGES.expired);
  }
  if (response.status === 503) throw new ServiceError('not_configured', MESSAGES.notConfigured);
  if (!response.ok) throw errorFor(response, 'sharing');
  return response.json().catch(() => null);
}

/**
 * What the share page shows first. An ordinary link: its passport. An open-once link: only that it
 * is one; nothing is used up, so a link preview fetched by a chat app leaves it for the doctor.
 */
export async function previewSnapshot(id: string, key: string, fetcher: Fetcher): Promise<SharePreview> {
  const body = await linkBody(await call(fetcher, `/api/share/${encodeURIComponent(id)}`));
  const once = onceOnly.safeParse(body);
  if (once.success) return { kind: 'open_once', expiresAt: once.data.expiresAt ?? null };
  return { kind: 'passport', shared: await unseal(body, id, key) };
}

/** View passport: opens the link, and uses up an open-once link. */
export async function downloadSnapshot(id: string, key: string, fetcher: Fetcher): Promise<SharedPassport> {
  const response = await call(fetcher, `/api/share/${encodeURIComponent(id)}/open`, { method: 'POST' });
  return unseal(await linkBody(response), id, key);
}

async function unseal(body: unknown, id: string, key: string): Promise<SharedPassport> {
  const sealed = fetched.safeParse(body);
  if (!sealed.success) throw new ServiceError('unknown', MESSAGES.unreadable);

  let data: unknown;
  try {
    data = await decryptJson(sealed.data as Sealed, key);
  } catch {
    throw new ServiceError('unknown', MESSAGES.wrongKey);
  }
  const v3 = payloadV3.safeParse(data);
  if (v3.success) return { ...(v3.data.snapshot as PassportSnapshot), reports: v3.data.reports as SharedReport[] };
  const v2 = payloadV2.safeParse(data);
  if (v2.success) return { ...(v2.data.snapshot as PassportSnapshot), reports: null };
  const v1 = passportV1.safeParse(data);
  if (v1.success) return { ...wrapV1Passport(v1.data, id), reports: null };
  throw new ServiceError('unknown', MESSAGES.notPassport);
}

/**
 * Whether and when the link was first opened, from the server (only the phone holding the revoke
 * token may ask). Null when the server does not record it or cannot be asked now.
 */
export async function linkStatus(id: string, revokeToken: string, fetcher: Fetcher): Promise<{ openedAt: ISODateTime | null } | null> {
  try {
    const response = await call(fetcher, `/api/share/${encodeURIComponent(id)}/status`, { headers: { 'x-revoke-token': revokeToken } });
    if (!response.ok) return null;
    const body = status.safeParse(await response.json().catch(() => null));
    return body.success && body.data.tracked ? { openedAt: body.data.openedAt } : null;
  } catch {
    return null;
  }
}

export async function revokeLink(id: string, revokeToken: string, fetcher: Fetcher): Promise<void> {
  const response = await call(fetcher, `/api/share/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'x-revoke-token': revokeToken },
  });
  // 404: the server no longer has it, so there is nothing left to revoke.
  if (response.ok || response.status === 404) return;
  if (response.status === 503) throw new ServiceError('not_configured', MESSAGES.notConfigured);
  const body = (await response.json().catch(() => null)) as { reason?: unknown } | null;
  if (body?.reason === 'store_refused') throw new ServiceError('network', MESSAGES.storeRefused);
  throw errorFor(response, 'sharing');
}
