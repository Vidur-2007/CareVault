// @vitest-environment node
// Encrypting the records (vault/): the passphrase, the recovery code, a conversion stopped part
// way, two tabs, an old backup restored, and a scan of the raw database for the sample's names.
// Node's Blob survives IndexedDB's structured clone; jsdom's does not.
import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { IDS, SAMPLE_TODAY } from '../../../contract/fixtures/sampleCase';
import type { ServiceError } from '../../../contract/types';
import { createChangeNotifier } from '../../db/events';
import { createRealServicesV2 } from '../createRealServicesV2';
import { createReposV2, type ReposV2 } from '../db/repos';
import { CareVaultDbV2, TABLE_NAMES_V2 } from '../db/schema';
import { loadSampleProfiles } from '../db/seed';
import { ConversionMismatch, ConversionStopped, countPending } from './convert';
import { isSealed } from './sealing';
import { createVaultService } from './service';
import { createVault } from './vault';

const PASS = 'a sentence to remember';
const FAST = 1000;
const fs = (globalThis as unknown as { process: { getBuiltinModule(m: string): { readFileSync(p: string): Uint8Array } } }).process.getBuiltinModule('node:fs');

// These tests turn encryption on and off themselves, so never with every row sealed beforehand.
const sealAll = globalThis.__carevaultSealAll;
beforeAll(() => {
  globalThis.__carevaultSealAll = false;
});
afterAll(() => {
  globalThis.__carevaultSealAll = sealAll;
});

let counter = 0;
const opened: CareVaultDbV2[] = [];
afterEach(async () => {
  for (const db of opened.splice(0)) {
    db.close();
    await db.delete();
  }
});

/** A tab: its own vault (the key in its memory), repos and vault service, over a shared database. */
function tab(name: string) {
  const db = new CareVaultDbV2(name);
  opened.push(db);
  const notifier = createChangeNotifier();
  const vault = createVault(db);
  const repos = createReposV2(db, notifier, { vault });
  const service = createVaultService(db, vault, notifier, { iterations: FAST });
  return { db, repos, service };
}
const newName = () => `carevault-vault-${(counter += 1)}`;
const pdf = (text: string) => new Blob([`%PDF-1.4 ${text}`], { type: 'application/pdf' });

/** Everything stored, as text: strings as they are, bytes as Latin-1, files read out. */
async function rawText(db: CareVaultDbV2): Promise<string> {
  const parts: string[] = [];
  const walk = async (v: unknown): Promise<void> => {
    if (typeof v === 'string') parts.push(v);
    else if (ArrayBuffer.isView(v)) parts.push(Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('latin1'));
    else if (v instanceof Blob) parts.push(Buffer.from(await v.arrayBuffer()).toString('latin1'));
    else if (Array.isArray(v)) for (const x of v) await walk(x);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
      parts.push(k);
      await walk(x);
    }
  };
  for (const table of db.tables) for (const row of await table.toArray()) await walk(row);
  return parts.join('\n');
}
const NAMES = /ramesh|amlodipine|sulfa/i;

/** The sample family and a file whose text names Ramesh, his amlodipine and his sulfa allergy. */
async function withSample(repos: ReposV2) {
  await loadSampleProfiles(repos, SAMPLE_TODAY);
  await repos.files.put(IDS.documents.raoLatest, pdf('Ramesh Iyer. Tab Amlodipine 5 mg. Allergy: Sulfa drugs.'));
}

async function fileText(repos: ReposV2) {
  return (await repos.files.get(IDS.documents.raoLatest))!.text();
}

describe('turning encryption on', () => {
  it('seals every row and file: the raw database has no "Ramesh", "Amlodipine" or "Sulfa"', async () => {
    const t = tab(newName());
    await withSample(t.repos);
    const before = await t.repos.snapshot();
    expect(await rawText(t.db)).toMatch(NAMES);

    const { recoveryCode } = await t.service.begin(PASS);
    expect(recoveryCode).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
    await t.service.convert();

    expect(await t.service.status()).toEqual({ state: 'on', unlocked: true, left: 0 });
    const raw = await rawText(t.db);
    expect(raw).not.toMatch(NAMES);
    expect(raw).not.toContain(PASS);
    expect(raw).not.toContain(recoveryCode);
    for (const name of TABLE_NAMES_V2) for (const row of await t.db.table(name).toArray()) expect(isSealed(row), name).toBe(true);
    expect(await t.db.vaultStaging.count()).toBe(0);
    // Nothing lost: every row and file reads back as it was.
    const after = await t.repos.snapshot();
    for (const name of TABLE_NAMES_V2) if (name !== 'files') expect(after[name], name).toEqual(before[name]);
    expect(await fileText(t.repos)).toContain('Amlodipine');
  });

  it('asks for 12 characters', async () => {
    const t = tab(newName());
    await expect(t.service.begin('too short')).rejects.toMatchObject({ code: 'bad_passphrase' });
    expect((await t.service.status()).state).toBe('off');
  });
});

