// Turning encryption on and off, unlocking, the recovery code and the passphrase (contract
// services.vault). The records key is in this tab's memory only while unlocked (vault.ts).
//
// Turning on: `begin` makes the key, wraps it with the passphrase and a new recovery code, and
// marks the vault 'encrypting' (from then on every new row is sealed, and tabs that had not seen it
// cannot write); `convert` then seals the readable rows in batches (convert.ts). Turning off is the
// same the other way. A conversion that stopped carries on with `convert` after unlocking.
import { ServiceError, type VaultStatus } from '../../../contract/types';
import type { ChangeNotifier } from '../../db/events';
import { withWriteLock } from '../db/repos';
import type { CareVaultDbV2, VaultRow } from '../db/schema';
import { convertRows, countPending, type ConvertOptions } from './convert';
import {
  fromB64, keysFromSecret, newRecordsSecret, newRecoveryCode, openBytes, placeOf, sealBytes, toB64,
  unwrapWithPassphrase, unwrapWithRecoveryCode, VAULT_ITERATIONS, VAULT_PASSPHRASE_MIN, wrapWithPassphrase, wrapWithRecoveryCode,
  type RecordsKeys,
} from './keys';
import { lockedError } from './sealing';
import type { Vault } from './vault';


export interface VaultServiceOptions {
  /** PBKDF2 rounds for the passphrase. Lower only in tests. */
  iterations?: number;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function passphraseProblemFor(passphrase: string): string | null {
  return passphrase.trim().length < VAULT_PASSPHRASE_MIN ? `Use at least ${VAULT_PASSPHRASE_MIN} characters.` : null;
}

export function createVaultService(db: CareVaultDbV2, vault: Vault, notifier: ChangeNotifier, options: VaultServiceOptions = {}) {
  const iterations = options.iterations ?? VAULT_ITERATIONS;
  const row = () => vault.row();
  const keysNow = async () => (await vault.sealing()).keys;
  /** The keys made from an opened secret; the secret's bytes are overwritten. */
  const keysOf = async (secret: Uint8Array) => {
    try {
      return await keysFromSecret(secret);
    } finally {
      secret.fill(0);
    }
  };
  /** Runs `fn` with the secret, then overwrites it. */
  async function withSecret<T>(secret: Uint8Array, fn: (secret: Uint8Array) => Promise<T>): Promise<T> {
    try {
      return await fn(secret);
    } finally {
      secret.fill(0);
    }
  }

  /** Writes the vault row under the write lock, checking no other tab changed it first. */
  async function writeRow(expectGeneration: number, next: VaultRow) {
    await withWriteLock(db.name, () =>
      db.transaction('rw', db.vault, async () => {
        const now = await db.vault.get('vault');
        if ((now?.generation ?? 0) !== expectGeneration) throw new ServiceError('stale', 'CareVault changed in another tab. Open it again and try once more.');
        await db.vault.put(next);
      }),
    );
    await vault.refresh();
    vault.announce('changed');
  }

  function wrongPassphrase(): ServiceError {
    return new ServiceError('bad_passphrase', 'That passphrase is not right.');
  }

  /** Seals any row stored readable while the records are encrypted (an old tab wrote it). */
  async function sweep(keys: RecordsKeys) {
    const r = await row();
    if (r?.state !== 'on') return;
    if ((await countPending(db, 'encrypt')) === 0) return;
    await convertRows(db, keys, 'encrypt', r.generation);
  }

  const service = {
    async status(): Promise<VaultStatus> {
      const r = await row();
      const state = r?.state ?? 'off';
      const unlocked = state === 'off' || !!(await keysNow());
      const left = state === 'encrypting' ? await countPending(db, 'encrypt') : state === 'decrypting' ? await countPending(db, 'decrypt') : 0;
      return { state, unlocked, left };
    },

    /** Starts encrypting: returns the recovery code, to show once. Nothing is converted yet. */
    async begin(passphrase: string): Promise<{ recoveryCode: string }> {
      const problem = passphraseProblemFor(passphrase);
      if (problem) throw new ServiceError('bad_passphrase', problem);
      const r = await row();
      if (r && r.state !== 'off') throw new ServiceError('stale', 'The records are already encrypted, or being converted.');
      const recoveryCode = newRecoveryCode();
      const { next, keys } = await withSecret(newRecordsSecret(), async (secret) => ({
        next: {
          id: 'vault', v: 1, state: 'encrypting', generation: (r?.generation ?? 0) + 1,
          passphrase: await wrapWithPassphrase(secret, passphrase, iterations),
          recovery: await wrapWithRecoveryCode(secret, recoveryCode),
          done: 0, total: await countPending(db, 'encrypt'),
        } satisfies VaultRow,
        keys: await keysFromSecret(secret),
      }));
      await writeRow(r?.generation ?? 0, next);
      vault.setKeys(keys);
      notifier.notify();
      return { recoveryCode };
    },

    /** Carries on (or starts) the conversion the vault is in; nothing to do when there is none. */
    async convert(opts: ConvertOptions = {}): Promise<void> {
      const r = await row();
      if (!r || (r.state !== 'encrypting' && r.state !== 'decrypting')) return;
      const keys = await keysNow();
      if (!keys) throw lockedError();
      const direction = r.state === 'encrypting' ? 'encrypt' : 'decrypt';
      await convertRows(db, keys, direction, r.generation, opts);
      // Every row is in its new form.
      const now = (await row())!;
      if (direction === 'encrypt') await writeRow(now.generation, { ...now, state: 'on', done: undefined, total: undefined });
      else {
        // The generation keeps growing: a tab that saw an earlier state must not match.
        await writeRow(now.generation, { id: 'vault', v: 1, state: 'off', generation: now.generation + 1, passphrase: null, recovery: null });
        vault.forget();
      }
      notifier.notify();
    },

    /** Puts the records key in memory. False when the passphrase is wrong. */
    async unlock(passphrase: string): Promise<boolean> {
      const r = await row();
      if (!r?.passphrase) return true;
      const secret = await unwrapWithPassphrase(r.passphrase, passphrase);
      if (!secret) return false;
      const keys = await keysOf(secret);
      await vault.refresh();
      vault.setKeys(keys);
      await sweep(keys);
      notifier.notify();
      return true;
    },

    /** With the recovery code: unlocks and sets a new passphrase. False when the code is wrong. */
    async recover(code: string, newPassphrase: string): Promise<boolean> {
      const problem = passphraseProblemFor(newPassphrase);
      if (problem) throw new ServiceError('bad_passphrase', problem);
      const r = await row();
      if (!r?.recovery) return false;
      const secret = await unwrapWithRecoveryCode(r.recovery, code);
      if (!secret) return false;
      const passphrase = await withSecret(secret, (s) => wrapWithPassphrase(s, newPassphrase, iterations));
      await writeRow(r.generation, { ...r, passphrase });
      return service.unlock(newPassphrase);
    },

    /** A new passphrase, given the current one. The records are not converted again. */
    async changePassphrase(current: string, next: string): Promise<void> {
      const problem = passphraseProblemFor(next);
      if (problem) throw new ServiceError('bad_passphrase', problem);
      const r = await row();
      if (!r?.passphrase) throw new ServiceError('stale', 'The records are not encrypted.');
      const secret = await unwrapWithPassphrase(r.passphrase, current);
      if (!secret) throw wrongPassphrase();
      const passphrase = await withSecret(secret, (s) => wrapWithPassphrase(s, next, iterations));
      await writeRow(r.generation, { ...r, passphrase });
    },

    /** A new recovery code, given the passphrase; the old code stops working. */
    async newRecoveryCode(passphrase: string): Promise<string> {
      const r = await row();
      if (!r?.passphrase) throw new ServiceError('stale', 'The records are not encrypted.');
      const secret = await unwrapWithPassphrase(r.passphrase, passphrase);
      if (!secret) throw wrongPassphrase();
      const recoveryCode = newRecoveryCode();
      const recovery = await withSecret(secret, (s) => wrapWithRecoveryCode(s, recoveryCode));
      await writeRow(r.generation, { ...r, recovery });
      return recoveryCode;
    },

    /** Starts turning encryption off, given the passphrase; `convert` does the rest. */
    async turnOff(passphrase: string): Promise<void> {
      const r = await row();
      if (!r?.passphrase || r.state === 'off') return;
      const secret = await unwrapWithPassphrase(r.passphrase, passphrase);
      if (!secret) throw wrongPassphrase();
      const keys = await keysOf(secret);
      await writeRow(r.generation, { ...r, state: 'decrypting', generation: r.generation + 1, done: 0, total: await countPending(db, 'decrypt') });
      vault.setKeys(keys);
      notifier.notify();
    },

    /** Drops the records key from this tab's memory. */
    /** Drops the records keys from memory, here and in this browser's other tabs. */
    async lock(): Promise<void> {
      vault.forget();
      vault.announce('locked');
      notifier.notify();
    },

    /** Seals a short text kept outside the database (readings, notes), when encrypted; else returns it as it is. */
    async sealText(place: string, text: string): Promise<string> {
      const s = await vault.sealing();
      if (!s.encrypted) return text;
      if (!s.keys) throw lockedError();
      return `cv1:${toB64(await sealBytes(s.keys.aes, placeOf('local', place), enc.encode(text)))}`;
    },

    /** Opens what sealText made; a text that was never sealed is returned as it is. */
    async openText(place: string, stored: string): Promise<string> {
      if (!stored.startsWith('cv1:')) return stored;
      const keys = await keysNow();
      if (!keys) throw lockedError();
      return dec.decode(await openBytes(keys.aes, placeOf('local', place), fromB64(stored.slice(4))));
    },

    /** Empties every table, the vault too, with no key needed: erasing a locked device. */
    async eraseEverything(): Promise<void> {
      await withWriteLock(db.name, () => db.transaction('rw', db.tables, async () => {
        await Promise.all(db.tables.map((t) => t.clear()));
      }));
      vault.forget();
      await vault.refresh();
      vault.announce('changed');
      notifier.notify();
    },
  };
  return service;
}

export type VaultService = ReturnType<typeof createVaultService>;
