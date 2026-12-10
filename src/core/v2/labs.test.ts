// @vitest-environment node
// Lab results through the real v2 services: the sample results, reading the shipped lab reports'
// text layer with pdf.js, checking, typed results, and what happens on delete, move and backup.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import type { PdfLoader } from '../reading/pdfText';
import { createRealServicesV2 } from './createRealServicesV2';
import { CareVaultDbV2 } from './db/schema';
import { readPdfPages } from './reading/pdf';

const legacyPdf: PdfLoader = () => import('pdfjs-dist/legacy/build/pdf.mjs') as unknown as ReturnType<PdfLoader>;
const fs = (globalThis as unknown as { process: { getBuiltinModule(m: string): { readFileSync(p: string): Uint8Array } } }).process.getBuiltinModule('node:fs');
const sampleFile = (name: string) => new File([fs.readFileSync(`public/sample-docs/${name}`) as BlobPart], name, { type: 'application/pdf' });

const D = IDS.documents;
let counter = 0;
let db: CareVaultDbV2;
let services: CareVaultServices;

beforeEach(async () => {
  db = new CareVaultDbV2(`labs-test-${(counter += 1)}`);
  let n = 0;
  services = createRealServicesV2({
    db,
    newId: () => `id-${(n += 1)}`,
    backupIterations: 1000,
    fetch: (async (url: string) => new Response(fs.readFileSync(`public${url}`) as BodyInit)) as unknown as typeof fetch,
    reading: {
      pdfPages: (file) => readPdfPages(file, legacyPdf),
      renderPdfPage: async () => {
        throw new Error('Lab values are read from the text layer only.');
      },
      engines: async () => [],
      cloud: async () => {
        throw new Error('Lab values are never sent to the cloud.');
      },
    },
  });
  await services.profiles.loadSampleProfile();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const summary = (rows: { analyte: string; value: number; unit: string; status: string; takenOn: string | null }[]) =>
  rows.map((r) => `${r.takenOn ?? 'undated'} ${r.analyte} ${r.value} ${r.unit} ${r.status}`);

describe('the sample lab results', () => {
  it('lists each profile’s results, newest first, undated last, with the report’s date', async () => {
    const ramesh = await services.labs.list(IDS.ramesh);
    expect(ramesh).toHaveLength(11);
    expect(summary(ramesh).slice(0, 4)).toEqual([
      '2026-11-12 HDL cholesterol 46 mg/dL checked',
      '2026-11-12 LDL cholesterol 112 mg/dL checked',
      '2026-11-12 Total cholesterol 186 mg/dL checked',
      '2026-11-12 Triglycerides 140 mg/dL checked',
    ]);
    expect(summary(ramesh).at(-1)).toBe('undated HbA1c 7.1 % read');
    const lakshmi = await services.labs.list(IDS.lakshmi);
    expect(lakshmi.map((r) => r.analyteKey).sort()).toEqual(['free_t4', 'tsh', 'tsh']);
    expect(lakshmi.every((r) => r.profileId === IDS.lakshmi)).toBe(true);
  });

  it('a result follows its report’s date when the user sets it', async () => {
    await services.documents.update(D.hba1c, { clinicalDate: '2026-11-12' });
    const [hba1c] = await services.labs.forDocument(D.hba1c);
    expect(hba1c.takenOn).toBe('2026-11-12');
  });
});

describe('reading a lab report', () => {
  async function upload(name: string) {
    const { record } = await services.documents.add(IDS.ramesh, sampleFile(name), { source: 'upload' });
    await services.documents.update(record.id, { clinicalDate: '2026-11-12', kind: 'lab_report' });
    return record.id;
  }

  it('reads the printed results of the lipid profile as values to check, with the range as printed', async () => {
    const id = await upload('lipid-profile-2026-11-12.pdf');
    const read = await services.labs.read(id);
    expect(read.map((r) => [r.analyte, r.value, r.unit, r.referenceText, r.referenceLow, r.referenceHigh, r.status, r.source])).toEqual([
      ['HDL cholesterol', 46, 'mg/dL', 'Above 40 mg/dL', 40, null, 'read', 'pdf_text'],
      ['LDL cholesterol', 112, 'mg/dL', 'Below 100 mg/dL', null, 100, 'read', 'pdf_text'],
      ['Total cholesterol', 186, 'mg/dL', 'Below 200 mg/dL', null, 200, 'read', 'pdf_text'],
      ['Triglycerides', 140, 'mg/dL', 'Below 150 mg/dL', null, 150, 'read', 'pdf_text'],
    ]);
    expect(read.every((r) => r.takenOn === '2026-11-12' && r.raw)).toBe(true);
  });

  it('reads micro units and ranges from the thyroid report, and nothing from a prescription', async () => {
    const { record } = await services.documents.add(IDS.lakshmi, sampleFile('thyroid-profile-lakshmi-2026-10-02.pdf'), { source: 'upload' });
    expect((await services.labs.read(record.id)).map((r) => `${r.analyte} ${r.value} ${r.unit} ${r.referenceLow}-${r.referenceHigh}`))
      .toEqual(['Free T4 1.2 ng/dL 0.8-1.8', 'TSH 2.8 μIU/mL 0.4-4']);
    const rx = await services.documents.add(IDS.ramesh, sampleFile('rx-rao-2026-11-13.pdf'), { source: 'upload' });
    expect(await services.labs.read(rx.record.id)).toEqual([]);
  });

  it('reading again keeps every answer the user gave and does not duplicate', async () => {
    const id = await upload('lipid-profile-2026-11-12.pdf');
    const [hdl, ldl, total] = await services.labs.read(id);
    await services.labs.review([
      { id: hdl.id, action: 'confirm' },
      { id: ldl.id, action: 'correct', value: 113 },
      { id: total.id, action: 'remove' },
    ]);
    const again = await services.labs.read(id);
    expect(summary(again)).toEqual([
      '2026-11-12 HDL cholesterol 46 mg/dL checked',
      '2026-11-12 LDL cholesterol 113 mg/dL corrected',
      '2026-11-12 Total cholesterol 186 mg/dL read',
      '2026-11-12 Triglycerides 140 mg/dL read',
    ]);
    expect(await services.labs.read(id)).toHaveLength(4);
  });

  it('a decision that cannot be applied changes nothing', async () => {
    const id = await upload('lipid-profile-2026-11-12.pdf');
    const [hdl, ldl] = await services.labs.read(id);
    await expect(services.labs.review([{ id: hdl.id, action: 'confirm' }, { id: ldl.id, action: 'correct', value: Number.NaN }]))
      .rejects.toMatchObject({ message: 'Please enter the correct result as a number.' });
    expect((await services.labs.forDocument(id)).every((r) => r.status === 'read')).toBe(true);
  });
});

describe('typed results', () => {
  it('a result from a paper report needs its date, and counts as checked', async () => {
    await expect(services.labs.add(IDS.ramesh, null, { analyte: 'HbA1c', value: 7.4, unit: '%' })).rejects.toMatchObject({ code: 'unknown' });
    const typed = await services.labs.add(IDS.ramesh, null, { analyte: 'glycated haemoglobin', value: 7.4, unit: ' % ', referenceText: 'Below 5.7 %', takenOn: '2026-09-01' });
    expect(typed).toMatchObject({ analyte: 'HbA1c', analyteKey: 'hba1c', unit: '%', referenceHigh: 5.7, status: 'checked', source: 'user', documentId: null, takenOn: '2026-09-01' });
  });

  it('a result typed on a stored report takes the report’s date; another profile’s report is refused', async () => {
    const onReport = await services.labs.add(IDS.ramesh, D.lipidProfile, { analyte: 'VLDL', value: 28, unit: 'mg/dL', takenOn: '2020-01-01' });
    expect(onReport.takenOn).toBe('2026-11-12');
    await expect(services.labs.add(IDS.lakshmi, D.lipidProfile, { analyte: 'VLDL', value: 28, unit: 'mg/dL' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('results follow their report', () => {
  it('deleting a report deletes its results; typed results stay', async () => {
    await services.documents.remove(D.lipidProfile);
    const left = await services.labs.list(IDS.ramesh);
    expect(left.some((r) => r.documentId === D.lipidProfile)).toBe(false);
    expect(left.filter((r) => r.documentId === null)).toHaveLength(6);
  });

  it('assigning a report to another profile moves its results', async () => {
    await services.documents.assignProfile(D.hba1c, IDS.lakshmi);
    expect((await services.labs.list(IDS.lakshmi)).map((r) => r.analyteKey)).toContain('hba1c');
    expect((await services.labs.list(IDS.ramesh)).some((r) => r.documentId === D.hba1c)).toBe(false);
  });

  it('a backup brings every result back', async () => {
    const before = await services.labs.list(IDS.ramesh);
    const backup = await services.backup.export('a long passphrase');
    await services.labs.add(IDS.ramesh, null, { analyte: 'TSH', value: 3, unit: 'μIU/mL', takenOn: '2026-11-01' });
    await services.backup.import(backup, 'a long passphrase');
    expect(await services.labs.list(IDS.ramesh)).toEqual(before);
  });
});

describe('blood group', () => {
  it('is kept on create and update, trimmed, and empty means not known', async () => {
    const created = await services.profiles.create({
      name: 'Meera Nair', relation: 'Myself', birthYear: null, caregiverName: '', caregiverRelation: '', emergencyContact: null, bloodGroup: ' O+ ',
    });
    expect(created.bloodGroup).toBe('O+');
    expect((await services.profiles.update(created.id, { bloodGroup: '' })).bloodGroup).toBeNull();
  });
});
