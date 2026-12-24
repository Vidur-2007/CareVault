// Typed read/write helpers for the v2 tables. Every read and write goes through here.
//
// When the records are encrypted (vault/), each row is sealed before it is stored and opened after
// it is read. Web Crypto is asynchronous, and an IndexedDB transaction closes while it waits, so no
// transaction is ever open while something is sealed or opened:
//
//   - A write that is not part of a batch is a batch of one.
//   - `repos.transaction(async (repos) => …)` is a batch. It takes this database's write lock (one
//     writer at a time, across every tab of this browser), runs the function, and only collects
//     the writes. Reads inside it see the database as it is, with the batch's own writes on top.
//     At the end every row is sealed, and one IndexedDB transaction stores all the writes, or none.
//     Subscribers hear once, after it is stored.
//   - Inside a batch, use the `repos` the function is given (and pass it to helpers): the outer
//     repos read without the batch's writes, and an outer write would wait for the batch's lock.
//   - That transaction first checks the vault's generation: a tab that has not seen another tab
//     lock, encrypt or decrypt the records cannot write.
//
// Inside a batch, do not wait on the network: the lock is held.
import type {
  DocumentRecord,
  DoseLog,
  FieldEvidence,
  HealthEntry,
  ID,
  ISODate,
  LabResult,
  MedicineSupply,
  PassportSnapshot,
  Prescriber,
  PrescriptionLine,
  Profile,
  RoutineEvent,
  RoutineMedicine,
  RoutineProposal,
  RoutineStatus,
  Visit,
} from '../../../contract/types';
import { cmp, type IndexableType } from 'dexie';
import { ServiceError } from '../../../contract/types';
import type { ChangeNotifier } from '../../db/events';
import { blindKey, lockedError, openRow, sealRow, TABLE_SPECS, type Sealing } from '../vault/sealing';
import { createVault, type Vault } from '../vault/vault';
import { TABLE_NAMES_V2, type CareVaultDbV2, type GmailImport, type SettingRow, type StoredFile, type StoredShareV2, type TableNameV2 } from './schema';

/** Chronological order for ISO date-times that may carry different UTC offsets. */
export function byTime<T>(pick: (row: T) => string): (a: T, b: T) => number {
  return (a, b) => Date.parse(pick(a)) - Date.parse(pick(b));
}

/** History order: by the order the changes were stored in, and by time where that was not recorded. */
export const byOrder = (a: RoutineEvent, b: RoutineEvent) =>
  (a.seq !== undefined && b.seq !== undefined ? a.seq - b.seq : a.seq !== undefined ? 1 : b.seq !== undefined ? -1 : Date.parse(a.at) - Date.parse(b.at));

export interface CrudRepo<T> {
  get(id: ID): Promise<T | undefined>;
  all(): Promise<T[]>;
  put(row: T): Promise<T>;
  bulkPut(rows: readonly T[]): Promise<void>;
  delete(id: ID): Promise<void>;
  bulkDelete(ids: readonly ID[]): Promise<void>;
}

type ProfileScoped<T> = CrudRepo<T> & { byProfile(profileId: ID): Promise<T[]> };

/** Every row of every table, as put, files included. */
export type AllRows = { [K in TableNameV2]: unknown[] };