describe('the passphrase and the recovery code', () => {
  async function encrypted() {
    const name = newName();
    const t = tab(name);
    await withSample(t.repos);
    const { recoveryCode } = await t.service.begin(PASS);
    await t.service.convert();
    return { name, t, recoveryCode };
  }

  it('a wrong passphrase opens nothing; the right one does', async () => {
    const { name } = await encrypted();
    // A new tab: no key in its memory.
    const b = tab(name);
    expect(await b.service.status()).toMatchObject({ state: 'on', unlocked: false });
    await expect(b.repos.profiles.all()).rejects.toMatchObject({ code: 'records_locked' });
    await expect(b.repos.settings.set('x', 1)).rejects.toMatchObject({ code: 'records_locked' });
    expect(await b.service.unlock('a sentence to forget')).toBe(false);
    expect(await b.service.unlock(PASS.toUpperCase())).toBe(false);
    await expect(b.repos.profiles.all()).rejects.toMatchObject({ code: 'records_locked' });
    expect(await b.service.unlock(PASS)).toBe(true);
    expect((await b.repos.profiles.all()).map((p) => p.name).sort()).toEqual(['Lakshmi Iyer', 'Ramesh Iyer']);
  });

  it('locking drops the key from memory', async () => {
    const { t } = await encrypted();
    await t.service.lock();
    expect(await t.service.status()).toMatchObject({ unlocked: false });
    await expect(t.repos.routine.byProfile(IDS.ramesh)).rejects.toMatchObject({ code: 'records_locked' });
  });

  it('the recovery code sets a new passphrase; a wrong code does nothing', async () => {
    const { name, recoveryCode } = await encrypted();
    const b = tab(name);
    expect(await b.service.recover('0000-0000-0000-0000-0000-0000-0000-0000', 'a brand new sentence')).toBe(false);
    expect(await b.service.recover('not a code', 'a brand new sentence')).toBe(false);
    await expect(b.service.recover(recoveryCode, 'short')).rejects.toMatchObject({ code: 'bad_passphrase' });
    expect(await b.service.recover(recoveryCode.toLowerCase(), 'a brand new sentence')).toBe(true);
    expect(await fileText(b.repos)).toContain('Amlodipine');
    // The forgotten passphrase no longer opens; the new one does, and so does the code still.
    const c = tab(name);
    expect(await c.service.unlock(PASS)).toBe(false);
    expect(await c.service.unlock('a brand new sentence')).toBe(true);
    const d = tab(name);
    expect(await d.service.recover(recoveryCode, 'a third sentence here')).toBe(true);
  });

  it('a new recovery code replaces the old one; changing the passphrase needs the current one', async () => {
    const { name, t, recoveryCode } = await encrypted();
    await expect(t.service.newRecoveryCode('wrong passphrase here')).rejects.toMatchObject({ code: 'bad_passphrase' });
    const fresh = await t.service.newRecoveryCode(PASS);
    expect(fresh).not.toBe(recoveryCode);
    expect(await tab(name).service.recover(recoveryCode, 'a brand new sentence')).toBe(false);
    await expect(t.service.changePassphrase('wrong passphrase here', 'another long sentence')).rejects.toMatchObject({ code: 'bad_passphrase' });
    await t.service.changePassphrase(PASS, 'another long sentence');
    expect(await tab(name).service.unlock(PASS)).toBe(false);
    expect(await tab(name).service.unlock('another long sentence')).toBe(true);
    expect(await tab(name).service.recover(fresh, 'a brand new sentence')).toBe(true);
  });
});

