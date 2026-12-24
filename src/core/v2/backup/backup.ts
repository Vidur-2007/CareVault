// Encrypted backup, v2: every v2 table and every stored file in one passphrase-protected blob.
//
// Layout (unchanged from v1): one line of JSON (the header), a newline, then the AES-GCM
// ciphertext. The key comes from the passphrase with PBKDF2-HMAC-SHA256. From version 3 the
// header line is the ciphertext's associated data, so it cannot be changed without the file
// failing to decrypt; its payload is the same as version 2's.
//
// Import reads versions 1, 2 and 3. A version 1 payload is brought to v2 with the
// same migrateV1 the database upgrade uses. Nothing on the device changes unless the whole
// backup decrypts, has the expected shape and every reference in it resolves; the
// replacement is then one transaction.
import { z } from 'zod';
import { BACKUP_PASSPHRASE_MIN, BACKUP_PASSPHRASE_TOO_SHORT, ServiceError, type BackupRestored, type DeviceExtras, type ID } from '../../../contract/types';
import { fromBase64Url, toBase64Url } from '../../share/crypto';
import { migrateV1, type V1Tables } from '../db/migrate';
import type { ReposV2 } from '../db/repos';
import { READING_RULES, reevaluate, type StoredReadings } from '../rules/reevaluate';
import { dropStaleLinks, findBrokenReference, findWrongShape } from './shape';
import { restoredType } from '../../../contract/fileType';
import { BACKUP_TOO_LARGE, MAX_BACKUP_BYTES } from '../../../contract/review';
import { TABLE_NAMES_V2, type StoredFile, type TableNameV2 } from '../db/schema';

export const BACKUP_FORMAT = 'carevault-backup';
export const BACKUP_VERSION = 3;
// OWASP Password Storage Cheat Sheet: PBKDF2-HMAC-SHA256, 600,000 iterations.
export const PBKDF2_ITERATIONS = 600_000;
/**
 * The most rounds a backup may ask for. Every version of the app has written PBKDF2_ITERATIONS;
 * up to twice that is allowed, so a later version may raise them. A crafted header can then make a
 * restore take at most about twice as long as an ordinary one, not freeze the tab for a minute.
 */
export const MAX_PBKDF2_ITERATIONS = 2 * PBKDF2_ITERATIONS;
export const BACKUP_MIME_TYPE = 'application/vnd.carevault.backup';

/** Settings key: when the last backup file was made. */
export const LAST_BACKUP_KEY = 'lastBackupAt';

const headerSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  kdf: z.literal('PBKDF2-HMAC-SHA256'),
  iterations: z.number().int().positive(),
  salt: z.string().min(16),
  iv: z.string().min(16),
});
type Header = z.infer<typeof headerSchema>;

const row = z.record(z.string(), z.unknown());
const fileSchema = z.object({ id: z.string().min(1), type: z.string(), data: z.string() });

/** The v1 payload, exactly as the v1 exporter wrote it. */
const payloadV1Schema = z.object({
  exportedAt: z.string(),
  tables: z.object({
    profiles: z.array(row),
    prescribers: z.array(row),
    medicines: z.array(row),
    events: z.array(row),
    documents: z.array(row),
    prescriptionLines: z.array(row),
    reviewItems: z.array(row),
    visits: z.array(row),
    shares: z.array(row),
    settings: z.array(z.object({ key: z.string(), value: z.unknown() })),
  }),
  files: z.array(fileSchema),
});

type DataTable = Exclude<TableNameV2, 'files'>;
const DATA_TABLES = TABLE_NAMES_V2.filter((name): name is DataTable => name !== 'files');

const LATER_TABLES: readonly string[] = ['labResults', 'doseLogs', 'supplies'];

const payloadV2Schema = z.object({
  exportedAt: z.string(),
  /** The version of the reading rules its values were last looked at with. */
  readingRules: z.number().int().default(1),
  // A table added after the backup format (lab results) is simply empty in an older backup;
  // every other table must be there.
  tables: z.object(Object.fromEntries(DATA_TABLES.map((name) => [name, LATER_TABLES.includes(name) ? z.array(row).default([]) : z.array(row)])) as unknown as Record<DataTable, z.ZodArray<typeof row>>),
  files: z.array(fileSchema),
  /** What the features keep in the browser outside the records (readings, handover notes). Absent in older backups. */
  extras: z.record(z.string(), z.record(z.string(), z.string())).optional(),
});