export interface ReposV2 {
  db: CareVaultDbV2;
  /** What this tab knows of the records key. */
  vault: Vault;
  /** Runs `fn` as one atomic batch over every table; notifies subscribers once if it wrote anything. */
  transaction<T>(fn: (repos: ReposV2) => Promise<T>): Promise<T>;
  /** Every row of every table at one moment, read while no other write can run. */
  snapshot(): Promise<AllRows>;
  /** Puts rows of any table, as they are (backup import). */
  putRows(table: TableNameV2, rows: readonly unknown[]): Promise<void>;
  /** A row of any table by its key, as put. */
  getRow(table: TableNameV2, key: IndexableType): Promise<unknown>;
  /** Every row of a table, as put. */
  allRows(table: TableNameV2): Promise<unknown[]>;
  profiles: CrudRepo<Profile>;
  prescribers: ProfileScoped<Prescriber>;
  documents: ProfileScoped<DocumentRecord> & {
    /** Documents of this profile whose file has exactly this hash, from any source. */
    bySha256(profileId: ID, sha256: string): Promise<DocumentRecord[]>;
  };
  files: {
    get(documentId: ID): Promise<Blob | undefined>;
    all(): Promise<StoredFile[]>;
    put(documentId: ID, blob: Blob): Promise<void>;
    bulkPut(rows: readonly StoredFile[]): Promise<void>;
    delete(documentId: ID): Promise<void>;
  };
  prescriptionLines: CrudRepo<PrescriptionLine> & {
    /** In line order. */
    byDocument(documentId: ID): Promise<PrescriptionLine[]>;
    byDocuments(documentIds: readonly ID[]): Promise<PrescriptionLine[]>;
    deleteByDocument(documentId: ID): Promise<void>;
  };
  fieldEvidence: ProfileScoped<FieldEvidence> & {
    byDocument(documentId: ID): Promise<FieldEvidence[]>;
    deleteByDocument(documentId: ID): Promise<void>;
  };
  routine: ProfileScoped<RoutineMedicine> & {
    byStatus(profileId: ID, status: RoutineStatus): Promise<RoutineMedicine[]>;
  };
  routineEvents: CrudRepo<RoutineEvent> & {
    /** Oldest first. */
    byProfile(profileId: ID): Promise<RoutineEvent[]>;
    /** Oldest first. */
    byMedicine(medicineId: ID): Promise<RoutineEvent[]>;
  };
  healthEntries: ProfileScoped<HealthEntry>;
  doseLogs: ProfileScoped<DoseLog> & {
    /** Oldest first: by day, then by when they were recorded. */
    between(profileId: ID, from: ISODate, to: ISODate): Promise<DoseLog[]>;
    byMedicine(medicineId: ID): Promise<DoseLog[]>;
  };
  supplies: ProfileScoped<MedicineSupply>;
  labResults: ProfileScoped<LabResult> & {
    byDocument(documentId: ID): Promise<LabResult[]>;
    deleteByDocument(documentId: ID): Promise<void>;
  };
  proposals: ProfileScoped<RoutineProposal> & {
    byDocument(documentId: ID): Promise<RoutineProposal[]>;
  };
  snapshots: CrudRepo<PassportSnapshot> & {
    /** Newest revision first. */
    byProfile(profileId: ID): Promise<PassportSnapshot[]>;
  };
  visits: CrudRepo<Visit> & {
    /** Earliest first. */
    byProfile(profileId: ID): Promise<Visit[]>;
  };
  shares: ProfileScoped<StoredShareV2> & {
    /** v1 links whose owner cannot be proven. */
    unowned(): Promise<StoredShareV2[]>;
  };
  gmailImports: {
    get(profileId: ID, messageId: string, attachmentId: string): Promise<GmailImport | undefined>;
    byProfile(profileId: ID): Promise<GmailImport[]>;
    all(): Promise<GmailImport[]>;
    put(row: GmailImport): Promise<void>;
    delete(row: Pick<GmailImport, 'profileId' | 'messageId' | 'attachmentId'>): Promise<void>;
    byDocument(documentId: ID): Promise<GmailImport[]>;
    bulkPut(rows: readonly GmailImport[]): Promise<void>;
  };
  settings: {
    get<V>(key: string): Promise<V | undefined>;
    all(): Promise<SettingRow[]>;
    set(key: string, value: unknown): Promise<void>;
    bulkPut(rows: readonly SettingRow[]): Promise<void>;
    delete(key: string): Promise<void>;
  };
  /** The per-profile routine revision. Increases with every routine write. */
  routineRevision: {
    get(profileId: ID): Promise<number>;
    /** Increments and returns the new revision. Call it inside the batch that writes the routine. */
    bump(profileId: ID): Promise<number>;
  };
  /** Deletes every row that belongs to a profile, with its files, in one batch. */
  clearProfile(profileId: ID): Promise<void>;
  /** Empties every table in one batch. Used by backup import. */
  clearAll(): Promise<void>;
}

export const revisionKey = (profileId: ID) => `routineRevision:${profileId}`;

// ---------------------------------------------------------------------------------------------
// The write lock: one writer at a time for a database, across the tabs of this browser (Web Locks).
// Where there are no Web Locks (tests, old browsers), one writer at a time in this page.

const pageLocks = new Map<string, Promise<void>>();