describe('a conversion stopped part way', () => {
  it('carries on in a new tab after unlocking, converts each row once, and loses nothing', async () => {
    const name = newName();
    const a = tab(name);
    await withSample(a.repos);
    const before = await a.repos.snapshot();
    const total = await countPending(a.db, 'encrypt');
    await a.service.begin(PASS);
    let batches = 0;
    await expect(a.service.convert({ batchSize: 5, shouldStop: () => (batches += 1) > 3 })).rejects.toBeInstanceOf(ConversionStopped);
    const left = (await a.service.status()).left;
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(total);
    // Part sealed, part readable: the records still read the same.
    expect(await fileText(a.repos)).toContain('Amlodipine');
    expect((await a.repos.snapshot()).routine).toEqual(before.routine);

    // The tab closes. Another one opens: locked, then unlocked, and carries on.
    const b = tab(name);
    expect(await b.service.status()).toMatchObject({ state: 'encrypting', unlocked: false });
    await expect(b.service.convert()).rejects.toMatchObject({ code: 'records_locked' });
    expect(await b.service.unlock(PASS)).toBe(true);
    await b.service.convert();
    expect(await b.service.status()).toEqual({ state: 'on', unlocked: true, left: 0 });
    expect(await rawText(b.db)).not.toMatch(NAMES);
    const after = await b.repos.snapshot();
    for (const t of TABLE_NAMES_V2) if (t !== 'files') expect(after[t], t).toEqual(before[t]);
    expect(await fileText(b.repos)).toContain('Amlodipine');
  });

  it('stopped after staging and before replacing: the staged copies are checked, then used', async () => {
    const name = newName();
    const a = tab(name);
    await withSample(a.repos);
    const before = await a.repos.snapshot();
    await a.service.begin(PASS);
    let staged = 0;
    await expect(a.service.convert({ batchSize: 5, onStaged: () => {
      if ((staged += 1) === 2) throw new Error('the tab closed');
    } })).rejects.toThrow('the tab closed');
    expect(await a.db.vaultStaging.count()).toBeGreaterThan(0);
    const b = tab(name);
    await b.service.unlock(PASS);
    await b.service.convert();
    expect(await b.db.vaultStaging.count()).toBe(0);
    expect((await b.repos.snapshot()).routineEvents).toEqual(before.routineEvents);
    expect(await countPending(b.db, 'encrypt')).toBe(0);
  });

  it('a copy that does not read back the same stops it, and the readable row is kept as it was', async () => {
    const name = newName();
    const a = tab(name);
    await withSample(a.repos);
    const before = await a.repos.snapshot();
    await a.service.begin(PASS);
    let damaged = false;
    await expect(a.service.convert({ batchSize: 5, onStaged: async () => {
      if (damaged) return;
      damaged = true;
      const [first] = await a.db.vaultStaging.toArray();
      const bytes = first.sealed._s as Uint8Array;
      bytes[bytes.length - 1] ^= 1;
      await a.db.vaultStaging.put(first);
    } })).rejects.toBeInstanceOf(ConversionMismatch);
    // The first table's rows are all still readable, and the same.
    expect((await a.repos.snapshot()).profiles).toEqual(before.profiles);
    for (const row of await a.db.profiles.toArray()) expect(isSealed(row)).toBe(false);
    // Tried again, it finishes.
    await a.service.convert();
    expect(await countPending(a.db, 'encrypt')).toBe(0);
    expect((await a.repos.snapshot()).profiles).toEqual(before.profiles);
  });
});

describe('two tabs', () => {
  it('a tab that has not seen the records being encrypted cannot write readable rows', async () => {
    const name = newName();
    const a = tab(name);
    const b = tab(name);
    await withSample(a.repos);
    await b.repos.settings.set('from b', 'before');
    await a.service.begin(PASS);
    // b still believes the records are readable: its write is refused, and it is locked now.
    await expect(b.repos.settings.set('from b', 'Ramesh takes Amlodipine')).rejects.toMatchObject({ code: 'records_locked' });
    await expect(b.repos.settings.set('from b', 'Ramesh takes Amlodipine')).rejects.toMatchObject({ code: 'records_locked' });
    await a.service.convert();
    expect(await rawText(a.db)).not.toMatch(NAMES);
    expect(await a.repos.settings.get('from b')).toBe('before');
  });

  it('a write in another tab during the conversion waits for it, then is sealed', async () => {
    const name = newName();
    const a = tab(name);
    await withSample(a.repos);
    await a.service.begin(PASS);
    const b = tab(name);
    expect(await b.service.unlock(PASS)).toBe(true);
    const converting = a.service.convert({ batchSize: 3 });
    const writing = b.repos.settings.set('note', 'Ramesh: sulfa allergy');
    await Promise.all([converting, writing]);
    expect(await rawText(a.db)).not.toMatch(NAMES);
    expect(await a.repos.settings.get('note')).toBe('Ramesh: sulfa allergy');
  });

  it('a readable row an old tab wrote is sealed at the next unlock', async () => {
    const name = newName();
    const a = tab(name);
    await withSample(a.repos);
    await a.service.begin(PASS);
    await a.service.convert();
    // An old version of the app knows nothing of the vault and writes as it always did.
    await a.db.settings.put({ key: 'old tab', value: 'Ramesh takes Amlodipine' });
    expect(await rawText(a.db)).toMatch(NAMES);
    const b = tab(name);
    expect(await b.service.unlock(PASS)).toBe(true);
    expect(await rawText(b.db)).not.toMatch(NAMES);
    expect(await b.repos.settings.get('old tab')).toBe('Ramesh takes Amlodipine');
  });
});

