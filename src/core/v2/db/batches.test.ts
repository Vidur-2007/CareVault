// @vitest-environment node
// The batch layer (db/repos.ts): writes collected, sealed with no IndexedDB transaction open, then
// stored in one transaction; one writer at a time across tabs; a tab with an old vault cannot write.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IDS, SAMPLE_TODAY, sampleCase } from '../../../contract/fixtures/sampleCase';
import { createChangeNotifier } from '../../db/events';
import { keysFromSecret, newRecordsSecret, type RecordsKeys } from '../vault/keys';
import { isSealed } from '../vault/sealing';
import { createVault } from '../vault/vault';
import { createReposV2, withWriteLock } from './repos';
import { CareVaultDbV2 } from './schema';
import { loadSampleProfiles } from './seed';

let counter = 0;
const dbs: CareVaultDbV2[] = [];
function freshDb() {
  const db = new CareVaultDbV2(`carevault-batches-${(counter += 1)}`);
  dbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of dbs.splice(0)) {
    db.close();
    await db.delete();
  }
});

/** A database whose vault says the records are encrypted, and a tab that has the key. */
async function encryptedTab(db: CareVaultDbV2, keys: RecordsKeys) {
  await db.vault.put({ id: 'vault', v: 1, state: 'on', generation: 1, passphrase: null, recovery: null });
  const vault = createVault(db);
  vault.setKeys(keys);
  return createReposV2(db, createChangeNotifier(), { vault });
}

describe('a batch', () => {
  it('reads its own writes, deletes included, before they are stored', async () => {
    const db = freshDb();
    const repos = createReposV2(db, createChangeNotifier());
    await loadSampleProfiles(repos, SAMPLE_TODAY);
    const med = sampleCase.routine.find((m) => m.profileId === IDS.ramesh)!;
    const seen = await repos.transaction(async (repos) => {
      await repos.routine.put({ ...med, status: 'stopped' });
      await repos.healthEntries.delete(IDS.health.sulfaAllergy);
      await repos.routineRevision.bump(IDS.ramesh);
      return {
        status: (await repos.routine.get(med.id))!.status,
        byStatus: (await repos.routine.byStatus(IDS.ramesh, 'stopped')).some((m) => m.id === med.id),
        allergy: await repos.healthEntries.get(IDS.health.sulfaAllergy),
        inList: (await repos.healthEntries.byProfile(IDS.ramesh)).some((h) => h.id === IDS.health.sulfaAllergy),
        revision: await repos.routineRevision.get(IDS.ramesh),
        // Not stored yet: the outer repos still read the database as it was.
        outside: (await createReposV2(db, createChangeNotifier()).routine.get(med.id))!.status,
      };
    });
    expect(seen).toEqual({ status: 'stopped', byStatus: true, allergy: undefined, inList: false, revision: 1, outside: med.status });
    expect((await repos.routine.get(med.id))!.status).toBe('stopped');
  });

  it('may wait on Web Crypto: nothing is stored until the end, then all of it', async () => {
    const db = freshDb();
    const repos = await encryptedTab(db, await keysFromSecret(newRecordsSecret()));
    await loadSampleProfiles(repos, SAMPLE_TODAY);
    await repos.transaction(async (repos) => {
      await repos.settings.set('one', 1);
      await crypto.subtle.digest('SHA-256', new Uint8Array(1024));
      await new Promise((resolve) => setTimeout(resolve, 20));
      await repos.settings.set('two', 2);
    });
    expect(await repos.settings.get('one')).toBe(1);
    expect(await repos.settings.get('two')).toBe(2);
    // Every row stored sealed: no readable field but the ids.
    for (const row of await db.routine.toArray()) {
      expect(isSealed(row)).toBe(true);
      expect(Object.keys(row).sort()).toEqual(['_s', 'id', 'profileId']);
    }
  });
});

describe('two tabs', () => {
  it('write one at a time: two read-then-write batches at once lose nothing', async () => {
    const db = freshDb();
    const a = createReposV2(db, createChangeNotifier());
    const b = createReposV2(new CareVaultDbV2(db.name), createChangeNotifier());
    await loadSampleProfiles(a, SAMPLE_TODAY);
    const slowBump = (repos: typeof a) => repos.transaction(async (r) => {
      const now = await r.routineRevision.get(IDS.ramesh);
      await new Promise((resolve) => setTimeout(resolve, 10));
      await r.settings.set(`routineRevision:${IDS.ramesh}`, now + 1);
    });
    await Promise.all([slowBump(a), slowBump(b), slowBump(a), slowBump(b)]);
    expect(await a.routineRevision.get(IDS.ramesh)).toBe(4);
  });

  it('a tab that has not seen the records encrypted in another tab cannot write readable rows', async () => {
    const db = freshDb();
    const old = createReposV2(db, createChangeNotifier());
    await loadSampleProfiles(old, SAMPLE_TODAY);
    expect(await old.settings.get('x')).toBeUndefined();
    // Another tab encrypts: the vault's generation moves on.
    await withWriteLock(db.name, () => db.vault.put({ id: 'vault', v: 1, state: 'on', generation: 1, passphrase: null, recovery: null }));
    await expect(old.settings.set('x', 'readable')).rejects.toMatchObject({ code: 'records_locked' });
    expect(await db.settings.get('x')).toBeUndefined();
    // Having read the vault again, it is locked: it writes nothing until unlocked.
    await expect(old.settings.set('x', 'readable')).rejects.toMatchObject({ code: 'records_locked' });
  });
});
