// How a row is stored when the records are encrypted. The whole row is sealed in `_s`. Beside it
// stay only the fields IndexedDB finds rows by (the row's id, and the ids it links to), each as its
// HMAC (keys.ts blindValue), so equal ids still match but no id, name or link can be read. A file
// keeps its blinded id only. With encryption off, rows are stored as they are.
//
// One exception, readable: a share link's server id, revoke token and expiry (`link`), so erasing
// the device without the passphrase can still turn its links off. The token can only delete the
// link; the key that opens it is in the link itself, sealed with the rest of the row.
import type { IndexableType } from 'dexie';
import { ServiceError } from '../../../contract/types';
import type { TableNameV2 } from '../db/schema';
import { blindValue, openFile, openJson, placeOf, sealFile, sealJson, type RecordsKeys } from './keys';

export interface TableSpec {
  /** The fields IndexedDB finds rows by: the key's fields and the indexed ones. Blinded when sealed. */
  plain: readonly string[];
  /** The row's primary key, from its fields (plain or blinded alike). */
  key: (row: Record<string, unknown>) => IndexableType;
  /** A file: `{ id, blob }`, sealed as bytes. */
  file?: true;
}

const byId = (row: Record<string, unknown>) => row.id as IndexableType;
const spec = (...plain: string[]): TableSpec => ({ plain: ['id', ...plain], key: byId });

export const TABLE_SPECS: Record<TableNameV2, TableSpec> = {
  profiles: spec(),
  prescribers: spec('profileId'),
  documents: spec('profileId'),
  files: { plain: ['id'], key: byId, file: true },
  prescriptionLines: spec('documentId'),
  fieldEvidence: spec('profileId', 'documentId'),
  routine: spec('profileId'),
  routineEvents: spec('profileId', 'medicineId'),
  healthEntries: spec('profileId'),
  proposals: spec('profileId', 'documentId'),
  snapshots: spec('profileId'),
  visits: spec('profileId'),
  shares: spec('profileId'),
  gmailImports: {
    plain: ['profileId', 'messageId', 'attachmentId', 'documentId'],
    key: (r) => [r.profileId, r.messageId, r.attachmentId] as IndexableType,
  },
  settings: { plain: ['key'], key: (r) => r.key as IndexableType },
  labResults: spec('profileId', 'documentId'),
  doseLogs: spec('profileId', 'medicineId'),
  supplies: spec('profileId'),
};

/** The field holding a sealed row. */
export const SEALED = '_s';

// ArrayBuffer.isView, not instanceof: the bytes may come back from IndexedDB in another realm.
export const isSealed = (row: unknown): boolean =>
  typeof row === 'object' && row !== null && ArrayBuffer.isView((row as Record<string, unknown>)[SEALED]);

const bytesOf = (v: unknown) => {
  const view = v as ArrayBufferView;
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
};

/**
 * What a tab knows of the records keys.
 * - `encrypted`: new rows are sealed (encryption on, or being turned on).
 * - `needsKey`: some rows may be sealed (anything but off), so the keys are needed to read them.
 * - `keys`: the records keys when this tab is unlocked, else null.
 */
export interface Sealing {
  encrypted: boolean;
  needsKey: boolean;
  keys: RecordsKeys | null;
  /** The vault's generation this tab last read; a write made with another is refused. */
  generation: number;
}

export const lockedError = () =>
  new ServiceError('records_locked', 'CareVault is locked. Unlock it with the passphrase to see the records.');

/** A key value as stored sealed: null stays null (IndexedDB does not index it), an array part by part. */
export async function blindKey(keys: RecordsKeys, value: unknown): Promise<unknown> {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return Promise.all(value.map((v) => blindKey(keys, v)));
  return blindValue(keys.hmac, value);
}

/** The share link fields kept readable (see above). */
export interface ReadableLink {
  id: string;
  revokeToken: string;
  expiresAt: string;
}

/** The row as it is stored. */
export async function sealRow(table: TableNameV2, row: Record<string, unknown>, sealing: Pick<Sealing, 'encrypted' | 'keys'>): Promise<Record<string, unknown>> {
  if (!sealing.encrypted) return row;
  const keys = sealing.keys;
  if (!keys) throw lockedError();
  const s = TABLE_SPECS[table];
  const out: Record<string, unknown> = {};
  for (const field of s.plain) if (row[field] !== undefined) out[field] = await blindKey(keys, row[field]);
  if (table === 'shares') out.link = { id: row.id, revokeToken: row.revokeToken, expiresAt: row.expiresAt };
  const place = placeOf(table, s.key(out));
  out[SEALED] = s.file ? await sealFile(keys.aes, place, row.id as string, row.blob as Blob) : await sealJson(keys.aes, place, row);
  return out;
}

/** The row as it was put; a readable row (encryption off, or not converted yet) as it is. */
export async function openRow<T>(table: TableNameV2, stored: Record<string, unknown>, keys: RecordsKeys | null): Promise<T> {
  if (!isSealed(stored)) return stored as T;
  if (!keys) throw lockedError();
  const s = TABLE_SPECS[table];
  const place = placeOf(table, s.key(stored));
  if (s.file) return (await openFile(keys.aes, place, bytesOf(stored[SEALED]))) as T;
  return openJson<T>(keys.aes, place, bytesOf(stored[SEALED]));
}
