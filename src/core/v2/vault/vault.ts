// What this tab knows of the vault: whether the records are encrypted, the records key when it is
// unlocked (memory only), and the vault generation it read. The repos ask it before each read and
// write (db/repos.ts); setting up, unlocking and converting are in vault/service.ts.
import type { CareVaultDbV2, VaultRow } from '../db/schema';
import { newRecordsKey } from './keys';
import type { Sealing } from './sealing';

export interface Vault {
  /** The current state, read from the database the first time and after `refresh`. */
  sealing(): Promise<Sealing>;
  /** The vault row as stored, or null when there is none (never encrypted). */
  row(): Promise<VaultRow | null>;
  /** Reads the vault row again, as another tab may have changed it. Keeps the key if the generation is the same. */
  refresh(): Promise<Sealing>;
  /** Puts the records key in memory (unlocked). */
  setKey(key: CryptoKey): void;
  /** Drops the records key from memory (locked). */
  forget(): void;
}

declare global {
  // Set by src/test/setup.ts when the tests run with every row sealed (npm run test:encrypted).
  var __carevaultSealAll: boolean | undefined;
}

// Tests only: one key per database name, as every tab of a browser shares the same database.
const testKeys = new Map<string, Promise<CryptoKey>>();

export function createVault(db: CareVaultDbV2): Vault {
  let state: Sealing | null = null;
  let key: CryptoKey | null = null;

  async function load(): Promise<Sealing> {
    const row = (await db.vault.get('vault')) ?? null;
    if (!row && globalThis.__carevaultSealAll) {
      // Tests only: every row sealed with a key of this database's own, already unlocked.
      if (!testKeys.has(db.name)) testKeys.set(db.name, newRecordsKey());
      state = { encrypted: true, key: await testKeys.get(db.name)!, generation: 0 };
      return state;
    }
    const generation = row?.generation ?? 0;
    if (state && state.generation !== generation) key = null;
    const encrypted = !!row && row.state !== 'off';
    state = { encrypted, key: encrypted ? key : null, generation };
    return state;
  }

  return {
    sealing: async () => state ?? load(),
    row: async () => (await db.vault.get('vault')) ?? null,
    refresh: load,
    setKey(k) {
      key = k;
      if (state) state = { ...state, key: state.encrypted ? k : null };
    },
    forget() {
      key = null;
      if (state) state = { ...state, key: null };
    },
  };
}