export async function withWriteLock<T>(dbName: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks?.request) return locks.request(`carevault-write:${dbName}`, { mode: 'exclusive' }, fn) as Promise<T>;
  const before = pageLocks.get(dbName) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => { release = resolve; });
  const chain = before.then(() => mine);
  pageLocks.set(dbName, chain);
  await before;
  try {
    return await fn();
  } finally {
    release();
    if (pageLocks.get(dbName) === chain) pageLocks.delete(dbName);
  }
}

export const vaultChanged = () =>
  new ServiceError('records_locked', 'CareVault was locked, encrypted or changed in another tab. Open it again to carry on.');

// ---------------------------------------------------------------------------------------------

type Row = Record<string, unknown>;
type Op =
  | { t: 'put'; table: TableNameV2; row: Row }
  | { t: 'del'; table: TableNameV2; key: IndexableType }
  | { t: 'delWhere'; table: TableNameV2; field: string; values: readonly IndexableType[] }
  | { t: 'clear'; table: TableNameV2 };

const keyText = (key: unknown) => JSON.stringify(key);
const keyOf = (table: TableNameV2, row: Row) => keyText(TABLE_SPECS[table].key(row));
// Rows are copied when put and when handed out, as IndexedDB itself does. A file row is copied
// shallowly: a Blob cannot change, and a test page's Blob cannot be cloned.
const copy = (table: TableNameV2, row: Row): Row => (TABLE_SPECS[table].file ? { ...row } : structuredClone(row));

/** How a batch, or the database itself, is read and written. */
interface Source {
  get(table: TableNameV2, key: IndexableType): Promise<Row | undefined>;
  all(table: TableNameV2): Promise<Row[]>;
  /** Rows whose `field` is one of `values`. */
  where(table: TableNameV2, field: string, values: readonly unknown[]): Promise<Row[]>;
  write(ops: Op[]): Promise<void>;
  /** Runs `fn` in a batch: this one when it is one, else a new one. */
  batch<T>(fn: (src: Source, repos: ReposV2) => Promise<T>): Promise<T>;
}

/** The batch's own writes on top of rows read from the database. */
function overlay(table: TableNameV2, rows: Row[], ops: readonly Op[], match: (row: Row) => boolean): Row[] {
  const byKey = new Map(rows.map((r) => [keyOf(table, r), r]));
  for (const op of ops) {
    if (op.table !== table) continue;
    if (op.t === 'put') {
      const k = keyOf(table, op.row);
      if (match(op.row)) byKey.set(k, op.row);
      else byKey.delete(k);
    } else if (op.t === 'del') byKey.delete(keyText(op.key));
    else if (op.t === 'delWhere') {
      for (const [k, r] of byKey) if (op.values.includes(r[op.field] as IndexableType)) byKey.delete(k);
    } else byKey.clear();
  }
  return [...byKey.values()].map((r) => copy(table, r));
}

export interface ReposOptions {
  /** Defaults to a vault read from this database. */
  vault?: Vault;
}

