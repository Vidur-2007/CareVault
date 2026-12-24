// Tests only: a table's rows as they were put, sealed or not (npm run test:encrypted). Tests that
// look at what is stored use this rather than Dexie's own get and toArray.
import type { IndexableType } from 'dexie';
import { createChangeNotifier } from '../../db/events';
import { openRow } from '../vault/sealing';
import { createReposV2 } from './repos';
import { createVault } from '../vault/vault';
import type { CareVaultDbV2, TableNameV2 } from './schema';

// Rows of any table, loosely typed as Dexie's own are in these tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRow = any;

export interface OpenedTable {
  get(key: IndexableType): Promise<AnyRow>;
  toArray(): Promise<AnyRow[]>;
}

export function opened(db: CareVaultDbV2): Record<TableNameV2, OpenedTable> {
  const vault = createVault(db);
  const open = async (table: TableNameV2, row: unknown) => (row === undefined ? undefined : openRow(table, row as Record<string, unknown>, (await vault.sealing()).key));
  return new Proxy({} as Record<TableNameV2, OpenedTable>, {
    get: (_target, table: TableNameV2) => ({
      get: async (key: IndexableType) => open(table, await db.table(table).get(key)),
      toArray: async () => Promise.all((await db.table(table).toArray()).map((r) => open(table, r))),
    }),
  });
}

/** Changes some fields of a stored row, as Dexie's update does, sealing it again when encrypted. */
export async function patch(db: CareVaultDbV2, table: TableNameV2, key: IndexableType, changes: Record<string, unknown>): Promise<void> {
  const row = await opened(db)[table].get(key);
  if (row === undefined) return;
  await createReposV2(db, createChangeNotifier()).putRows(table, [{ ...row, ...changes }]);
}

/** The first stored row (in key order) whose `field` is `value`, or the first row when no field is given. */
export async function firstRow(db: CareVaultDbV2, table: TableNameV2, field?: string, value?: unknown): Promise<AnyRow> {
  const rows = await opened(db)[table].toArray();
  return field ? rows.find((r) => r[field] === value) : rows[0];
}
