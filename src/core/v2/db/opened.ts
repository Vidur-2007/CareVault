// Tests only: a table's rows as they were put, sealed or not (npm run test:encrypted). Tests that
// look at what is stored use this rather than Dexie's own get and toArray, which see sealed rows
// under blinded keys.
import type { IndexableType } from 'dexie';
import { createChangeNotifier } from '../../db/events';
import { createReposV2 } from './repos';
import type { CareVaultDbV2, TableNameV2 } from './schema';

// Rows of any table, loosely typed as Dexie's own are in these tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRow = any;

export interface OpenedTable {
  get(key: IndexableType): Promise<AnyRow>;
  toArray(): Promise<AnyRow[]>;
  /** Rows whose field is this value. */
  where(field: string, value: unknown): Promise<AnyRow[]>;
}

export function opened(db: CareVaultDbV2): Record<TableNameV2, OpenedTable> {
  const repos = createReposV2(db, createChangeNotifier());
  return new Proxy({} as Record<TableNameV2, OpenedTable>, {
    get: (_target, table: TableNameV2) => ({
      get: (key: IndexableType) => repos.getRow(table, key),
      toArray: () => repos.allRows(table),
      where: async (field: string, value: unknown) => ((await repos.allRows(table)) as AnyRow[]).filter((r) => r[field] === value),
    }),
  });
}

/** Changes some fields of a stored row, as Dexie's update does, sealing it again when encrypted. */
export async function patch(db: CareVaultDbV2, table: TableNameV2, key: IndexableType, changes: Record<string, unknown>): Promise<void> {
  const row = await opened(db)[table].get(key);
  if (row === undefined) return;
  await createReposV2(db, createChangeNotifier()).putRows(table, [{ ...row, ...changes }]);
}

/** Puts rows as Dexie's bulkPut does, sealed when encrypted. */
export async function putRows(db: CareVaultDbV2, table: TableNameV2, rows: readonly unknown[]): Promise<void> {
  await createReposV2(db, createChangeNotifier()).putRows(table, rows);
}

/** The first stored row (in key order) whose `field` is `value`, or the first row when no field is given. */
export async function firstRow(db: CareVaultDbV2, table: TableNameV2, field?: string, value?: unknown): Promise<AnyRow> {
  const rows = await opened(db)[table].toArray();
  return field ? rows.find((r: AnyRow) => r[field] === value) : rows[0];
}

/** Deletes a row as Dexie's delete does, whichever form it is stored in. */
export async function removeRow(db: CareVaultDbV2, table: TableNameV2, key: IndexableType): Promise<void> {
  const repos = createReposV2(db, createChangeNotifier());
  await repos.transaction(async (r) => {
    // Through the generic rows: every table's repo has its own delete, but not every one by a key.
    if (table === 'settings') await r.settings.delete(key as string);
    else if (table === 'files') await r.files.delete(key as string);
    else throw new Error(`removeRow: ${table} is not needed yet.`);
  });
}
