// Converting the records between readable and encrypted, in batches that can stop at any point and
// carry on later. Runs with the database's write lock held, so no other tab writes meanwhile.
//
// For each batch:
//   1. The new form of each row is made (sealed, or opened) with no transaction open.
//   2. It is stored in vaultStaging, beside the row it will replace.
//   3. It is read back and checked against the row as it is now: the same fields and values, or the
//      same file type and bytes. A row that does not match stops the conversion; the row itself is
//      left as it was.
//   4. Only then, in one transaction, the row is replaced and its staged copy removed.
// A conversion that stopped after step 2 checks its staged copies again before going on. A row that
// is already in the new form is skipped, so carrying on never converts a row twice.
import type { CareVaultDbV2, StagedRow, TableNameV2 } from '../db/schema';
import { TABLE_NAMES_V2 } from '../db/schema';
import { vaultChanged, withWriteLock } from '../db/repos';
import type { IndexableType } from 'dexie';
import type { RecordsKeys } from './keys';
import { isSealed, lockedError, openRow, sealRow, TABLE_SPECS } from './sealing';

export type Direction = 'encrypt' | 'decrypt';

export interface ConvertOptions {
  /** Rows per batch; files go five at a time. */
  batchSize?: number;
  onProgress?: (done: number, total: number) => void;
  /** Checked between batches: true stops the conversion there (tests, and the tab closing). */
  shouldStop?: () => boolean;
  /** Tests only: called after a batch is staged, before it is checked. Throwing stops there. */
  onStaged?: () => Promise<void> | void;
}

export class ConversionStopped extends Error {
  constructor() {
    super('The conversion stopped before the end. It carries on from here the next time.');
  }
}

export class ConversionMismatch extends Error {
  constructor(public table: string) {
    super('A record did not read back the same after it was converted, so the conversion stopped. Nothing was lost: that record is still as it was.');
  }
}

type Row = Record<string, unknown>;
const stagingKey = (table: string, key: unknown) => `${table}\u0000${JSON.stringify(key)}`;
// Files last: they are the largest, and the records are usable without them.
const ORDER: readonly TableNameV2[] = [...TABLE_NAMES_V2.filter((t) => t !== 'files'), 'files'];

async function same(table: TableNameV2, a: Row, b: Row): Promise<boolean> {
  if (TABLE_SPECS[table].file) {
    const x = a.blob as Blob;
    const y = b.blob as Blob;
    if (x.type !== y.type || x.size !== y.size) return false;
    const [p, q] = await Promise.all([x.arrayBuffer(), y.arrayBuffer()]);
    const u = new Uint8Array(p);
    const v = new Uint8Array(q);
    return u.every((byte, i) => byte === v[i]);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Rows still to convert, per table. */
async function pending(db: CareVaultDbV2, direction: Direction): Promise<Map<TableNameV2, Row[]>> {
  const out = new Map<TableNameV2, Row[]>();
  for (const table of ORDER) {
    const rows = ((await db.table(table).toArray()) as Row[]).filter((r) => isSealed(r) === (direction === 'decrypt'));
    if (rows.length) out.set(table, rows);
  }
  return out;
}

/** How many rows are not yet in the form `direction` leads to. */
export async function countPending(db: CareVaultDbV2, direction: Direction): Promise<number> {
  let n = 0;
  for (const rows of (await pending(db, direction)).values()) n += rows.length;
  return n;
}

/**
 * Converts every row to the form `direction` leads to, with `key`. Returns how many rows it
 * converted. The vault row's generation must stay `generation` throughout.
 */
export async function convertRows(db: CareVaultDbV2, keys: RecordsKeys, direction: Direction, generation: number, options: ConvertOptions = {}): Promise<number> {
  return withWriteLock(db.name, async () => {
    const sealing = { encrypted: true, keys };
    const checkGeneration = async () => {
      if (((await db.vault.get('vault'))?.generation ?? 0) !== generation) throw vaultChanged();
    };
    /** The row as it was put, whatever form it is stored in. */
    const plainOf = (table: TableNameV2, row: Row) => openRow<Row>(table, row, keys);
    const target = (table: TableNameV2, plain: Row) => (direction === 'encrypt' ? sealRow(table, plain, sealing) : Promise.resolve(plain));

    let converted = 0;
    const work = await pending(db, direction);
    const total = [...work.values()].reduce((n, rows) => n + rows.length, 0);

    /** Steps 3 and 4 for staged copies: check each against its row, then replace the row. */
    async function settle(staged: StagedRow[]) {
      const ready: { table: TableNameV2; row: Row; from: IndexableType; sk: string }[] = [];
      for (const s of staged) {
        const table = s.table as TableNameV2;
        const back = (await db.vaultStaging.get(s.sk))!;
        const from = back.from as IndexableType;
        const stored = (await db.table(table).get(from)) as Row | undefined;
        if (!stored || isSealed(stored) === (direction === 'encrypt')) {
          // Deleted since it was staged, or already converted (a stop after step 4): nothing to do.
          await db.vaultStaging.delete(s.sk);
          continue;
        }
        // A copy that cannot be opened at all counts as not the same.
        const ok = await (async () => same(table, await plainOf(table, back.sealed), await plainOf(table, stored)))().catch(() => false);
        if (!ok) {
          await db.vaultStaging.delete(s.sk);
          throw new ConversionMismatch(table);
        }
        ready.push({ table, row: back.sealed, from, sk: s.sk });
      }
      if (!ready.length) return;
      await db.transaction('rw', db.tables, async () => {
        await checkGeneration();
        for (const r of ready) {
          // Its key changes with its form (an id is blinded when sealed): the old row goes.
          await db.table(r.table).delete(r.from);
          await db.table(r.table).put(r.row);
          await db.vaultStaging.delete(r.sk);
        }
        const v = await db.vault.get('vault');
        if (v) await db.vault.put({ ...v, done: (v.done ?? 0) + ready.length, total: Math.max(v.total ?? 0, total) });
      });
      converted += ready.length;
      options.onProgress?.(converted, total);
    }

    if (!keys) throw lockedError();
    // A conversion that stopped between staging and replacing: those copies first.
    await settle(await db.vaultStaging.toArray());

    for (const [table, rows] of work) {
      const size = TABLE_SPECS[table].file ? 5 : options.batchSize ?? 50;
      for (let i = 0; i < rows.length; i += size) {
        if (options.shouldStop?.()) throw new ConversionStopped();
        const batch = rows.slice(i, i + size);
        // Step 1: the new form, made with no transaction open.
        const staged: StagedRow[] = [];
        for (const row of batch) {
          const from = TABLE_SPECS[table].key(row);
          staged.push({ sk: stagingKey(table, from), table, sealed: await target(table, await plainOf(table, row)), from });
        }
        // Step 2.
        await db.transaction('rw', db.vault, db.vaultStaging, async () => {
          await checkGeneration();
          await db.vaultStaging.bulkPut(staged);
        });
        await options.onStaged?.();
        // Steps 3 and 4.
        await settle(staged);
      }
    }
    return converted;
  });
}