type Rows = Record<string, unknown>[];
type DataTables = Record<DataTable, Rows>;

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export interface BackupOptions {
  /**
   * Lower only in tests: key derivation at full strength takes about a second. A restore accepts
   * a backup with exactly this many rounds, as well as the ordinary ones.
   */
  iterations?: number;
  now?: () => Date;
  /** Ids for the 'migrated' events made when a v1 backup is restored. */
  newId?: () => ID;
  /** The reading rules recorded in the file. Lower only in tests, to stand for an older backup. */
  readingRules?: number;
  /** The features' own data kept in this browser (DeviceExtras), saved in the file with the records. */
  extras?: DeviceExtras;
}

export async function exportBackupV2(repos: ReposV2, passphrase: string, options: BackupOptions = {}): Promise<Blob> {
  if (!passphrase) throw new ServiceError('unknown', 'Please enter a passphrase for the backup.');
  // New backups only: a restore takes any passphrase, so a backup made with a shorter one still opens.
  if (passphrase.length < BACKUP_PASSPHRASE_MIN) throw new ServiceError('bad_passphrase', BACKUP_PASSPHRASE_TOO_SHORT);
  return sealBackupV2(repos, passphrase, options);
}

/**
 * The backup file itself, with no rule on the passphrase: as the app wrote it before the minimum
 * (BACKUP_PASSPHRASE_MIN). For tests that stand for such a backup; the app calls exportBackupV2.
 */
export async function sealBackupV2(repos: ReposV2, passphrase: string, options: BackupOptions = {}): Promise<Blob> {

  // One read transaction over every table, so the copy is consistent. Blobs are turned into
  // bytes afterwards: awaiting a Blob inside the transaction would end it early.
  const { tables, storedFiles } = await repos.db.transaction('r', repos.db.tables, async () => {
    const read: Partial<DataTables> = {};
    for (const name of DATA_TABLES) read[name] = (await repos.db.table(name).toArray()) as Rows;
    return { tables: read as DataTables, storedFiles: (await repos.db.files.toArray()) as StoredFile[] };
  });
  const files = await Promise.all(
    storedFiles.map(async (file) => ({ id: file.id, type: file.blob.type, data: toBase64Url(await file.blob.arrayBuffer()) })),
  );
  const payload = { exportedAt: (options.now ?? (() => new Date()))().toISOString(), readingRules: options.readingRules ?? READING_RULES, tables, files, extras: options.extras ?? {} };

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iterations = options.iterations ?? PBKDF2_ITERATIONS;
  const key = await deriveKey(passphrase, salt, iterations);

  const header: Header = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kdf: 'PBKDF2-HMAC-SHA256',
    iterations,
    salt: toBase64Url(salt),
    iv: toBase64Url(iv),
  };
  const headerLine = new TextEncoder().encode(JSON.stringify(header));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: headerLine }, key, new TextEncoder().encode(JSON.stringify(payload)));
  return new Blob([headerLine, '\n', ciphertext], { type: BACKUP_MIME_TYPE });
}

/** The header line is a few hundred bytes; anything longer is not one. */
const HEADER_MAX_BYTES = 2048;

const notABackup = () => new ServiceError('unsupported_file', 'This file is not a CareVault backup.');
const unreadable = (why: string) => new ServiceError('unsupported_file', `This backup could not be read: ${why}`);

/** Brings a decrypted payload of any version to v2 tables. */
export function payloadToV2(version: 1 | 2 | 3, payload: unknown, options: BackupOptions = {}): { tables: DataTables; files: z.infer<typeof fileSchema>[]; exportedAt: string; readingRules: number; extras: DeviceExtras | null } {
  if (version !== 1) {
    const parsed = payloadV2Schema.safeParse(payload);
    if (!parsed.success) throw unreadable('its contents are not complete.');
    const tables = parsed.data.tables as DataTables;
    // Lab results saved before qualifiers ('>8') were recorded have none: an ordinary value.
    tables.labResults = tables.labResults.map((r) => ({ ...r, qualifier: r.qualifier ?? null }));
    return { tables, files: parsed.data.files, exportedAt: parsed.data.exportedAt, readingRules: parsed.data.readingRules, extras: parsed.data.extras ?? null };
  }
  const parsed = payloadV1Schema.safeParse(payload);
  if (!parsed.success) throw unreadable('its contents are not complete.');
  const migrated = migrateV1(parsed.data.tables as unknown as V1Tables, {
    now: (options.now ?? (() => new Date()))().toISOString(),
    newId: options.newId ?? (() => crypto.randomUUID()),
  });
  const empty = Object.fromEntries(DATA_TABLES.map((name) => [name, []])) as unknown as DataTables;
  return {
    tables: { ...empty, ...(migrated as unknown as Partial<DataTables>) },
    files: parsed.data.files,
    exportedAt: parsed.data.exportedAt,
    readingRules: 1,
    extras: null,
  };
}

