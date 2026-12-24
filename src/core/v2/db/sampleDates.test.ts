// @vitest-environment node
// One clock through the real services: the sample loaded on a later day has its dates moved to
// that day, and a sample loaded before this change is moved once at start-up. Real profiles, and
// what the family changed or added on a sample profile, are never touched.
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { IDS, SAMPLE_TODAY, sampleCase } from '../../../contract/fixtures/sampleCase';
import { todayFor } from '../../../contract/today';
import { createRealServicesV2 } from '../createRealServicesV2';
import { CareVaultDbV2 } from './schema';
import { SAMPLE_DATES_KEY } from './seed';
import { opened, patch, removeRow } from './opened';

let counter = 0;
const newDb = () => new CareVaultDbV2(`sample-dates-test-${(counter += 1)}`);
const at = (iso: string) => () => new Date(iso);
const make = (db: CareVaultDbV2, now: string) => {
  let n = 0;
  return createRealServicesV2({ db, now: at(now), newId: () => `id-${now}-${(n += 1)}`, fetch: (async () => Response.json({}, { status: 404 })) as typeof fetch });
};
const WRITTEN_VISIT = sampleCase.visits[0].at; // 2026-11-18T10:30:00+05:30

describe('one clock', () => {
  it('today is the device date for the sample profiles too', () => {
    expect(todayFor(IDS.ramesh, '2026-12-24')).toBe('2026-12-24');
  });
});

describe('loading the sample on a later day', () => {
  it('moves its dates to that day, keeps the dates printed on its papers, and keeps every id', async () => {
    const db = newDb();
    const services = make(db, '2026-12-24T09:00:00+05:30');
    await services.profiles.loadSampleProfile();

    expect((await opened(db).visits.get(IDS.visit))!.at).toBe('2026-12-28T10:30:00+05:30');
    const lipid = (await opened(db).documents.get(IDS.documents.lipidProfile))!;
    expect(lipid.clinicalDate).toBe('2026-11-12');
    expect(lipid.addedAt).toBe('2026-12-22T18:20:00+05:30');
    const ldl = (await opened(db).labResults.get('sample-lab-ldl-2026-11'))!;
    expect(ldl.takenOn).toBe('2026-11-12');
    expect((await opened(db).healthEntries.get(IDS.health.sulfaAllergy))!.recordedAt).toBe('2026-07-11T09:10:00+05:30');
    expect((await opened(db).documents.toArray()).map((d) => d.id).sort()).toEqual(sampleCase.documents.map((d) => d.id).sort());
    expect((await opened(db).settings.get(SAMPLE_DATES_KEY))?.value).toBe(true);

    // The next visit is still ahead, and the passport is prepared today.
    expect((await services.visits.next(IDS.ramesh))!.at).toBe('2026-12-28T10:30:00+05:30');
    expect((await services.passport.live(IDS.ramesh)).preparedOn).toBe('2026-12-24');
  });

  it('on the sample’s own day, nothing moves', async () => {
    const db = newDb();
    await make(db, `${SAMPLE_TODAY}T09:00:00+05:30`).profiles.loadSampleProfile();
    expect((await opened(db).visits.get(IDS.visit))!.at).toBe(WRITTEN_VISIT);
  });
});

describe('a sample loaded before its dates were relative', () => {
  async function oldInstall() {
    const db = newDb();
    const before = make(db, `${SAMPLE_TODAY}T09:00:00+05:30`);
    await before.profiles.loadSampleProfile();
    const mine = await before.profiles.create({
      name: 'Meera Nair', relation: 'Myself', birthYear: 1990, caregiverName: '', caregiverRelation: '', emergencyContact: null,
    });
    // As stored before this change: no mark that the dates are relative.
    await removeRow(db, 'settings', SAMPLE_DATES_KEY);
    // The family moved the visit, and added an entry, on the sample profile.
    await patch(db, 'visits', IDS.visit, { at: '2026-11-20T09:00:00+05:30' });
    await db.healthEntries.put({
      id: 'mine-allergy', profileId: IDS.ramesh, kind: 'allergy', text: 'Penicillin: hives', noneKnown: false,
      source: 'caregiver_reported', documentId: null, recordedAt: '2026-11-15T08:00:00+05:30',
    });
    return { db, mine: (await opened(db).profiles.get(mine.id))! };
  }

  it('is moved once at start-up; real profiles and the family’s own changes stay as they were', async () => {
    const { db, mine } = await oldInstall();
    make(db, '2026-12-24T09:00:00+05:30');
    await vi.waitFor(async () => expect((await opened(db).settings.get(SAMPLE_DATES_KEY))?.value).toBe(true));

    expect((await opened(db).documents.get(IDS.documents.lipidProfile))!.addedAt).toBe('2026-12-22T18:20:00+05:30');
    expect((await opened(db).documents.get(IDS.documents.lipidProfile))!.clinicalDate).toBe('2026-11-12');
    expect((await opened(db).routineEvents.get('sample-event-pantoprazole-added'))!.at).toBe('2026-07-11T09:30:00+05:30');
    // Changed by the family, or added by them: kept exactly.
    expect((await opened(db).visits.get(IDS.visit))!.at).toBe('2026-11-20T09:00:00+05:30');
    expect((await opened(db).healthEntries.get('mine-allergy'))!.recordedAt).toBe('2026-11-15T08:00:00+05:30');
    // A real profile is never touched.
    expect(await opened(db).profiles.get(mine.id)).toEqual(mine);

    // A later start-up moves nothing again.
    make(db, '2027-02-01T09:00:00+05:30');
    const services = make(db, '2027-02-01T09:00:00+05:30');
    await services.passport.live(IDS.ramesh);
    expect((await opened(db).documents.get(IDS.documents.lipidProfile))!.addedAt).toBe('2026-12-22T18:20:00+05:30');
  });

  it('is not moved on the sample’s own day, and a device with no sample is left alone', async () => {
    const { db } = await oldInstall();
    const services = make(db, `${SAMPLE_TODAY}T18:00:00+05:30`);
    await services.passport.live(IDS.ramesh);
    expect((await opened(db).documents.get(IDS.documents.lipidProfile))!.addedAt).toBe(sampleCase.documents.find((d) => d.id === IDS.documents.lipidProfile)!.addedAt);
    expect(await opened(db).settings.get(SAMPLE_DATES_KEY)).toBeUndefined();

    const empty = newDb();
    const fresh = make(empty, '2026-12-24T09:00:00+05:30');
    await fresh.profiles.create({ name: 'Meera Nair', relation: 'Myself', birthYear: 1990, caregiverName: '', caregiverRelation: '', emergencyContact: null });
    expect(await empty.settings.get(SAMPLE_DATES_KEY)).toBeUndefined();
  });
});
