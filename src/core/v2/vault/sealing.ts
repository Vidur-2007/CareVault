// How a row is stored when the records are encrypted: only what IndexedDB needs to find it stays
// readable (its id, and the ids it links to), and the whole row is sealed in `_s`. A file keeps its
// id only. With encryption off, rows are stored as they are.
//
// Also readable: a share link's revoke token and expiry, so erasing the device without the
// passphrase can still turn its links off. The token can only delete a link; it opens nothing.
import type { IndexableType } from 'dexie';
import { ServiceError } from '../../../contract/types';
import type { TableNameV2 } from '../db/schema';
import { openFile, openJson, placeOf, sealFile, sealJson } from './keys';

export interface TableSpec {
  /** Fields stored readable, besides the sealed copy of the whole row. */
  plain: readonly string[];
  /** The row's primary key. */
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
  shares: spec('profileId', 'revokeToken', 'expiresAt'),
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
 * What a tab knows of the records key. `key` is null when the records are stored readable
 * (`encrypted` false), or when they are encrypted and this tab is locked.
 */
export interface Sealing {
  encrypted: boolean;
  key: CryptoKey | null;
  /** The vault's generation this tab last read; a write made with another is refused. */
  generation: number;
}

export const lockedError = () =>
  new ServiceError('records_locked', 'CareVault is locked. Unlock it with the passphrase to see the records.');

/** The row as it is stored. */
export async function sealRow(table: TableNameV2, row: Record<string, unknown>, sealing: Sealing): Promise<Record<string, unknown>> {
  if (!sealing.encrypted) return row;
  if (!sealing.key) throw lockedError();
  const s = TABLE_SPECS[table];
  const key = s.key(row);
  const place = placeOf(table, key);
  const out: Record<string, unknown> = {};
  for (const field of s.plain) if (row[field] !== undefined) out[field] = row[field];
  out[SEALED] = s.file ? await sealFile(sealing.key, place, row.blob as Blob) : await sealJson(sealing.key, place, row);
  return out;
}

/** The row as it was put; a readable row (encryption off, or not converted yet) as it is. */
export async function openRow<T>(table: TableNameV2, stored: Record<string, unknown>, key: CryptoKey | null): Promise<T> {
  if (!isSealed(stored)) return stored as T;
  if (!key) throw lockedError();
  const s = TABLE_SPECS[table];
  const place = placeOf(table, s.key(stored));
  if (s.file) return { id: stored.id, blob: await openFile(key, place, bytesOf(stored[SEALED])) } as T;
  return openJson<T>(key, place, bytesOf(stored[SEALED]));
}