/**
 * Replaces everything on this device with the contents of a backup, version 1, 2 or 3.
 * Nothing changes unless the whole backup is valid; the replacement is one transaction.
 */
export async function importBackupV2(repos: ReposV2, file: Blob, passphrase: string, options: BackupOptions = {}): Promise<BackupRestored> {
  // Refused before anything is read: a file this large would exhaust the tab's memory.
  if (file.size > MAX_BACKUP_BYTES) throw new ServiceError('unsupported_file', BACKUP_TOO_LARGE);
  // The header comes from the start of the file alone, so a file that is not a backup is refused
  // without reading the rest.
  const head = new Uint8Array(await file.slice(0, HEADER_MAX_BYTES + 1).arrayBuffer());
  const newline = head.indexOf(0x0a);
  let header: Header;
  try {
    if (newline < 0 || newline > HEADER_MAX_BYTES) throw new Error('no header');
    header = headerSchema.parse(JSON.parse(new TextDecoder().decode(head.subarray(0, newline))));
  } catch {
    throw notABackup();
  }
  // Only the rounds this app writes: the key is derived before anything can be checked, so a
  // header asking for millions of rounds would hold the tab that long.
  const rounds = header.iterations;
  if (rounds !== options.iterations && (rounds < PBKDF2_ITERATIONS || rounds > MAX_PBKDF2_ITERATIONS)) throw notABackup();
  const ciphertext = await file.slice(newline + 1).arrayBuffer();

  let text: string;
  try {
    const key = await deriveKey(passphrase, fromBase64Url(header.salt), header.iterations);
    // Versions 1 and 2 were written without the header bound to the ciphertext.
    const bound = header.version >= 3 ? { additionalData: head.slice(0, newline) } : {};
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(header.iv), ...bound }, key, ciphertext);
    text = new TextDecoder().decode(plaintext);
  } catch {
    // AES-GCM fails the same way for a wrong passphrase and for a damaged file.
    throw new ServiceError('bad_passphrase', 'The passphrase is wrong, or the backup file is damaged.');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw unreadable('its contents are not valid.');
  }
  const restored = payloadToV2(header.version, payload, options);
  const { files } = restored;
  // Shape first: the later checks rely on it.
  const wrong = findWrongShape(restored.tables);
  if (wrong) throw unreadable(wrong);
  const tables = dropStaleLinks(restored.tables);

  const broken = findBrokenReference(tables, files.map((f) => f.id));
  if (broken) throw unreadable(broken);

  // Values read by an earlier version are looked at again, exactly as when the app is updated.
  if (restored.readingRules < READING_RULES) {
    const changed = reevaluate(tables as unknown as StoredReadings);
    for (const name of ['documents', 'fieldEvidence', 'prescriptionLines'] as const) {
      const byId = new Map(changed[name].map((r) => [r.id, r as unknown as Record<string, unknown>]));
      tables[name] = tables[name].map((r) => byId.get(r.id as string) ?? r);
    }
  }
  // The device now holds exactly what was saved then.
  tables.settings = [...tables.settings.filter((s) => s.key !== LAST_BACKUP_KEY), { key: LAST_BACKUP_KEY, value: restored.exportedAt }];

  let blobs: StoredFile[];
  try {
    // Typed by their bytes, not by what the file says (see restoredType).
    blobs = files.map((f) => {
      const bytes = fromBase64Url(f.data);
      return { id: f.id, blob: new Blob([bytes], { type: restoredType(bytes.buffer as ArrayBuffer) }) };
    });
  } catch {
    throw unreadable('a stored file is damaged.');
  }

  await repos.transaction(async () => {
    await repos.clearAll();
    for (const name of DATA_TABLES) await repos.db.table(name).bulkPut(tables[name]);
    await repos.files.bulkPut(blobs);
  });
  // The features' data is the UI's to put back (features/backupExtras.ts): it is kept in the browser, not here.
  return { extras: restored.extras };
}
