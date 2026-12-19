// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDS } from '../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../contract/services';
import type { ExtractedLine } from '../contract/types';
import { createRealServicesV2 } from '../core/v2/createRealServicesV2';
import { CareVaultDbV2 } from '../core/v2/db/schema';
import { medicinesOn } from '../ui/lib/medicinesOn';
import { prescriptionVisit, savePrescription } from '../ui/screens/records/prescriptionCalendar';

let db: CareVaultDbV2;
let services: CareVaultServices;
let doctor: string;
const profile = IDS.ramesh;
const line = (lineIndex: number, name: string, instruction = 'After breakfast'): ExtractedLine => ({
  lineIndex, productName: name, instruction, ingredients: [{ name, strength: 1, unit: 'mg' }],
  dosesPerDay: 1, form: 'tablet', warnings: [],
});

beforeEach(async () => {
  db = new CareVaultDbV2('prescription-calendar-test');
  services = createRealServicesV2({ db, now: () => new Date('2026-11-14T12:00:00Z') });
  await services.profiles.loadSampleProfile();
  doctor = (await services.profiles.addPrescriber(profile, { name: 'Test doctor', specialty: '' })).id;
});

afterEach(async () => {
  db.close();
  await db.delete();
});

async function file(date: string | null, lines: ExtractedLine[], current = true) {
  const pdf = new Blob([`%PDF-1.4 ${date} ${JSON.stringify(lines)}`], { type: 'application/pdf' });
  const { record } = await services.documents.add(profile, pdf, { source: 'upload' });
  const doc = await services.documents.update(record.id, { kind: 'prescription', prescriberId: doctor, clinicalDate: date });
  const visit = prescriptionVisit(doc, await services.documents.list(profile));
  return savePrescription(services, doc, lines, current, visit);
}

const routine = async () => (await services.routine.list(profile)).filter((m) => m.prescriberId === doctor);

describe('current prescriptions and the daily calendar', () => {
  it('adds checked medicines once, and asks only about earlier entries on a later visit', async () => {
    const a = line(0, 'Alpha');
    const b = line(1, 'Bravo', 'Only when needed');
    const first = await file('2026-10-01', [a, b]);
    expect(first.proposal).toBeUndefined();
    const { slots, asNeeded } = medicinesOn(await routine(), '2026-11-14');
    expect(slots).toMatchObject([{ slot: 'after_breakfast', medicines: [{ productName: 'Alpha' }] }]);
    expect(asNeeded.map((m) => m.productName)).toEqual(['Bravo']);
    const followup = await file('2026-11-01', [a, line(1, 'Charlie')]);
    expect(followup.proposal?.rows.filter((r) => r.asked && !r.decision)).toMatchObject([
      { kind: 'not_mentioned', medicine: { productName: 'Bravo' } },
    ]);
    expect((await routine()).filter((m) => m.status === 'taking').map((m) => m.productName).sort())
      .toEqual(['Alpha', 'Bravo', 'Charlie']);
  });

  it('keeps older and record-only uploads out of the routine and skips same-day or undated keep prompts', async () => {
    await file('2026-10-01', [line(0, 'Alpha')]);
    expect((await file('2026-09-01', [line(0, 'Older')])).proposal).toBeUndefined();
    expect((await file('2026-10-01', [line(0, 'Same day')])).proposal).toBeUndefined();
    expect((await file(null, [line(0, 'Undated')])).proposal).toBeUndefined();
    expect((await file('2026-11-01', [line(0, 'Record only')], false)).proposal).toBeUndefined();
    expect((await routine()).map((m) => m.productName).sort()).toEqual(['Alpha', 'Same day', 'Undated']);
  });

  it('leaves overlapping rows for review while adding unrelated medicines', async () => {
    const a = line(0, 'Alpha');
    const b = { ...line(1, 'Bravo'), ingredients: a.ingredients };
    await file('2026-10-01', [a, b, line(2, 'Charlie')]);
    expect((await routine()).map((m) => m.productName)).toEqual(['Charlie']);
  });
});
