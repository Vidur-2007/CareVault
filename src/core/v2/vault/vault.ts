// What this tab knows of the vault: whether the records are encrypted, the records keys when it is
// unlocked (memory only), and the vault generation it read. The repos ask it before each read and
// write (db/repos.ts); setting up, unlocking and converting are in vault/service.ts.
import type { CareVaultDbV2, VaultRow } from '../db/schema';
import { keysFromSecret, newRecordsSecret, type RecordsKeys } from './keys';
import type { Sealing } from './sealing';

export interface Vault {
  /** The current state, read from the database the first time and after `refresh`. */
  sealing(): Promise<Sealing>;
  /** The vault row as stored, or null when there is none (never encrypted). */
  row(): Promise<VaultRow | null>;
  /** Reads the vault row again, as another tab may have changed it. Keeps the keys if the generation is the same. */
  refresh(): Promise<Sealing>;
  /** Puts the records keys in memory (unlocked). */
  setKeys(keys: RecordsKeys): void;
  /** Drops the records keys from memory (locked). */
  forget(): void;
  /** Tells this browser's other tabs: the vault changed (they read it again), or lock now. */
  announce(message: 'changed' | 'locked'): void;
  /** Called when another tab announced something. */
  onChange(listener: () => void): () => void;
}

declare global {
  // Set by src/test/setup.ts when the tests run with every row sealed (npm run test:encrypted).
  var __carevaultSealAll: boolean | undefined;
}

// Tests only: one set of keys per database name, as every tab of a browser shares the database.
const testKeys = new Map<string, Promise<RecordsKeys>>();

export function createVault(db: CareVaultDbV2): Vault {
  let state: Sealing | null = null;
  let keys: RecordsKeys | null = null;
  const listeners = new Set<() => void>();
  // Other tabs of this browser: a change of the vault makes them read it again; a lock locks them.
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`carevault-vault:${db.name}`) : null;
  (channel as unknown as { unref?: () => void } | null)?.unref?.();
  if (channel) {
    channel.onmessage = (event: MessageEvent) => {
      if (event.data === 'locked') {
        keys = null;
        if (state) state = { ...state, keys: null };
      } else state = null;
      for (const l of [...listeners]) l();
    };
  }

  async function load(): Promise<Sealing> {
    const row = (await db.vault.get('vault')) ?? null;
    if (!row && globalThis.__carevaultSealAll) {
      // Tests only: every row sealed with keys of this database's own, already unlocked.
      if (!testKeys.has(db.name)) testKeys.set(db.name, keysFromSecret(newRecordsSecret()));
      state = { encrypted: true, needsKey: true, keys: await testKeys.get(db.name)!, generation: 0 };
      return state;
    }
    const generation = row?.generation ?? 0;
    if (state && state.generation !== generation) keys = null;
    const encrypted = !!row && (row.state === 'on' || row.state === 'encrypting');
    const needsKey = !!row && row.state !== 'off';
    if (!needsKey) keys = null;
    state = { encrypted, needsKey, keys: needsKey ? keys : null, generation };
    return state;
  }

  return {
    sealing: async () => state ?? load(),
    row: async () => (await db.vault.get('vault')) ?? null,
    refresh: load,
    setKeys(k) {
      keys = k;
      if (state) state = { ...state, keys: state.needsKey ? k : null };
    },
    forget() {
      keys = null;
      if (state) state = { ...state, keys: null };
    },
    announce(message) {
      channel?.postMessage(message);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
