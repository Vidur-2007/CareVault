// @vitest-environment node
// Doses and supply in the core, on a real (fake-indexeddb) database: logging, replacing, the
// checks, backups and deletion. Synthetic data only.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDS, SAMPLE_TODAY } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { ServiceError } from '../../contract/types';
import { createRealServicesV2 } from './createRealServicesV2';
import { CareVaultDbV2 } from './db/schema';

let counter = 0;
const dbs: CareVaultDbV2[] = [];
let services: CareVaultServices;
const M = IDS.medicines;

const make = () => {
  const db = new CareVaultDbV2(`doses-${(counter += 1)}`);
  dbs.push(db);
  let ms = Date.parse('2026-11-14T09:00:00+05:30');
  return createRealServicesV2({ db, now: () => new Date((ms += 1000)), backupIterations: 1000, fetch: (async () => { throw new Error('offline'); }) as typeof fetch });
};
const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: unknown) => (e instanceof ServiceError ? e.code : 'other'));

beforeEach(async () => {
  services = make();
  await services.profiles.loadSampleProfile();
});
afterEach(async () => {
  for (const db of dbs.splice(0)) { db.close(); await db.delete(); }
});

describe('the dose log', () => {
  it('logs a dose at a set time once per day: a second answer replaces the first', async () => {
    const first = await services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'after_breakfast', status: 'skipped' });
    const second = await services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'after_breakfast', status: 'late' });
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ profileId: IDS.ramesh, medicineId: M.metformin500, status: 'late' });
    await services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'after_dinner', status: 'taken' });
    const logs = await services.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY);
    expect(logs.map((l) => [l.slot, l.status])).toEqual([['after_breakfast', 'late'], ['after_dinner', 'taken']]);
  });

  it('keeps each dose taken when needed', async () => {
    await services.doses.log(M.dolo650, { day: SAMPLE_TODAY, slot: 'as_needed', status: 'taken' });
    await services.doses.log(M.dolo650, { day: SAMPLE_TODAY, slot: 'as_needed', status: 'taken' });
    expect(await services.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY)).toHaveLength(2);
  });

  it('refuses a day that has not come, a made-up time or status, and an unknown medicine', async () => {
    expect(await codeOf(services.doses.log(M.metformin500, { day: '2026-11-15', slot: 'bedtime', status: 'taken' }))).toBe('unknown');
    expect(await codeOf(services.doses.log(M.metformin500, { day: '2026-02-30', slot: 'bedtime', status: 'taken' }))).toBe('unknown');
    expect(await codeOf(services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'noon' as never, status: 'taken' }))).toBe('unknown');
    expect(await codeOf(services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'bedtime', status: 'maybe' as never }))).toBe('unknown');
    expect(await codeOf(services.doses.log('nope', { day: SAMPLE_TODAY, slot: 'bedtime', status: 'taken' }))).toBe('not_found');
  });

  it('lists only the days asked for and only this person', async () => {
    await services.doses.log(M.metformin500, { day: '2026-11-10', slot: 'after_breakfast', status: 'taken' });
    await services.doses.log(M.levothyroxine50, { day: '2026-11-10', slot: 'before_breakfast', status: 'taken' });
    expect(await services.doses.list(IDS.ramesh, '2026-11-11', SAMPLE_TODAY)).toEqual([]);
    expect((await services.doses.list(IDS.ramesh, '2026-11-01', SAMPLE_TODAY)).map((l) => l.medicineId)).toEqual([M.metformin500]);
    expect((await services.doses.list(IDS.lakshmi, '2026-11-01', SAMPLE_TODAY)).map((l) => l.medicineId)).toEqual([M.levothyroxine50]);
  });

  it('removes a log', async () => {
    const log = await services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'after_breakfast', status: 'taken' });
    await services.doses.remove(log.id);
    expect(await services.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY)).toEqual([]);
    expect(await codeOf(services.doses.remove(log.id))).toBe('not_found');
  });

  it('never changes the medicine list', async () => {
    const before = await services.routine.list(IDS.ramesh);
    await services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'after_breakfast', status: 'skipped' });
    await services.doses.setSupply(M.metformin500, { unitsLeft: 20, expiresOn: '2027-06-30' });
    expect(await services.routine.list(IDS.ramesh)).toEqual(before);
  });
});

describe('supply', () => {
  it('stores the count under the medicine, counted today unless another day is given', async () => {
    const s = await services.doses.setSupply(M.metformin500, { unitsLeft: 30, expiresOn: '2027-06-30' });
    expect(s).toMatchObject({ id: M.metformin500, medicineId: M.metformin500, profileId: IDS.ramesh, unitsLeft: 30, countedOn: SAMPLE_TODAY, expiresOn: '2027-06-30' });
    await services.doses.setSupply(M.metformin500, { unitsLeft: 12, countedOn: '2026-11-10', expiresOn: null });
    expect(await services.doses.supplies(IDS.ramesh)).toEqual([expect.objectContaining({ unitsLeft: 12, countedOn: '2026-11-10', expiresOn: null })]);
    expect(await services.doses.supplies(IDS.lakshmi)).toEqual([]);
  });
  it('refuses a count that is not a whole number, a count from the future, or an expiry that is not a date', async () => {
    expect(await codeOf(services.doses.setSupply(M.metformin500, { unitsLeft: 2.5, expiresOn: null }))).toBe('unknown');
    expect(await codeOf(services.doses.setSupply(M.metformin500, { unitsLeft: -1, expiresOn: null }))).toBe('unknown');
    expect(await codeOf(services.doses.setSupply(M.metformin500, { unitsLeft: 5, countedOn: '2026-12-01', expiresOn: null }))).toBe('unknown');
    expect(await codeOf(services.doses.setSupply(M.metformin500, { unitsLeft: null, expiresOn: '2027-13-01' }))).toBe('unknown');
  });
});

describe('backups and deletion', () => {
  it('a backup keeps the dose log and the counts', async () => {
    await services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'after_breakfast', status: 'late' });
    await services.doses.setSupply(M.metformin500, { unitsLeft: 30, expiresOn: '2027-06-30' });
    const backup = await services.backup.export('a passphrase');
    const restored = make();
    await restored.backup.import(backup, 'a passphrase');
    expect(await restored.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY)).toEqual(await services.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY));
    expect(await restored.doses.supplies(IDS.ramesh)).toEqual(await services.doses.supplies(IDS.ramesh));
  });
  it('deleting a person deletes their doses and counts, and nobody else’s', async () => {
    await services.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'after_breakfast', status: 'taken' });
    await services.doses.setSupply(M.metformin500, { unitsLeft: 30, expiresOn: null });
    await services.doses.log(M.levothyroxine50, { day: SAMPLE_TODAY, slot: 'before_breakfast', status: 'taken' });
    await services.profiles.remove(IDS.ramesh, { leaveLinks: true });
    expect(await codeOf(services.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY))).toBe('not_found');
    expect(await services.doses.list(IDS.lakshmi, SAMPLE_TODAY, SAMPLE_TODAY)).toHaveLength(1);
  });
});