export function createReposV2(db: CareVaultDbV2, notifier: ChangeNotifier, options: ReposOptions = {}): ReposV2 {
  const vault = options.vault ?? createVault(db);
  /**
   * Rows as they were put, in the order of their own keys (as IndexedDB keeps readable rows; a
   * sealed row's stored key is blinded, which orders nothing). Refused while locked: a locked tab
   * reads nothing, rather than only the rows that happen to be readable.
   */
  const open = async (table: TableNameV2, rows: Row[]) => {
    const { keys, needsKey } = await vault.sealing();
    if (needsKey && !keys) throw lockedError();
    const out = await Promise.all(rows.map((r) => openRow<Row>(table, r, keys)));
    const key = TABLE_SPECS[table].key;
    return needsKey ? out.sort((a, b) => cmp(key(a), key(b))) : out;
  };
  const assertOpen = async () => {
    const { keys, needsKey } = await vault.sealing();
    if (needsKey && !keys) throw lockedError();
  };
  /**
   * The forms a key or indexed value may be stored in: as it is (a readable row), and blinded (a
   * sealed row) when this tab has the keys. During a conversion, and when an old tab wrote, both
   * forms can be in the same table.
   */
  const forms = async (values: readonly unknown[]): Promise<IndexableType[]> => {
    const plain = values.filter((v) => v !== null && v !== undefined) as IndexableType[];
    const { keys } = await vault.sealing();
    if (!keys) return plain;
    return [...plain, ...((await Promise.all(plain.map((v) => blindKey(keys, v)))) as IndexableType[])];
  };

  // Reading the database as stored.
  const stored = {
    async get(table: TableNameV2, key: IndexableType) {
      await assertOpen();
      for (const form of await forms([key])) {
        const row = (await db.table(table).get(form)) as Row | undefined;
        if (row !== undefined) return (await open(table, [row]))[0];
      }
      return undefined;
    },
    async all(table: TableNameV2) {
      return open(table, (await db.table(table).toArray()) as Row[]);
    },
    async where(table: TableNameV2, field: string, values: readonly unknown[]) {
      await assertOpen();
      const t = db.table(table);
      // Only ids are indexed; anything else is filtered once opened.
      const keys = t.schema.idxByName[field] ? await forms(values) : null;
      const rows = keys
        ? (keys.length ? ((await t.where(field).anyOf(keys).toArray()) as Row[]) : [])
        : ((await t.toArray()) as Row[]);
      return (await open(table, rows)).filter((r) => values.includes(r[field]));
    },
  };

  /** Seals the writes, then stores them in one transaction. */
  async function commit(ops: readonly Op[], sealing: Sealing) {
    type Ready =
      | { t: 'put'; table: TableNameV2; row: Row; other: IndexableType | null }
      | { t: 'del'; table: TableNameV2; keys: IndexableType[] }
      | { t: 'delWhere'; table: TableNameV2; field: string; values: IndexableType[] }
      | { t: 'clear'; table: TableNameV2 };
    const ready: Ready[] = [];
    for (const op of ops) {
      if (op.t === 'put') {
        const row = await sealRow(op.table, op.row, sealing);
        // The row's other form goes, so a row is never stored twice.
        const plainKey = TABLE_SPECS[op.table].key(op.row);
        const other = sealing.encrypted ? plainKey : sealing.keys ? ((await blindKey(sealing.keys, plainKey)) as IndexableType) : null;
        ready.push({ t: 'put', table: op.table, row, other });
      } else if (op.t === 'del') ready.push({ t: 'del', table: op.table, keys: await forms([op.key]) });
      else if (op.t === 'delWhere') ready.push({ t: 'delWhere', table: op.table, field: op.field, values: await forms(op.values) });
      else ready.push(op);
    }
    await db.transaction('rw', db.tables, async () => {
      const row = await db.vault.get('vault');
      if ((row?.generation ?? 0) !== sealing.generation) throw vaultChanged();
      for (const op of ready) {
        const t = db.table(op.table);
        if (op.t === 'put') {
          if (op.other !== null) await t.delete(op.other);
          await t.put(op.row);
        } else if (op.t === 'del') await t.bulkDelete(op.keys);
        else if (op.t === 'clear') await t.clear();
        else {
          if (!t.schema.idxByName[op.field]) throw new Error(`Cannot delete ${op.table} by ${op.field}: it is not indexed.`);
          if (op.values.length) await t.where(op.field).anyOf(op.values).delete();
        }
      }
    });
  }

  /** Runs a batch under the write lock; subscribers hear after the lock is let go. */
  async function runBatch<T>(fn: (src: Source, repos: ReposV2) => Promise<T>): Promise<T> {
    let wrote = false;
    const result = await withWriteLock(db.name, async () => {
      const sealing = await vault.sealing();
      if (sealing.needsKey && !sealing.keys) {
        // Locked here, or encrypted by another tab: read the vault again before refusing.
        const now = await vault.refresh();
        if (now.needsKey && !now.keys) throw lockedError();
      }
      const ops: Op[] = [];
      const { source, repos } = inBatch(ops);
      const value = await fn(source, repos);
      if (ops.length) {
        try {
          await commit(ops, await vault.sealing());
        } catch (error) {
          // Refused as the vault changed: this tab reads it again, so it locks or seals from now on.
          if (error instanceof ServiceError && error.code === 'records_locked') await vault.refresh();
          throw error;
        }
        wrote = true;
      }
      return value;
    });
    if (wrote) notifier.notify();
    return result;
  }

  function inBatch(ops: Op[]): { source: Source; repos: ReposV2 } {
    const source: Source = {
      async get(table, key) {
        const row = await stored.get(table, key);
        const k = keyText(key);
        return overlay(table, row ? [row] : [], ops, (r) => keyOf(table, r) === k)[0];
      },
      async all(table) {
        return overlay(table, await stored.all(table), ops, () => true);
      },
      async where(table, field, values) {
        return overlay(table, await stored.where(table, field, values), ops, (r) => values.includes(r[field]));
      },
      async write(more) {
        ops.push(...more);
      },
      batch: (fn) => fn(source, repos),
    };
    const repos = build(source);
    return { source, repos };
  }

  const outer: Source = {
    get: stored.get,
    all: stored.all,
    where: stored.where,
    write: (ops) => runBatch((src) => src.write(ops)),
    batch: (fn) => runBatch(fn),
  };

  function build(src: Source): ReposV2 {
    const put = (table: TableNameV2, row: unknown): Op => ({ t: 'put', table, row: copy(table, row as Row) });
    const del = (table: TableNameV2, key: IndexableType): Op => ({ t: 'del', table, key });

    function crud<T extends { id: ID }>(table: TableNameV2): CrudRepo<T> {
      return {
        get: async (id) => (await src.get(table, id)) as T | undefined,
        all: async () => (await src.all(table)) as T[],
        put: async (row) => {
          await src.write([put(table, row)]);
          return row;
        },
        bulkPut: (rows) => src.write(rows.map((r) => put(table, r))),
        delete: (id) => src.write([del(table, id)]),
        bulkDelete: (ids) => src.write(ids.map((id) => del(table, id))),
      };
    }
    const where = async <T,>(table: TableNameV2, field: string, value: unknown) => (await src.where(table, field, [value])) as T[];
    function scoped<T extends { id: ID; profileId: ID | null }>(table: TableNameV2): ProfileScoped<T> {
      return { ...crud<T>(table), byProfile: (profileId) => where<T>(table, 'profileId', profileId) };
    }
    const settingsGet = async <V,>(key: string) => ((await src.get('settings', key)) as SettingRow | undefined)?.value as V | undefined;

    const repos: ReposV2 = {
      db,
      vault,
      transaction: (fn) => src.batch((_src, repos) => fn(repos)),
      snapshot: () =>
        withWriteLock(db.name, async () => {
          const out = {} as AllRows;
          for (const name of TABLE_NAMES_V2) out[name] = await stored.all(name);
          return out;
        }),
      putRows: (table, rows) => src.write(rows.map((r) => put(table, r))),
      getRow: (table, key) => src.get(table, key),
      allRows: (table) => src.all(table),

      profiles: crud('profiles'),
      prescribers: scoped('prescribers'),

      documents: {
        ...scoped<DocumentRecord>('documents'),
        bySha256: async (profileId, sha256) => (await where<DocumentRecord>('documents', 'profileId', profileId)).filter((d) => d.sha256 === sha256),
      },

      files: {
        get: async (documentId) => ((await src.get('files', documentId)) as StoredFile | undefined)?.blob,
        all: async () => (await src.all('files')) as unknown as StoredFile[],
        put: (documentId, blob) => src.write([put('files', { id: documentId, blob })]),
        bulkPut: (rows) => src.write(rows.map((r) => put('files', r))),
        delete: (documentId) => src.write([del('files', documentId)]),
      },

      prescriptionLines: {
        ...crud<PrescriptionLine>('prescriptionLines'),
        byDocument: async (documentId) =>
          (await where<PrescriptionLine>('prescriptionLines', 'documentId', documentId)).sort((a, b) => a.lineIndex - b.lineIndex),
        byDocuments: async (documentIds) => (await src.where('prescriptionLines', 'documentId', documentIds)) as unknown as PrescriptionLine[],
        deleteByDocument: (documentId) => src.write([{ t: 'delWhere', table: 'prescriptionLines', field: 'documentId', values: [documentId] }]),
      },

      fieldEvidence: {
        ...scoped<FieldEvidence>('fieldEvidence'),
        byDocument: (documentId) => where<FieldEvidence>('fieldEvidence', 'documentId', documentId),
        deleteByDocument: (documentId) => src.write([{ t: 'delWhere', table: 'fieldEvidence', field: 'documentId', values: [documentId] }]),
      },

      routine: {
        ...scoped<RoutineMedicine>('routine'),
        byStatus: async (profileId, status) => (await where<RoutineMedicine>('routine', 'profileId', profileId)).filter((m) => m.status === status),
      },

      routineEvents: {
        ...crud<RoutineEvent>('routineEvents'),
        byProfile: async (profileId) => (await where<RoutineEvent>('routineEvents', 'profileId', profileId)).sort(byOrder),
        byMedicine: async (medicineId) => (await where<RoutineEvent>('routineEvents', 'medicineId', medicineId)).sort(byOrder),
      },

      healthEntries: scoped('healthEntries'),
      doseLogs: {
        ...scoped<DoseLog>('doseLogs'),
        between: async (profileId, from, to) =>
          (await where<DoseLog>('doseLogs', 'profileId', profileId)).filter((l) => l.day >= from && l.day <= to)
            .sort((a, b) => a.day.localeCompare(b.day) || a.recordedAt.localeCompare(b.recordedAt) || a.id.localeCompare(b.id)),
        byMedicine: (medicineId) => where<DoseLog>('doseLogs', 'medicineId', medicineId),
      },
      supplies: scoped('supplies'),
      labResults: {
        ...scoped<LabResult>('labResults'),
        byDocument: (documentId) => where<LabResult>('labResults', 'documentId', documentId),
        deleteByDocument: (documentId) => src.write([{ t: 'delWhere', table: 'labResults', field: 'documentId', values: [documentId] }]),
      },

      proposals: {
        ...scoped<RoutineProposal>('proposals'),
        byDocument: (documentId) => where<RoutineProposal>('proposals', 'documentId', documentId),
      },

      snapshots: {
        ...crud<PassportSnapshot>('snapshots'),
        byProfile: async (profileId) => (await where<PassportSnapshot>('snapshots', 'profileId', profileId)).sort((a, b) => b.revision - a.revision),
      },

      visits: {
        ...crud<Visit>('visits'),
        byProfile: async (profileId) => (await where<Visit>('visits', 'profileId', profileId)).sort(byTime((v) => v.at)),
      },

      shares: {
        ...scoped<StoredShareV2>('shares'),
        // IndexedDB does not index null, so unowned links are found by filtering.
        unowned: async () => ((await src.all('shares')) as unknown as StoredShareV2[]).filter((s) => s.profileId === null),
      },

      gmailImports: {
        get: async (profileId, messageId, attachmentId) => (await src.get('gmailImports', [profileId, messageId, attachmentId])) as GmailImport | undefined,
        byProfile: (profileId) => where<GmailImport>('gmailImports', 'profileId', profileId),
        all: async () => (await src.all('gmailImports')) as unknown as GmailImport[],
        byDocument: (documentId) => where<GmailImport>('gmailImports', 'documentId', documentId),
        delete: (row) => src.write([del('gmailImports', [row.profileId, row.messageId, row.attachmentId])]),
        put: (row) => src.write([put('gmailImports', row)]),
        bulkPut: (rows) => src.write(rows.map((r) => put('gmailImports', r))),
      },

      settings: {
        get: settingsGet,
        all: async () => (await src.all('settings')) as unknown as SettingRow[],
        set: (key, value) => src.write([put('settings', { key, value })]),
        bulkPut: (rows) => src.write(rows.map((r) => put('settings', r))),
        delete: (key) => src.write([del('settings', key)]),
      },

      routineRevision: {
        get: async (profileId) => (await settingsGet<number>(revisionKey(profileId))) ?? 0,
        bump: (profileId) =>
          src.batch(async (_src, r) => {
            const next = ((await r.settings.get<number>(revisionKey(profileId))) ?? 0) + 1;
            await r.settings.set(revisionKey(profileId), next);
            return next;
          }),
      },

      clearProfile: (profileId) =>
        src.batch(async (b) => {
          const documentIds = ((await b.where('documents', 'profileId', [profileId])) as unknown as DocumentRecord[]).map((d) => d.id);
          const ops: Op[] = [
            ...documentIds.map((id) => del('files', id)),
            { t: 'delWhere', table: 'prescriptionLines', field: 'documentId', values: documentIds },
          ];
          // Every other table with a profileId, including any added later.
          for (const name of TABLE_NAMES_V2) {
            if (name !== 'profiles' && TABLE_SPECS[name].plain.includes('profileId')) ops.push({ t: 'delWhere', table: name, field: 'profileId', values: [profileId] });
          }
          ops.push(del('settings', revisionKey(profileId)), del('profiles', profileId));
          await b.write(ops);
        }),

      clearAll: () => src.write(TABLE_NAMES_V2.map((table): Op => ({ t: 'clear', table }))),
    };
    return repos;
  }

  return build(outer);
}