describe('turning encryption off', () => {
  it('needs the passphrase, then makes every row readable again as it was', async () => {
    const name = newName();
    const a = tab(name);
    await withSample(a.repos);
    const before = await a.repos.snapshot();
    await a.service.begin(PASS);
    await a.service.convert();
    await expect(a.service.turnOff('a wrong sentence')).rejects.toMatchObject({ code: 'bad_passphrase' });
    await a.service.turnOff(PASS);
    await a.service.convert({ batchSize: 4 });
    expect(await a.service.status()).toEqual({ state: 'off', unlocked: true, left: 0 });
    for (const t of TABLE_NAMES_V2) for (const row of await a.db.table(t).toArray()) expect(isSealed(row), t).toBe(false);
    const after = await a.repos.snapshot();
    for (const t of TABLE_NAMES_V2) if (t !== 'files') expect(after[t], t).toEqual(before[t]);
    // A tab that saw it encrypted cannot write until it reads the vault again.
    expect((await a.db.vault.get('vault'))!.generation).toBeGreaterThan(1);
  });
});

describe('through the services', () => {
  const services = (db: CareVaultDbV2) => createRealServicesV2({ db, backupIterations: FAST, vaultIterations: FAST, now: () => new Date(`${SAMPLE_TODAY}T09:00:00+05:30`) });

  it('old backups restore onto an encrypted device, sealed', async () => {
    for (const [file, passphrase] of [['v1-app-backup.cvbackup', 'old passphrase'], ['v2-app-backup.cvbackup', 'old passphrase']] as const) {
      const db = new CareVaultDbV2(newName());
      opened.push(db);
      const s = services(db);
      await s.vault.begin(PASS);
      await s.vault.convert();
      const backup = new Blob([fs.readFileSync(`src/core/v2/backup/fixtures/${file}`) as BlobPart]);
      await s.backup.import(backup, passphrase);
      expect((await s.profiles.list()).length, file).toBeGreaterThan(0);
      expect(await rawText(db), file).not.toMatch(NAMES);
      for (const t of TABLE_NAMES_V2) for (const row of await db.table(t).toArray()) expect(isSealed(row), `${file} ${t}`).toBe(true);
    }
  });

  it('a backup made while encrypted restores on a device that is not, readable', async () => {
    const db = new CareVaultDbV2(newName());
    opened.push(db);
    const s = services(db);
    await s.profiles.loadSampleProfile();
    await s.vault.begin(PASS);
    await s.vault.convert();
    const backup = await s.backup.export('a backup passphrase');
    const other = new CareVaultDbV2(newName());
    opened.push(other);
    const t = services(other);
    await t.backup.import(backup, 'a backup passphrase');
    expect((await t.profiles.list()).map((p) => p.name).sort()).toEqual(['Lakshmi Iyer', 'Ramesh Iyer']);
    expect(await rawText(other)).toMatch(/Ramesh/);
  });

  it('erasing works while locked, and the key goes with the records', async () => {
    const name = newName();
    const db = new CareVaultDbV2(name);
    opened.push(db);
    const s = services(db);
    await s.profiles.loadSampleProfile();
    await s.vault.begin(PASS);
    await s.vault.convert();
    await s.vault.lock();
    await expect(s.profiles.list()).rejects.toMatchObject({ code: 'records_locked' });
    await s.device.eraseAll({ leaveLinks: true });
    for (const table of db.tables) expect(await table.count(), table.name).toBe(0);
    expect(await s.vault.status()).toEqual({ state: 'off', unlocked: true, left: 0 });
    expect(await s.profiles.list()).toEqual([]);
  });

  it('seals the texts kept outside the database when encrypted', async () => {
    const db = new CareVaultDbV2(newName());
    opened.push(db);
    const s = services(db);
    expect(await s.vault.sealText('notes', 'Ramesh: no sulfa')).toBe('Ramesh: no sulfa');
    await s.vault.begin(PASS);
    const sealed = await s.vault.sealText('notes', 'Ramesh: no sulfa');
    expect(sealed).not.toMatch(NAMES);
    expect(await s.vault.openText('notes', sealed)).toBe('Ramesh: no sulfa');
    await expect(s.vault.openText('other', sealed)).rejects.toBeTruthy();
    await s.vault.lock();
    await expect(s.vault.openText('notes', sealed)).rejects.toMatchObject({ code: 'records_locked' } satisfies Partial<ServiceError>);
  });
});
